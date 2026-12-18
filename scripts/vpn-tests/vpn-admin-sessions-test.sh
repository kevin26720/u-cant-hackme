#!/usr/bin/env bash
# =============================================================================
# vpn-admin-sessions-test.sh - RNF-10.1: consulta de administrador de sesiones VPN activas
# (GET /api/admin/vpn/sessions) con la plataforma y el cluster reales y tuneles reales.
# NUSERS usuarios normales conectan su cliente por HAProxy con el perfil emitido por la plataforma. Se comprueba:
#   S1  el administrador recibe 200, available=true y cada usuario aparece con su correo/nickname
#   S2  la IP de tunel y el nodo de cada sesion coinciden con las del cliente (tun0) y con el nodo que lo atiende
#   S3  los bytes de una sesion crecen (>= 20 kB) tras generar ~80 kB de trafico (<= 15 s)
#   S4  un usuario normal recibe 403 y sin token se recibe 401
#   S5  al desconectar un cliente, su sesion desaparece de la lista (<= 15 s) y las demas siguen
# Necesita un administrador LOCAL (LAB_ADMIN_USER, LAB_ADMIN_PASS por variables de entorno; no se escriben en archivos
# ni en la salida; LAB_ADMIN_NICK si la cuenta no tiene nickname). Siempre borra los usuarios y contenedores (trap).
# Variables: NUSERS (3), API, OUT, RAM_MIN_MB (1536), THRESHOLD_S (15)
# Codigo de salida: 0 si todo PASS.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
: "${LAB_ADMIN_USER:?falta LAB_ADMIN_USER}"; : "${LAB_ADMIN_PASS:?falta LAB_ADMIN_PASS}"
LAB_ADMIN_NICK="${LAB_ADMIN_NICK:-ops-admin-qa}"
API="${API:-http://127.0.0.1:4000/api}"
NUSERS="${NUSERS:-3}"; RAM_MIN_MB="${RAM_MIN_MB:-1536}"; THRESHOLD_S="${THRESHOLD_S:-15}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-sesiones-admin.txt}"
IMAGE="openvpn-hardened:latest"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
TMP_VOL="a1adm_cfg"; PFX="a1adm-c"; NODES=(1 2 3)
WORK="$(mktemp -d)"; WORKW="$(cygpath -m "$WORK" 2>/dev/null || echo "$WORK")"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
pj() { python -c "import sys,json; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
AT=""; declare -A UID_ UT UMAIL
http() {
  local m="$1" p="$2" t="${3:-}" b="${4:-}"
  local args=(-s -m 60 -o "$WORKW/body" -w "%{http_code}" -X "$m" "$API$p" -H 'Content-Type: application/json')
  [ -n "$t" ] && args+=(-H "Authorization: Bearer $t")
  [ -n "$b" ] && args+=(-d "$b")
  curl "${args[@]}" > "$WORK/code" 2>/dev/null; cat "$WORK/body"
}
code() { cat "$WORK/code"; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
free_mb() { local kb; kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n '); [[ "$kb" =~ ^[0-9]+$ ]] && echo $((kb/1024)) || echo 9999; }
tun_ip() { docker exec "$PFX$1" sh -c 'ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1' 2>/dev/null | tr -d '\r'; }
tunnel_ok() { docker exec "$PFX$1" sh -c 'ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1); [ -n "$ip" ] && ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1' >/dev/null 2>&1; }
serving_node() { local n; for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$1" /run/openvpn-status.log 2>/dev/null && { echo "$n"; return; }; done; }
sessions() { http GET /admin/vpn/sessions "$AT"; }   # cuerpo JSON
sess_field() { echo "$1" | pj "next((s.get('$3') for s in d['sessions'] if s['user_id']=='$2'), '')"; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  local u i
  if [ -n "$AT" ]; then
    for u in $(seq 1 "$NUSERS"); do
      [ -n "${UID_[$u]:-}" ] && { http DELETE "/admin/users/${UID_[$u]}" "$AT" >/dev/null; log "borrado usuario de prueba $u: HTTP $(code)"
        [ "$(code)" = "200" ] || [ "$(code)" = "204" ] || { http PATCH "/admin/users/${UID_[$u]}/toggle-active" "$AT" >/dev/null; log "   no se pudo borrar; desactivado (HTTP $(code))"; }; }
    done
  fi
  for i in $(seq 1 "$NUSERS"); do docker rm -f "$PFX$i" >/dev/null 2>&1; done
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  rm -rf "$WORK"
  log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

log "=== vpn-admin-sessions-test.sh (GET /admin/vpn/sessions con $NUSERS tuneles reales)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r') | imagen $IMAGE ($(docker image inspect -f '{{.Id}}' $IMAGE | cut -c8-19)) | umbral ${THRESHOLD_S} s"
F=$(free_mb); log "RAM libre ${F} MB (minimo ${RAM_MIN_MB})"; [ "$F" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente"; exit 2; }
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done

L=$(http POST /auth/login "" "{\"identifier\":\"$LAB_ADMIN_USER\",\"password\":\"$LAB_ADMIN_PASS\"}")
if [ "$(echo "$L" | pj "d.get('status','')")" = "needs_nickname" ]; then
  TK=$(echo "$L" | pj "d['ticket']"); L=$(http POST /auth/nickname/complete "" "{\"ticket\":\"$TK\",\"nickname\":\"$LAB_ADMIN_NICK\"}")
fi
AT=$(echo "$L" | pj "d.get('access_token','')")
[ -n "$AT" ] || { bad "S0" "no se pudo iniciar sesion como administrador (HTTP $(code))"; exit 1; }

docker volume create "$TMP_VOL" >/dev/null
TSN=$(date +%s)
for u in $(seq 1 "$NUSERS"); do
  PW="Pr-$(openssl rand -hex 8)"; UMAIL[$u]="a1adm-$u-$TSN@example.com"
  R=$(http POST /auth/register "" "{\"email\":\"${UMAIL[$u]}\",\"password\":\"$PW\",\"nickname\":\"a1adm$u$(echo "$TSN" | tail -c 6)\"}")
  [ "$(code)" = "201" ] || { bad "S0" "registro del usuario $u: HTTP $(code)"; exit 1; }
  UT[$u]=$(echo "$R" | pj "d.get('access_token','')"); UID_[$u]=$(echo "$R" | pj "(d.get('user') or {}).get('id','')")
  curl -s -o "$WORKW/$u.ovpn" -w "%{http_code}" "$API/vpn/config" -H "Authorization: Bearer ${UT[$u]}" > "$WORK/code"
  [ "$(code)" = "200" ] || { bad "S0" "perfil del usuario $u: HTTP $(code)"; exit 1; }
  { grep -v '^remote ' "$WORK/$u.ovpn"; echo "remote $HAPROXY 1194"; } | docker run --rm -i -v "$TMP_VOL":/cfg --entrypoint sh "$IMAGE" -c "cat > /cfg/c$u.ovpn"
  docker run -d --name "$PFX$u" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/cfg:ro --entrypoint sh "$IMAGE" -c "openvpn --config /cfg/c$u.ovpn --log /tmp/ovpn.log" >/dev/null
done
t=0; while [ "$t" -lt 120 ]; do A=0; for u in $(seq 1 "$NUSERS"); do tunnel_ok "$u" && A=$((A+1)); done; [ "$A" -eq "$NUSERS" ] && break; sleep 3; t=$((t+3)); done
[ "$A" -eq "$NUSERS" ] && log "los $NUSERS clientes tienen tunel (${t} s)" || { bad "S0" "solo $A de $NUSERS clientes con tunel"; exit 1; }

# ---- S1 / S2 ----
log ""; log "--- S1/S2: lista del administrador frente a la realidad ---"
sleep 6   # el estado de los nodos se refresca cada 5 s
B=$(sessions); C=$(code)
if [ "$C" = "200" ] && [ "$(echo "$B" | pj "d.get('available')")" = "True" ]; then ok "S1" "HTTP 200, available=true, count=$(echo "$B" | pj "d['count']")"; else bad "S1" "HTTP $C cuerpo: $(echo "$B" | head -c 200)"; fi
for u in $(seq 1 "$NUSERS"); do
  id="${UID_[$u]}"; em=$(sess_field "$B" "$id" email); ip=$(sess_field "$B" "$id" tunnel_ip); nd=$(sess_field "$B" "$id" node)
  cip=$(tun_ip "$u"); sn=$(serving_node "$id")
  [ "$em" = "${UMAIL[$u]}" ] && ok "S1" "usuario $u aparece con su correo" || bad "S1" "usuario $u: correo '$em' (esperado ${UMAIL[$u]})"
  if [ -n "$ip" ] && [ "$ip" = "$cip" ]; then ok "S2" "usuario $u: IP de tunel $ip = tun0 del cliente"; else bad "S2" "usuario $u: IP lista '$ip' vs cliente '$cip'"; fi
  if [ -n "$nd" ] && [ "$nd" = "node$sn" -o "$nd" = "$sn" -o "$nd" = "openvpn-node$sn" -o "$nd" = "cibersistema-openvpn-node$sn" ]; then ok "S2" "usuario $u: nodo '$nd' = el que lo atiende (node$sn)"; else bad "S2" "usuario $u: nodo lista '$nd' vs atiende node$sn"; fi
done

# ---- S3 ----
log ""; log "--- S3: los bytes crecen con trafico ---"
id1="${UID_[1]}"; B0=$(sessions); R0=$(sess_field "$B0" "$id1" bytes_received); S0=$(sess_field "$B0" "$id1" bytes_sent)
docker exec "$PFX""1" sh -c "ip=\$(ip -4 -o addr show tun0 | awk '{print \$4}' | cut -d/ -f1); ping -c 40 -s 1000 -i 0.05 \"\${ip%.*}.1\" >/dev/null 2>&1"
t=0; GR=0
while [ "$t" -le "$THRESHOLD_S" ]; do
  B1=$(sessions); R1=$(sess_field "$B1" "$id1" bytes_received); S1=$(sess_field "$B1" "$id1" bytes_sent)
  # el trafico generado son ~80 kB (40 pings de 1000 bytes, ida y vuelta); se exige >= 20 kB para no confundirlo con keepalives
  if [ $(( (${R1:-0}-${R0:-0}) + (${S1:-0}-${S0:-0}) )) -ge 20000 ]; then GR=1; break; fi
  sleep 1; t=$((t+1))
done
[ "$GR" = "1" ] && ok "S3" "bytes crecieron en ${t} s tras el trafico (rx $R0->$R1, tx $S0->$S1; umbral ${THRESHOLD_S} s)" || bad "S3" "bytes sin cambio (rx $R0->${R1:-?}, tx $S0->${S1:-?})"

# ---- S4 ----
log ""; log "--- S4: control de acceso ---"
http GET /admin/vpn/sessions "${UT[1]}" >/dev/null; [ "$(code)" = "403" ] && ok "S4" "usuario normal: 403" || bad "S4" "usuario normal: HTTP $(code)"
http GET /admin/vpn/sessions "" >/dev/null; [ "$(code)" = "401" ] && ok "S4" "sin token: 401" || bad "S4" "sin token: HTTP $(code)"

# ---- S5 ----
log ""; log "--- S5: una sesion cerrada desaparece ---"
docker stop -t 5 "$PFX""2" >/dev/null 2>&1
t=0; GONE=0
while [ "$t" -le "$THRESHOLD_S" ]; do
  B=$(sessions); P=$(sess_field "$B" "${UID_[2]}" user_id)
  [ -z "$P" ] && { GONE=1; break; }
  sleep 1; t=$((t+1))
done
[ "$GONE" = "1" ] && ok "S5" "la sesion del usuario 2 desaparecio en ${t} s tras detener su cliente (umbral ${THRESHOLD_S} s)" || bad "S5" "la sesion del usuario 2 sigue en la lista tras ${THRESHOLD_S} s"
K1=$(sess_field "$B" "${UID_[1]}" user_id); K3=$(sess_field "$B" "${UID_[3]}" user_id)
[ -n "$K1" ] && [ -n "$K3" ] && ok "S5" "las sesiones de los usuarios 1 y 3 siguen" || bad "S5" "faltan sesiones de los demas (u1='$K1' u3='$K3')"

log ""; log "=== RESULTADO: $PASS PASS, $FAIL FAIL ==="
[ "$FAIL" -eq 0 ]
