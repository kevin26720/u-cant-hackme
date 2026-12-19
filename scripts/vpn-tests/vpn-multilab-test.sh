#!/usr/bin/env bash
# =============================================================================
# vpn-multilab-test.sh - VARIOS LABORATORIOS SIMULTANEOS de usuarios distintos (RNF-03 / actividad 17, aislamiento).
# Hasta ahora todas las pruebas de laboratorio usaban un solo usuario y una sola plantilla (n=1). Aqui NUSERS usuarios
# normales (registrados por la API, no administradores) conectan cada uno su cliente por HAProxy con el perfil emitido por
# la plataforma, inician cada uno su laboratorio a la vez y se comprueba, con la plataforma y el cluster reales:
#   M1  cada usuario obtiene su laboratorio (IP distinta) y su cliente llega al suyo, todos a la vez
#   M2  AISLAMIENTO: ningun cliente llega al laboratorio de otro usuario (NUSERS x (NUSERS-1) comprobaciones, cada
#       una repetida 3 veces; los accesos propios se comprueban justo antes, como control positivo)
#   M3  se detiene el laboratorio de un usuario: pierde el acceso y los demas conservan el suyo
#   M4  ningun nodo OpenVPN se reinicio durante la prueba
# Necesita un administrador LOCAL para crear y borrar los usuarios de prueba (LAB_ADMIN_USER, LAB_ADMIN_PASS; no se
# escriben en archivos ni en la salida; LAB_ADMIN_NICK si la cuenta no tiene nickname). Siempre detiene los laboratorios,
# borra los usuarios y los contenedores (trap).
# MUTATE=1: se inserta "-j ACCEPT" al inicio de LAB_ACL en los 3 nodos justo antes de cada comprobacion cruzada de M2
# (el backend reescribe LAB_ACL cada 5 s y borraria la regla); M2 debe FALLAR.
# Variables: NUSERS (3), TEMPLATE_ID, API, OUT, MUTATE (0)
# Codigo de salida: 0 si todo PASS.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
: "${LAB_ADMIN_USER:?falta LAB_ADMIN_USER}"; : "${LAB_ADMIN_PASS:?falta LAB_ADMIN_PASS}"
LAB_ADMIN_NICK="${LAB_ADMIN_NICK:-ops-admin-qa}"
API="${API:-http://127.0.0.1:4000/api}"
TEMPLATE_ID="${TEMPLATE_ID:-}"   # vacio: se elige una plantilla desbloqueada para un usuario nuevo (puerto 80, contenedor)
NUSERS="${NUSERS:-3}"
MUTATE="${MUTATE:-0}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-laboratorios-simultaneos.txt}"
[ "$MUTATE" = "1" ] && OUT="${OUT%.txt}-mutacion.txt"
IMAGE="openvpn-hardened:latest"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
TMP_VOL="a11ml_cfg"; PFX="a11ml-c"; NODES=(1 2 3)
WORK="$(mktemp -d)"; WORKW="$(cygpath -m "$WORK" 2>/dev/null || echo "$WORK")"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
T_START=$(date +%s)
pj() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
AT=""; declare -A UID_ UT LABID LABIP
http() {  # http METODO RUTA [TOKEN] [JSON] -> cuerpo; el codigo queda en $WORK/code
  local m="$1" p="$2" t="${3:-}" b="${4:-}"
  local args=(-s -m 120 -o "$WORKW/body" -w "%{http_code}" -X "$m" "$API$p" -H 'Content-Type: application/json')
  [ -n "$t" ] && args+=(-H "Authorization: Bearer $t")
  [ -n "$b" ] && args+=(-d "$b")
  curl "${args[@]}" > "$WORK/code" 2>/dev/null; cat "$WORK/body"
}
code() { cat "$WORK/code"; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
restarts() { for n in "${NODES[@]}"; do docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r'; done | tr '\n' ','; }
reach() { docker exec "$PFX$1" wget -q -T 3 -O /dev/null "http://$2:80/" >/dev/null 2>&1; }   # reach <cliente> <ip>
tunnel_ok() { docker exec "$PFX$1" sh -c 'ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1); [ -n "$ip" ] && ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1' >/dev/null 2>&1; }
serving_node() { local n; for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$1" /run/openvpn-status.log 2>/dev/null && { echo "$n"; return; }; done; }

open_acl() { local n; for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" iptables -I LAB_ACL 1 -j ACCEPT; done; }
close_acl() { local n; for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" sh -c 'while iptables -D LAB_ACL -j ACCEPT 2>/dev/null; do :; done'; done; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  [ "$MUTATE" = "1" ] && close_acl
  local u i
  for u in $(seq 1 "$NUSERS"); do
    if [ -n "${UT[$u]:-}" ]; then
      ACT=$(http GET /labs/active "${UT[$u]}"); AID=$(echo "$ACT" | pj "(d[0] if isinstance(d,list) and d else d.get('data',d) if isinstance(d,dict) else {}).get('id','')")
      [ -n "$AID" ] && { http POST "/labs/stop/$AID" "${UT[$u]}" >/dev/null; log "laboratorio de $u detenido: HTTP $(code)"; }
    fi
  done
  if [ -n "$AT" ]; then
    for u in $(seq 1 "$NUSERS"); do
      [ -n "${UID_[$u]:-}" ] && { http DELETE "/admin/users/${UID_[$u]}" "$AT" >/dev/null; log "borrado usuario de prueba $u: HTTP $(code)"
        # un usuario que ya inicio laboratorios no se puede borrar (HTTP 500: claves foraneas de lab_instances y audit_logs);
        # se DESACTIVA (la plataforma revoca su certificado) y queda como usuario inerte a11ml-*
        [ "$(code)" = "200" ] || [ "$(code)" = "204" ] || { http PATCH "/admin/users/${UID_[$u]}/toggle-active" "$AT" >/dev/null; log "   no se pudo borrar; desactivado (HTTP $(code))"; }; }
    done
  fi
  for i in $(seq 1 "$NUSERS"); do docker rm -f "$PFX$i" >/dev/null 2>&1; done
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  rm -rf "$WORK"
  log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

log "=== vpn-multilab-test.sh (laboratorios simultaneos de $NUSERS usuarios)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r') | imagen $IMAGE ($(docker image inspect -f '{{.Id}}' $IMAGE | cut -c8-19)) | plantilla ${TEMPLATE_ID:-(automatica)}"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
RC_BEFORE=$(restarts)

# ---- administrador (solo para crear/borrar usuarios) ----
L=$(http POST /auth/login "" "{\"identifier\":\"$LAB_ADMIN_USER\",\"password\":\"$LAB_ADMIN_PASS\"}")
if [ "$(echo "$L" | pj "d.get('status','')")" = "needs_nickname" ]; then
  TK=$(echo "$L" | pj "d['ticket']"); L=$(http POST /auth/nickname/complete "" "{\"ticket\":\"$TK\",\"nickname\":\"$LAB_ADMIN_NICK\"}")
fi
AT=$(echo "$L" | pj "d.get('access_token','')")
[ -n "$AT" ] || { bad "M0" "no se pudo iniciar sesion como administrador (HTTP $(code))"; exit 1; }

# ---- usuarios normales, perfiles y clientes ----
docker volume create "$TMP_VOL" >/dev/null
TSN=$(date +%s)
for u in $(seq 1 "$NUSERS"); do
  PW="Pr-$(openssl rand -hex 8)"; EM="a11ml-$u-$TSN@example.com"
  R=$(http POST /auth/register "" "{\"email\":\"$EM\",\"password\":\"$PW\",\"nickname\":\"a11ml$u$(echo "$TSN" | tail -c 6)\"}")
  [ "$(code)" = "201" ] || { bad "M0" "registro del usuario $u: HTTP $(code)"; exit 1; }
  UT[$u]=$(echo "$R" | pj "d.get('access_token','')"); UID_[$u]=$(echo "$R" | pj "(d.get('user') or {}).get('id','')")
  # el backend emite el certificado en segundo plano tras el primer acceso del usuario: se reintenta hasta 30 s
  for _t in $(seq 1 30); do
    curl -s -o "$WORKW/$u.ovpn" -w "%{http_code}" "$API/vpn/config" -H "Authorization: Bearer ${UT[$u]}" > "$WORK/code"
    [ "$(code)" = "200" ] && break; sleep 1
  done
  [ "$(code)" = "200" ] || { bad "M0" "perfil del usuario $u: HTTP $(code)"; exit 1; }
  { grep -v '^remote ' "$WORK/$u.ovpn"; echo "remote $HAPROXY 1194"; } | docker run --rm -i -v "$TMP_VOL":/cfg --entrypoint sh "$IMAGE" -c "cat > /cfg/c$u.ovpn"
  docker run -d --name "$PFX$u" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/cfg:ro --entrypoint sh "$IMAGE" -c "openvpn --config /cfg/c$u.ovpn --log /tmp/ovpn.log" >/dev/null
done
log "$NUSERS usuarios normales registrados (id de cada uno = CN de su certificado); clientes arrancados"
t=0; while [ "$t" -lt 120 ]; do A=0; for u in $(seq 1 "$NUSERS"); do tunnel_ok "$u" && A=$((A+1)); done; [ "$A" -eq "$NUSERS" ] && break; sleep 3; t=$((t+3)); done
[ "$A" -eq "$NUSERS" ] && ok "M0" "los $NUSERS clientes tienen tunel (${t} s); nodos: $(for u in $(seq 1 "$NUSERS"); do printf 'u%s=node%s ' "$u" "$(serving_node "${UID_[$u]}")"; done)" || { bad "M0" "solo $A de $NUSERS clientes con tunel"; exit 1; }
for u in $(seq 1 "$NUSERS"); do
  for i in $(seq 1 30); do ST=$(http GET /vpn/status "${UT[$u]}"); case "$ST" in *'"connected":true'*) break;; esac; sleep 1; done
done

# ---- M1: todos inician su laboratorio a la vez ----
if [ -z "$TEMPLATE_ID" ]; then
  TEMPLATE_ID=$(curl -s -m 30 "$API/labs/templates/unlocks" -H "Authorization: Bearer ${UT[1]}" | pj "next((t['id'] for t in d if t.get('unlocked') and str(t.get('ports'))=='80' and t.get('delivery_mode')=='container'),'')")
  TEMPLATE_ID="${TEMPLATE_ID:-120805b9-2a73-4e67-b4c0-ce77d8f9bcc3}"
  log "plantilla elegida (desbloqueada para un usuario nuevo, puerto 80): $TEMPLATE_ID"
fi
log ""; log "--- M1: los $NUSERS usuarios inician su laboratorio a la vez ---"
for u in $(seq 1 "$NUSERS"); do
  ( R=$(curl -s -m 120 -X POST -H "Authorization: Bearer ${UT[$u]}" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TEMPLATE_ID\"}" -w '\n%{http_code}' "$API/labs/start"); echo "$u $(echo "$R" | tail -n 1) $(echo "$R" | sed '$d' | head -c 160 | tr -d '\n')" > "$WORK/start_$u.txt" ) &
done; wait
for u in $(seq 1 "$NUSERS"); do
  read -r _ C REST < "$WORK/start_$u.txt"; log "usuario $u: POST /labs/start -> HTTP $C"
  if [ "$C" != "200" ] && [ "$C" != "201" ]; then log "   respuesta: $REST"; fi
done
for u in $(seq 1 "$NUSERS"); do
  for i in $(seq 1 90); do
    ACT=$(http GET /labs/active "${UT[$u]}")
    LABID[$u]=$(echo "$ACT" | pj "(d[0] if isinstance(d,list) and d else d.get('data',d) if isinstance(d,dict) else {}).get('id','')")
    LABIP[$u]=$(echo "$ACT" | grep -o '172\.20\.[0-9]*\.[0-9]*' | head -n 1)
    [ -n "${LABID[$u]}" ] && [ -n "${LABIP[$u]}" ] && break; sleep 1
  done
  log "usuario $u: laboratorio ${LABID[$u]:-?} ip ${LABIP[$u]:-?}"
done
NLAB=0; for u in $(seq 1 "$NUSERS"); do [ -n "${LABIP[$u]:-}" ] && NLAB=$((NLAB+1)); done
[ "$NLAB" -eq "$NUSERS" ] || { bad "M1" "solo $NLAB de $NUSERS usuarios obtuvieron laboratorio"; exit 1; }
NDIST=$(for u in $(seq 1 "$NUSERS"); do echo "${LABIP[$u]}"; done | sort -u | wc -l)
[ "$NDIST" -eq "$NUSERS" ] && ok "M1a" "los $NUSERS laboratorios tienen IP distinta" || bad "M1a" "IPs repetidas ($NDIST distintas de $NUSERS)"
OKN=0; T0=$(date +%s)
for u in $(seq 1 "$NUSERS"); do
  g=""; for i in $(seq 1 90); do reach "$u" "${LABIP[$u]}" && { g=1; break; }; sleep 1; done
  [ -n "$g" ] && OKN=$((OKN+1)) || log "   usuario $u no llego a su laboratorio ${LABIP[$u]} en 90 s"
done
[ "$OKN" -eq "$NUSERS" ] && ok "M1b" "cada cliente llega a SU laboratorio, los $NUSERS a la vez (${OKN}/${NUSERS}; $(( $(date +%s) - T0 )) s tras iniciarlos)" || bad "M1b" "solo $OKN de $NUSERS clientes llegan a su laboratorio"

# ---- M2: aislamiento entre usuarios ----
log ""; log "--- M2: ningun cliente llega al laboratorio de otro ---"
[ "$MUTATE" = "1" ] && { open_acl; log "MUTACION: LAB_ACL abierta (-j ACCEPT) en los 3 nodos"; sleep 2; }
LEAK=0; CHK=0
for u in $(seq 1 "$NUSERS"); do
  reach "$u" "${LABIP[$u]}" || log "   control positivo: el usuario $u ya no llega a su propio laboratorio"
  for v in $(seq 1 "$NUSERS"); do
    [ "$u" = "$v" ] && continue
    CHK=$((CHK+1)); hit=0
    for r in 1 2 3; do [ "$MUTATE" = "1" ] && open_acl; reach "$u" "${LABIP[$v]}" && hit=$((hit+1)); done
    if [ "$hit" -gt 0 ]; then LEAK=$((LEAK+1)); log "   FUGA: el cliente $u llego $hit/3 veces al laboratorio del usuario $v (${LABIP[$v]})"; fi
  done
done
[ "$LEAK" -eq 0 ] && ok "M2" "$CHK comprobaciones cruzadas (x3 intentos): ningun cliente llega al laboratorio de otro usuario" || bad "M2" "$LEAK de $CHK comprobaciones cruzadas llegaron a un laboratorio ajeno"

[ "$MUTATE" = "1" ] && { close_acl; log "MUTACION: LAB_ACL restaurada"; }
# ---- M3: detener un laboratorio no afecta a los demas ----
log ""; log "--- M3: se detiene el laboratorio del usuario 1 ---"
http POST "/labs/stop/${LABID[1]}" "${UT[1]}" >/dev/null; log "POST /labs/stop (usuario 1) -> HTTP $(code)"
GONE=""; for i in $(seq 1 60); do reach 1 "${LABIP[1]}" || { GONE=1; break; }; sleep 1; done
[ -n "$GONE" ] && ok "M3a" "el usuario 1 deja de llegar a su laboratorio detenido" || bad "M3a" "el laboratorio detenido sigue accesible"
OTH=0; for u in $(seq 2 "$NUSERS"); do reach "$u" "${LABIP[$u]}" && OTH=$((OTH+1)); done
[ "$OTH" -eq $((NUSERS-1)) ] && ok "M3b" "los otros $((NUSERS-1)) usuarios conservan el acceso a su laboratorio" || bad "M3b" "solo $OTH de $((NUSERS-1)) usuarios conservan el acceso"
LABID[1]=""

# ---- M4 ----
RC_AFTER=$(restarts)
[ "$RC_BEFORE" = "$RC_AFTER" ] && ok "M4" "ningun nodo OpenVPN se reinicio (RestartCount $RC_AFTER)" || bad "M4" "reinicios de nodos: antes $RC_BEFORE despues $RC_AFTER"
log ""; log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
