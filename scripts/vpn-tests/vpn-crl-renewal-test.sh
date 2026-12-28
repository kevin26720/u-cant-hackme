#!/usr/bin/env bash
# =============================================================================
# vpn-crl-renewal-test.sh - Renovacion AUTOMATICA de la CRL por el backend real (RF-04, RNF-03).
#
# El backend regenera la CRL al arrancar y cada 24 h. La repeticion la cubre la prueba unitaria; aqui se comprueba,
# con la plataforma y el cluster reales, que renovarla no rompe nada. Requiere un administrador en LAB_ADMIN_USER y
# LAB_ADMIN_PASS (no se guardan ni se imprimen). REINICIA EL BACKEND: la API no responde durante unos segundos.
#
#   C0  login de administrador
#   C1  3 usuarios de prueba con su perfil; A conecta; el administrador desactiva a B (certificado revocado)
#   C2  se reinicia el backend y la fecha de emision de la CRL avanza en los 3 nodos en <= THRESHOLD_S
#   C3  la CRL de cada nodo es la de la PKI y vence a mas de 170 dias
#   C4  el tunel abierto de A no pierde ninguna muestra durante la renovacion
#   C5  C (valido, sin conexion previa) conecta con la CRL nueva
#   C6  B (revocado) no conecta y un nodo registra "certificate revoked"
#   C7  ningun nodo se reinicio
# MUTATE=1: no se reinicia el backend (no hay renovacion); C2 debe FALLAR.
# Los 3 usuarios se borran al terminar; el certificado de B queda revocado en la PKI.
# Uso: LAB_ADMIN_USER=... LAB_ADMIN_PASS=... scripts/vpn-tests/vpn-crl-renewal-test.sh
# Variables: API, THRESHOLD_S (60), LAB_ADMIN_NICK (ops-admin-qa), BACKEND (<prefijo>-backend-1), MUTATE, OUT
# Codigo de salida: 0 si no hay FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
: "${LAB_ADMIN_USER:?falta LAB_ADMIN_USER}"; : "${LAB_ADMIN_PASS:?falta LAB_ADMIN_PASS}"
API="${API:-http://127.0.0.1:4000/api}"
THRESHOLD_S="${THRESHOLD_S:-60}"
LAB_ADMIN_NICK="${LAB_ADMIN_NICK:-ops-admin-qa}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-renovacion-crl.txt}"
IMAGE="openvpn-hardened:latest"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
SRC_VOL="${COMPOSE_PREFIX}_shared_pki"; VOL_PREFIX="${COMPOSE_PREFIX}_node"
TMP_VOL="a9crl_cfg"; PFX="a9crl-c"
BACKEND="${BACKEND:-${COMPOSE_PREFIX}-backend-1}"; MUTATE="${MUTATE:-0}"
NODES=(1 2 3)
WORK="$(mktemp -d)"; WORKW="$(cygpath -m "$WORK" 2>/dev/null || echo "$WORK")"   # curl es de Windows: -o necesita la ruta de Windows
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
T_START=$(date +%s)
pj() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
AT=""; declare -A UID_ UT PWS
http() {  # http METODO RUTA [TOKEN] [JSON] -> imprime el cuerpo; el codigo queda en $WORK/code
  local m="$1" p="$2" t="${3:-}" b="${4:-}"
  local args=(-s -o "$WORKW/body" -w "%{http_code}" -X "$m" "$API$p" -H 'Content-Type: application/json')
  [ -n "$t" ] && args+=(-H "Authorization: Bearer $t")
  [ -n "$b" ] && args+=(-d "$b")
  curl "${args[@]}" > "$WORK/code" 2>/dev/null; cat "$WORK/body"
}
code() { cat "$WORK/code"; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  if [ -n "$AT" ]; then
    for u in A B C; do
      if [ -n "${UID_[$u]:-}" ]; then http DELETE "/admin/users/${UID_[$u]}" "$AT" >/dev/null; log "borrado usuario de prueba $u: HTTP $(code)"; fi
    done
    # restos de ejecuciones interrumpidas
    http GET "/admin/users?limit=200" "$AT" | pj "'\n'.join(u['id'] for u in d if str(u.get('email','')).startswith('a9crl-'))" | while read -r id; do
      [ -n "$id" ] && { http DELETE "/admin/users/$id" "$AT" >/dev/null; log "borrado resto a9crl-: HTTP $(code)"; }
    done
  fi
  for i in 1 2 3; do docker rm -f "$PFX$i" >/dev/null 2>&1; done
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  rm -rf "$WORK"
  log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
restarts() { for n in "${NODES[@]}"; do docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r'; done | tr '\n' ','; }
cx() { local c="$1"; shift; docker exec "$PFX$c" "$@"; }
last_ok() { cx "$1" tail -n 1 /tmp/mon.log 2>/dev/null | tr -d '\r' | grep -q " OK "; }
sha_vol() { docker run --rm -v "$1":/v:ro --entrypoint sh "$IMAGE" -c "sha256sum /v/$2 | cut -d' ' -f1" | tr -d '\r'; }

log "=== vpn-crl-renewal-test.sh (renovacion por la API real, PKI por nodo)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | OpenVPN en la imagen: $(docker run --rm --entrypoint sh "$IMAGE" -c 'openvpn --version | head -1 | cut -d" " -f1-2') | THRESHOLD_S=$THRESHOLD_S"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
RC_BEFORE=$(restarts)

# ---- C0 -------------------------------------------------------------------------
L=$(http POST /auth/login "" "{\"identifier\":\"$LAB_ADMIN_USER\",\"password\":\"$LAB_ADMIN_PASS\"}")
if [ "$(echo "$L" | pj "d.get('status','')")" = "needs_nickname" ]; then
  TK=$(echo "$L" | pj "d['ticket']"); L=$(http POST /auth/nickname/complete "" "{\"ticket\":\"$TK\",\"nickname\":\"$LAB_ADMIN_NICK\"}")
fi
AT=$(echo "$L" | pj "d.get('access_token','')")
if [ -n "$AT" ]; then ok "C0" "login de administrador correcto (token de ${#AT} caracteres, no se imprime)"; else bad "C0" "no se pudo iniciar sesion como administrador (HTTP $(code))"; exit 1; fi

# ---- C1 -------------------------------------------------------------------------
log ""; log "--- C1: 3 usuarios de prueba; A conecta y B queda revocado ---"
docker volume create "$TMP_VOL" >/dev/null
TSN=$(date +%s); i=0
for u in A B C; do
  i=$((i+1)); PW="Pr-$(openssl rand -hex 8)"
  R=$(http POST /auth/register "" "{\"email\":\"a9crl-$u-$TSN@example.com\",\"password\":\"$PW\",\"nickname\":\"a9crl$u$(echo "$TSN" | tail -c 6)\"}")
  [ "$(code)" = "201" ] || { bad "C1" "registro de $u: HTTP $(code)"; exit 1; }
  UT[$u]=$(echo "$R" | pj "d.get('access_token','')"); UID_[$u]=$(echo "$R" | pj "(d.get('user') or {}).get('id','')")
  for _t in $(seq 1 30); do
    curl -s -o "$WORKW/$u.ovpn" -w "%{http_code}" "$API/vpn/config" -H "Authorization: Bearer ${UT[$u]}" > "$WORK/code"
    [ "$(code)" = "200" ] && break; sleep 1
  done
  [ "$(code)" = "200" ] || { bad "C1" "perfil de $u: HTTP $(code)"; exit 1; }
  { grep -v '^remote ' "$WORK/$u.ovpn"; echo "remote $HAPROXY 1194"; } | docker run --rm -i -v "$TMP_VOL":/cfg --entrypoint sh "$IMAGE" -c "cat > /cfg/c$i.ovpn"
done
client() {  # client N: contenedor que conecta con cN.ovpn y anota una muestra cada ~0,3 s
  docker run -d --name "$PFX$1" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/cfg:ro --entrypoint sh "$IMAGE" -c "
    openvpn --config /cfg/c$1.ovpn --log /tmp/ovpn.log &
    while :; do
      u=\$(cut -d' ' -f1 /proc/uptime)
      ip=\$(ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1)
      if [ -n \"\$ip\" ]; then
        if ping -c1 -W1 \"\${ip%.*}.1\" >/dev/null 2>&1; then echo \"\$u OK \$ip\"; else echo \"\$u FAIL \$ip\"; fi
      else echo \"\$u NOTUN -\"; sleep 0.5; fi
      sleep 0.3
    done >> /tmp/mon.log" >/dev/null
}
wait_ok() { local t=0; while [ "$t" -lt "$2" ]; do last_ok "$1" && return 0; sleep 2; t=$((t+2)); done; return 1; }
client 1
wait_ok 1 120 && ok "C1a" "A conectado" || { bad "C1a" "A no conecto en 120 s"; exit 1; }
http PATCH "/admin/users/${UID_[B]}/toggle-active" "$AT" >/dev/null
[ "$(code)" = "200" ] && ok "C1b" "B desactivado (certificado revocado)" || { bad "C1b" "toggle-active HTTP $(code)"; exit 1; }

# ---- C2 -------------------------------------------------------------------------
log ""; log "--- C2: renovacion al arrancar el backend (MUTATE=$MUTATE) ---"
crl_date() { docker exec "cibersistema-openvpn-node$1" openssl crl -in /etc/openvpn/pki/crl.pem -noout "-$2" | tr -d '\r' | cut -d= -f2; }
declare -A BEFORE
sleep 3   # la fecha de la CRL tiene resolucion de 1 s
for n in "${NODES[@]}"; do BEFORE[$n]=$(date -d "$(crl_date "$n" lastupdate)" +%s); done
STARTED_BEFORE=$(for n in "${NODES[@]}"; do docker inspect -f '{{.State.StartedAt}}' "cibersistema-openvpn-node$n"; done)
LINES_A=$(cx 1 sh -c 'wc -l < /tmp/mon.log' | tr -d '\r ')
T0=$(date +%s)
if [ "$MUTATE" = 1 ]; then log "MUTACION: no se reinicia el backend"; else docker restart "$BACKEND" >/dev/null || { bad "C2" "no se pudo reiniciar $BACKEND"; exit 1; }; fi
ADV=0; while [ $(( $(date +%s) - T0 )) -le "$THRESHOLD_S" ]; do
  ADV=0; for n in "${NODES[@]}"; do [ "$(date -d "$(crl_date "$n" lastupdate)" +%s)" -gt "${BEFORE[$n]}" ] && ADV=$((ADV+1)); done
  [ "$ADV" = 3 ] && break; sleep 2
done
[ "$ADV" = 3 ] && ok "C2" "la CRL de los 3 nodos se regenero en $(( $(date +%s) - T0 )) s" || bad "C2" "la fecha de la CRL avanzo en $ADV de 3 nodos en ${THRESHOLD_S} s"

# ---- C3 -------------------------------------------------------------------------
PKI_SHA=$(sha_vol "$SRC_VOL" crl.pem); SAME=1; DAYS=9999
for n in "${NODES[@]}"; do
  [ "$(sha_vol "${VOL_PREFIX}${n}_pki" crl.pem)" = "$PKI_SHA" ] || SAME=0
  d=$(( ($(date -d "$(crl_date "$n" nextupdate)" +%s) - $(date +%s)) / 86400 )); [ "$d" -lt "$DAYS" ] && DAYS=$d
done
[ "$SAME" = 1 ] && [ "$DAYS" -ge 170 ] && ok "C3" "los 3 nodos tienen la CRL de la PKI y vence en $DAYS dias" || bad "C3" "igual a la PKI=$SAME, vence en $DAYS dias"
# la API vuelve antes de seguir (el inicio de sesion y la limpieza la necesitan)
for _t in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API/auth/me")" = "401" ] && break; sleep 1; done

# ---- C4 -------------------------------------------------------------------------
sleep 8
LOST=$(cx 1 sh -c "tail -n +$((LINES_A+1)) /tmp/mon.log | grep -vc ' OK '" | tr -d '\r ')
N_A=$(cx 1 sh -c "tail -n +$((LINES_A+1)) /tmp/mon.log | wc -l" | tr -d '\r ')
[ "$N_A" -gt 0 ] && [ "$LOST" = 0 ] && ok "C4" "el tunel de A no perdio ninguna de $N_A muestras" || bad "C4" "A perdio $LOST de $N_A muestras"

# ---- C5 / C6 --------------------------------------------------------------------
client 3
wait_ok 3 90 && ok "C5" "C (valido) conecto con la CRL nueva" || bad "C5" "C no conecto en 90 s: $(cx 3 tail -n 3 /tmp/ovpn.log | tr -d '\r' | tr '\n' '|')"
T1=$(date +%s); client 2
SEEN=0; for _t in $(seq 1 24); do
  for n in "${NODES[@]}"; do docker logs --since "$T1" "cibersistema-openvpn-node$n" 2>&1 | grep -q "certificate revoked: CN=${UID_[B]}" && SEEN=1; done
  [ "$SEEN" = 1 ] && break; sleep 5; done
if [ "$SEEN" = 1 ] && ! last_ok 2; then ok "C6" "B (revocado) sigue rechazado: 'certificate revoked'"; else bad "C6" "rechazo registrado=$SEEN, B con tunel=$(last_ok 2 && echo si || echo no)"; fi

# ---- C7 -------------------------------------------------------------------------
STARTED_AFTER=$(for n in "${NODES[@]}"; do docker inspect -f '{{.State.StartedAt}}' "cibersistema-openvpn-node$n"; done)
[ "$STARTED_AFTER" = "$STARTED_BEFORE" ] && [ "$(restarts)" = "$RC_BEFORE" ] && ok "C7" "ningun nodo se reinicio" || bad "C7" "algun nodo se reinicio"

log ""
log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
