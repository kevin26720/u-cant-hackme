#!/usr/bin/env bash
# =============================================================================
# vpn-revoke-api-test.sh - Revocacion por la API REAL con la PKI por nodo (RNF-05.4, RNF-01).
#
# Cierra el hueco que dejaban las pruebas anteriores: el codigo Go que copia la CRL a los volumenes de los nodos
# (RevokeCert -> PublishCRL) se probo con pruebas unitarias y reproduciendo su procedimiento; aqui lo ejecuta el
# backend de verdad. Requiere la plataforma completa levantada con las imagenes reconstruidas y una cuenta de
# administrador LOCAL en las variables de entorno LAB_ADMIN_USER y LAB_ADMIN_PASS (no se guardan ni se imprimen).
#
#   R0  login de administrador (si la cuenta no tiene nickname, el flujo normal lo pide: LAB_ADMIN_NICK)
#   R1  se registran 2 usuarios de prueba, cada uno descarga su perfil por GET /vpn/config y el perfil tiene 2 remote
#   R2  los 2 conectan por HAProxy y /vpn/status del usuario A dice conectado
#   R3  el administrador desactiva a A (PATCH /admin/users/{id}/toggle-active, que revoca su certificado):
#       R3a el tunel de A cae en <= THRESHOLD_S, R3b la CRL de los 3 volumenes de nodo cambia y es la de la PKI,
#       R3c un nodo registra "certificate revoked: CN=<A>" al reintentar, R3d A sigue sin tunel 15 s despues,
#       R3e B sigue conectado, R3f ningun nodo se reinicio, R3g A ya no puede iniciar sesion
#   R4  limpieza: el administrador borra a A y a B (DELETE /admin/users/{id}) y se borran contenedores y volumen
# Los 2 certificados de prueba quedan REVOCADOS en la PKI local (es lo que hace la plataforma); no se borra nada de la PKI.
# Uso: LAB_ADMIN_USER=... LAB_ADMIN_PASS=... scripts/vpn-tests/vpn-revoke-api-test.sh
# Variables: API (http://127.0.0.1:4000/api), THRESHOLD_S (60), LAB_ADMIN_NICK (ops-admin-qa), OUT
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
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-revocacion-api.txt}"
IMAGE="openvpn-hardened:latest"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
SRC_VOL="${COMPOSE_PREFIX}_shared_pki"; VOL_PREFIX="${COMPOSE_PREFIX}_node"
TMP_VOL="a8rv_cfg"; PFX="a8rv-c"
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
    for u in A B; do
      if [ -n "${UID_[$u]:-}" ]; then http DELETE "/admin/users/${UID_[$u]}" "$AT" >/dev/null; log "borrado usuario de prueba $u: HTTP $(code)"; fi
    done
    # restos de ejecuciones interrumpidas
    http GET "/admin/users?limit=200" "$AT" | pj "'\n'.join(u['id'] for u in d if str(u.get('email','')).startswith('a8rv-'))" | while read -r id; do
      [ -n "$id" ] && { http DELETE "/admin/users/$id" "$AT" >/dev/null; log "borrado resto a8rv-: HTTP $(code)"; }
    done
  fi
  for i in 1 2; do docker rm -f "$PFX$i" >/dev/null 2>&1; done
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

log "=== vpn-revoke-api-test.sh (revocacion por la API real, PKI por nodo)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | OpenVPN en la imagen: $(docker run --rm --entrypoint sh "$IMAGE" -c 'openvpn --version | head -1 | cut -d" " -f1-2') | THRESHOLD_S=$THRESHOLD_S"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
RC_BEFORE=$(restarts)

# ---- R0 -------------------------------------------------------------------------
L=$(http POST /auth/login "" "{\"identifier\":\"$LAB_ADMIN_USER\",\"password\":\"$LAB_ADMIN_PASS\"}")
if [ "$(echo "$L" | pj "d.get('status','')")" = "needs_nickname" ]; then
  TK=$(echo "$L" | pj "d['ticket']"); L=$(http POST /auth/nickname/complete "" "{\"ticket\":\"$TK\",\"nickname\":\"$LAB_ADMIN_NICK\"}")
fi
AT=$(echo "$L" | pj "d.get('access_token','')")
if [ -n "$AT" ]; then ok "R0" "login de administrador correcto (token de ${#AT} caracteres, no se imprime)"; else bad "R0" "no se pudo iniciar sesion como administrador (HTTP $(code))"; exit 1; fi

# ---- R1 -------------------------------------------------------------------------
log ""; log "--- R1: 2 usuarios de prueba y su perfil por GET /vpn/config ---"
docker volume create "$TMP_VOL" >/dev/null
TSN=$(date +%s)
for u in A B; do
  PW="Pr-$(openssl rand -hex 8)"; PWS[$u]="$PW"; EM="a8rv-$u-$TSN@example.com"
  R=$(http POST /auth/register "" "{\"email\":\"$EM\",\"password\":\"$PW\",\"nickname\":\"a8rv$u$(echo "$TSN" | tail -c 6)\"}")
  [ "$(code)" = "201" ] || { bad "R1" "registro de $u: HTTP $(code)"; exit 1; }
  UT[$u]=$(echo "$R" | pj "d.get('access_token','')"); UID_[$u]=$(echo "$R" | pj "(d.get('user') or {}).get('id','')")
  [ -n "${UT[$u]}" ] && [ -n "${UID_[$u]}" ] || { bad "R1" "registro de $u sin token o sin id"; exit 1; }
  # el backend emite el certificado en segundo plano tras el primer acceso del usuario: se reintenta hasta 30 s
  for _t in $(seq 1 30); do
    curl -s -o "$WORKW/$u.ovpn" -w "%{http_code}" "$API/vpn/config" -H "Authorization: Bearer ${UT[$u]}" > "$WORK/code"
    [ "$(code)" = "200" ] && break; sleep 1
  done
  NREM=$(grep -c '^remote ' "$WORK/$u.ovpn"); log "usuario $u: id ${UID_[$u]}, perfil HTTP $(code), $NREM remote"
  [ "$(code)" = "200" ] && [ "$NREM" -ge 2 ] && ok "R1$u" "perfil descargado con $NREM remote (segunda entrada por el 443)" || bad "R1$u" "perfil HTTP $(code) con $NREM remote"
  idx=$([ "$u" = A ] && echo 1 || echo 2)
  { grep -v '^remote ' "$WORK/$u.ovpn"; echo "remote $HAPROXY 1194"; } | docker run --rm -i -v "$TMP_VOL":/cfg --entrypoint sh "$IMAGE" -c "cat > /cfg/c$idx.ovpn"
done

# ---- R2 -------------------------------------------------------------------------
log ""; log "--- R2: los 2 clientes conectan por HAProxy ---"
for i in 1 2; do
  docker run -d --name "$PFX$i" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/cfg:ro --entrypoint sh "$IMAGE" -c "
    openvpn --config /cfg/c$i.ovpn --log /tmp/ovpn.log &
    while :; do
      u=\$(cut -d' ' -f1 /proc/uptime)
      ip=\$(ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1)
      if [ -n \"\$ip\" ]; then
        if ping -c1 -W1 \"\${ip%.*}.1\" >/dev/null 2>&1; then echo \"\$u OK \$ip\"; else echo \"\$u FAIL \$ip\"; fi
      else echo \"\$u NOTUN -\"; sleep 0.5; fi
      sleep 0.3
    done >> /tmp/mon.log" >/dev/null
done
t=0; while [ "$t" -lt 120 ]; do last_ok 1 && last_ok 2 && break; sleep 3; t=$((t+3)); done
if last_ok 1 && last_ok 2; then ok "R2a" "los 2 clientes conectaron con los perfiles emitidos por la plataforma (${t} s)"; else bad "R2a" "no conectaron en 120 s: $(cx 1 tail -n 3 /tmp/ovpn.log 2>/dev/null | tr -d '\r' | tr '\n' '|')"; exit 1; fi
ST=""; for k in 1 2 3 4 5 6; do ST=$(http GET /vpn/status "${UT[A]}" | pj "d.get('connected')"); [ "$ST" = "True" ] && break; sleep 5; done
[ "$ST" = "True" ] && ok "R2b" "GET /vpn/status del usuario A dice conectado" || bad "R2b" "GET /vpn/status del usuario A: connected=$ST"

# ---- R3 -------------------------------------------------------------------------
log ""; log "--- R3: el administrador desactiva a A (la plataforma revoca su certificado) ---"
REF_BEFORE=$(sha_vol "${VOL_PREFIX}1_pki" crl.pem)
T0=$(date +%s); T0N=$(date +%s.%N)
R=$(http PATCH "/admin/users/${UID_[A]}/toggle-active" "$AT")
log "toggle-active: HTTP $(code) $(echo "$R" | pj "{k:v for k,v in d.items()}")"
[ "$(code)" = "200" ] || { bad "R3" "toggle-active HTTP $(code)"; exit 1; }
DROP=""; for k in $(seq 1 $((THRESHOLD_S*2))); do if ! last_ok 1; then DROP=$(awk "BEGIN{printf \"%.1f\", $(date +%s.%N) - $T0N}"); break; fi; sleep 0.5; done
[ -n "$DROP" ] && ok "R3a" "el tunel de A cayo ${DROP} s despues de desactivarlo (limite ${THRESHOLD_S} s)" || bad "R3a" "el tunel de A no cayo en ${THRESHOLD_S} s"
sleep 8
SAME=1; for n in "${NODES[@]}"; do [ "$(sha_vol "${VOL_PREFIX}${n}_pki" crl.pem)" = "$(sha_vol "$SRC_VOL" crl.pem)" ] || SAME=0; done
REF_AFTER=$(sha_vol "${VOL_PREFIX}1_pki" crl.pem)
if [ "$REF_AFTER" != "$REF_BEFORE" ] && [ "$SAME" = 1 ]; then ok "R3b" "la CRL de los 3 volumenes de nodo cambio (${REF_BEFORE:0:10} -> ${REF_AFTER:0:10}) y es la de la PKI"; else bad "R3b" "CRL de nodos: cambio=$([ "$REF_AFTER" != "$REF_BEFORE" ] && echo si || echo no), igual a la PKI=$SAME"; fi
SEEN=1; for k in $(seq 1 24); do
  for n in "${NODES[@]}"; do docker logs --since "$T0" "cibersistema-openvpn-node$n" 2>&1 | grep -q "certificate revoked: CN=${UID_[A]}" && SEEN=0; done
  [ "$SEEN" = 0 ] && break; sleep 5; done
[ "$SEEN" = 0 ] && ok "R3c" "un nodo rechazo el reintento de A con 'certificate revoked'" || bad "R3c" "ningun nodo rechazo a A como revocado"
sleep 15
last_ok 1 && bad "R3d" "A volvio a tener tunel" || ok "R3d" "A sigue sin tunel 15 s despues"
last_ok 2 && ok "R3e" "B (otro usuario) sigue conectado" || bad "R3e" "B perdio el tunel"
RC_AFTER=$(restarts); [ "$RC_AFTER" = "$RC_BEFORE" ] && ok "R3f" "ningun nodo se reinicio (RestartCount $RC_AFTER)" || bad "R3f" "los nodos se reiniciaron ($RC_BEFORE -> $RC_AFTER)"
http POST /auth/login "" "{\"identifier\":\"a8rv-A-$TSN@example.com\",\"password\":\"${PWS[A]}\"}" >/dev/null
CODE_A=$(code)
[ "$CODE_A" != "200" ] && ok "R3g" "A ya no puede iniciar sesion con su contrasena correcta (HTTP $CODE_A)" || bad "R3g" "A aun puede iniciar sesion (HTTP 200)"

log ""
log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
