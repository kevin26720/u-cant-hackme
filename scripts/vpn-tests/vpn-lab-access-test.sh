#!/usr/bin/env bash
# =============================================================================
# vpn-lab-access-test.sh - Acceso a un LABORATORIO REAL por el tunel, y tras reconectar (actividad 17, RNF-03):
# usa la plataforma local completa (backend real, plantilla real con contenedor) y el cluster real.
#
#   A0  sin tunel, la plataforma rechaza iniciar un laboratorio (412) y un contenedor sin tunel no llega al laboratorio
#   A1  con el tunel activo se inicia el laboratorio y el cliente llega a su servicio HTTP por el tunel (se mide el
#       tiempo desde el inicio del laboratorio, que incluye la sincronizacion de LAB_ACL)
#   A2  se mata el nodo que atiende al cliente (kill -9 del PID real desde el host); se mide en cuanto vuelve a haber
#       tunel y en cuanto vuelve a haber acceso al laboratorio (tunel + resincronizacion de LAB_ACL)
#   A3  se detiene el laboratorio; el acceso desaparece (control: el acceso dependia del permiso)
# Usa un usuario administrador LOCAL de la plataforma (variables LAB_ADMIN_USER y LAB_ADMIN_PASS; nunca se escriben en
# archivos ni en la salida). La peticion GET /vpn/config emite (si no existe) el certificado de ESE usuario en la PKI real.
# Siempre detiene el laboratorio, borra el cliente de prueba y restaura nodos/HAProxy (trap).
# JUMP=1: en A2 se DETIENE el nodo (docker stop) y se mantiene caido hasta medir, para forzar el salto a OTRO nodo con IP nueva
#   (con kill -9 el nodo reinicia en ~6 s y el cliente puede volver al mismo). El umbral de acceso al laboratorio es entonces
#   LAB_THRESHOLD_S (por defecto THRESHOLD_S + 10 s de sincronizacion de LAB_ACL).
# Variables: LAB_ADMIN_USER, LAB_ADMIN_PASS (obligatorias), TEMPLATE_ID, API (http://127.0.0.1:4000/api), THRESHOLD_S (60), OUT
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
: "${LAB_ADMIN_USER:?falta LAB_ADMIN_USER}"; : "${LAB_ADMIN_PASS:?falta LAB_ADMIN_PASS}"
API="${API:-http://127.0.0.1:4000/api}"
TEMPLATE_ID="${TEMPLATE_ID:-120805b9-2a73-4e67-b4c0-ce77d8f9bcc3}"
THRESHOLD_S="${THRESHOLD_S:-60}"
JUMP="${JUMP:-0}"
LAB_THRESHOLD_S="${LAB_THRESHOLD_S:-$((THRESHOLD_S+10))}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-acceso-laboratorio.txt}"
IMAGE="openvpn-hardened:latest"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
CL="a6lab-cliente"; CTRL="a6lab-control"; NODES=(1 2 3)
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
T_START=$(date +%s)
TOK=""; LAB_ID=""; LAB_IP=""
jget() { python -c "import sys,json,re
try:
    d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
d=d.get('data',d) if isinstance(d,dict) else d
k=sys.argv[1]
if isinstance(d,list): d=d[0] if d else {}
print(d.get(k,'') if isinstance(d,dict) else '')" "$1"; }
api() {  # METHOD PATH [JSON]
  if [ $# -ge 3 ]; then curl -s -m 120 -X "$1" -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d "$3" -w '\n%{http_code}' "$API$2"
  else curl -s -m 120 -X "$1" -H "Authorization: Bearer $TOK" -w '\n%{http_code}' "$API$2"; fi
}
code_of() { tail -n 1; }
body_of() { sed '$d'; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  if [ -n "$TOK" ]; then
    ACT=$(curl -s -m 20 -H "Authorization: Bearer $TOK" "$API/labs/active" 2>/dev/null)
    AID=$(printf '%s' "$ACT" | jget id)
    [ -n "$AID" ] && curl -s -m 60 -X POST -H "Authorization: Bearer $TOK" "$API/labs/stop/$AID" >/dev/null 2>&1 && log "laboratorio $AID detenido"
  fi
  docker rm -f "$CL" "$CTRL" >/dev/null 2>&1
  for n in "${NODES[@]}"; do [ "$(docker inspect -f '{{.State.Running}}' cibersistema-openvpn-node$n 2>/dev/null)" = "true" ] || docker start cibersistema-openvpn-node$n >/dev/null 2>&1; done
  [ "$(docker inspect -f '{{.State.Running}}' $HAPROXY 2>/dev/null)" = "true" ] || docker start "$HAPROXY" >/dev/null 2>&1
  log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

free_mb() { local kb; kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n '); [[ "$kb" =~ ^[0-9]+$ ]] && echo $((kb/1024)) || echo 99999; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
elapsed() { awk -v a="$1" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'; }
reach() { docker exec "$CL" wget -q -T 2 -O /dev/null "http://$LAB_IP:80/" >/dev/null 2>&1; }
tunnel_ok() { docker exec "$CL" sh -c 'ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1); [ -n "$ip" ] && ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1' >/dev/null 2>&1; }
serving_node() { local n; for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$UID_" /run/openvpn-status.log 2>/dev/null && { echo "$n"; return; }; done; }

log "=== vpn-lab-access-test.sh (acceso a un laboratorio real; actividad 17)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | API=$API THRESHOLD_S=$THRESHOLD_S"
F=$(free_mb); log "RAM libre ${F} MB (minimo ${RAM_MIN_MB})"; [ "$F" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente"; exit 2; }
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy"; exit 1; }; done

# --- sesion (el usuario y la contrasena no se imprimen) ---
LOGIN=$(curl -s -m 20 -X POST -H 'Content-Type: application/json' -d "$(python -c "import json,os;print(json.dumps({'identifier':os.environ['LAB_ADMIN_USER'],'password':os.environ['LAB_ADMIN_PASS']}))")" "$API/auth/login")
TOK=$(printf '%s' "$LOGIN" | python -c "import sys,json;d=json.load(sys.stdin);d=d.get('data',d);print(d.get('access_token',''))" 2>/dev/null)
UID_=$(printf '%s' "$LOGIN" | python -c "import sys,json;d=json.load(sys.stdin);d=d.get('data',d);print(d.get('user',{}).get('id',''))" 2>/dev/null)
[ -n "$TOK" ] && [ -n "$UID_" ] || { log "no se pudo iniciar sesion en la plataforma local"; exit 1; }
log "sesion iniciada (usuario de la plataforma local; CN del certificado = su id)"

# --- A0: sin tunel no se puede iniciar un laboratorio ---
R=$(api POST /labs/start "{\"templateId\":\"$TEMPLATE_ID\"}"); C=$(printf '%s' "$R" | code_of)
if [ "$C" = "412" ]; then ok "A0a" "sin tunel activo la plataforma rechaza iniciar el laboratorio (412)"; else bad "A0a" "esperaba 412 sin tunel y obtuve $C"; fi

# --- perfil real emitido por el backend y cliente de prueba ---
PROF=$(curl -s -m 30 -H "Authorization: Bearer $TOK" "$API/vpn/config")
case "$PROF" in "{"*) PROF=$(printf '%s' "$PROF" | python -c "import sys,json;d=json.load(sys.stdin);d=d.get('data',d);print(d if isinstance(d,str) else d.get('config',''))");; esac
printf '%s' "$PROF" | grep -q '^remote ' || { log "el backend no devolvio un perfil .ovpn"; exit 1; }
log "perfil del backend: $(printf '%s\n' "$PROF" | grep -c .) lineas; remote(s) originales: $(printf '%s\n' "$PROF" | grep '^remote ' | tr '\n' ';')"
# Dentro de Docker el cliente llega a HAProxy por su nombre; el resto del perfil es el del backend
PROF=$(printf '%s\n' "$PROF" | sed "s/^remote localhost 1194/remote $HAPROXY 1194/")
printf '%s\n' "$PROF" | grep -q '^connect-retry' || PROF=$(printf '%s\nconnect-retry 1 5\n' "$PROF")
docker run -d --name "$CL" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun --entrypoint sh "$IMAGE" -c 'sleep 3600' >/dev/null
printf '%s\n' "$PROF" | docker exec -i "$CL" sh -c 'cat > /tmp/c.ovpn'
docker exec -d "$CL" sh -c 'openvpn --config /tmp/c.ovpn --log /tmp/ovpn.log'
for i in $(seq 1 60); do tunnel_ok && break; sleep 2; done
if tunnel_ok; then ok "T0" "tunel establecido con el perfil emitido por el backend"; else bad "T0" "el tunel no se establecio"; docker exec "$CL" tail -n 15 /tmp/ovpn.log | tee -a "$OUT"; exit 1; fi
# los nodos publican el estado cada 5 s: se espera a que la plataforma vea la sesion (como haria un usuario antes de iniciar el reto)
for i in $(seq 1 30); do ST=$(curl -s -m 10 -H "Authorization: Bearer $TOK" "$API/vpn/status"); case "$ST" in *'"connected":true'*) break;; esac; sleep 1; done
log "GET /vpn/status (tras ${i}s): $ST; nodo atendiendo: node$(serving_node)"

# --- A1: iniciar el laboratorio y llegar a el ---
T_LAB=$(date +%s.%N)
R=$(api POST /labs/start "{\"templateId\":\"$TEMPLATE_ID\"}"); C=$(printf '%s' "$R" | code_of)
if [ "$C" != "200" ] && [ "$C" != "201" ]; then bad "A1" "no se pudo iniciar el laboratorio (HTTP $C): $(printf '%s' "$R" | body_of | cut -c1-200)"; exit 1; fi
for i in $(seq 1 60); do
  ACT=$(curl -s -m 20 -H "Authorization: Bearer $TOK" "$API/labs/active")
  LAB_ID=$(printf '%s' "$ACT" | jget id); LAB_IP=$(printf '%s' "$ACT" | grep -o '172\.20\.[0-9]*\.[0-9]*' | head -n 1)
  [ -n "$LAB_ID" ] && [ -n "$LAB_IP" ] && break; sleep 1
done
log "laboratorio iniciado: id=$LAB_ID ip=$LAB_IP"
[ -n "$LAB_IP" ] || { bad "A1" "no se obtuvo la IP del laboratorio"; exit 1; }
# control A0b: un contenedor en la misma red SIN tunel no llega al laboratorio
docker run -d --name "$CTRL" --network "$NET" --entrypoint sh "$IMAGE" -c 'sleep 600' >/dev/null
if docker exec "$CTRL" wget -q -T 3 -O /dev/null "http://$LAB_IP:80/" >/dev/null 2>&1; then bad "A0b" "un contenedor sin tunel SI llega al laboratorio"; else ok "A0b" "un contenedor sin tunel no llega al laboratorio (el laboratorio solo es accesible por el tunel)"; fi
docker rm -f "$CTRL" >/dev/null 2>&1
REACH=""; for i in $(seq 1 120); do reach && { REACH=$(elapsed "$T_LAB"); break; }; sleep 1; done
if [ -n "$REACH" ] && awk -v x="$REACH" -v t="$THRESHOLD_S" 'BEGIN{exit !(x<=t)}'; then ok "A1" "el cliente llega al laboratorio por el tunel ${REACH}s despues de iniciarlo (incluye la sincronizacion de LAB_ACL)"; else bad "A1" "el cliente no llego al laboratorio en ${THRESHOLD_S}s (medido: ${REACH:-NA})"; fi
log "respuesta HTTP del laboratorio (primeros bytes): $(docker exec "$CL" wget -q -T 3 -O - "http://$LAB_IP:80/" 2>/dev/null | head -c 60 | tr -d '\r\n')"

# --- A2: caida brusca del nodo que atiende ---
VN=$(serving_node); [ -n "$VN" ] || { bad "A2" "no se identifico el nodo que atiende"; exit 1; }
TPID=$(docker inspect -f '{{.State.Pid}}' cibersistema-openvpn-node$VN | tr -d '\r'); TIMG=$(docker inspect -f '{{.Config.Image}}' cibersistema-openvpn-node$VN | tr -d '\r')
if [ "$JUMP" = "1" ]; then log "el cliente esta en node$VN; JUMP=1: docker stop de node$VN (se mantiene caido)"; TK=$(date +%s.%N); docker stop "cibersistema-openvpn-node$VN" >/dev/null
else log "el cliente esta en node$VN; kill -9 del PID $TPID"; TK=$(date +%s.%N); docker run --rm --pid=host --privileged --user root --entrypoint sh "$TIMG" -c "kill -9 $TPID" >/dev/null; fi
TUN=""; LABREC=""; LOST=0
for i in $(seq 1 240); do
  if [ -z "$TUN" ] && tunnel_ok; then TUN=$(elapsed "$TK"); fi
  if reach; then
    if [ "$LOST" -eq 1 ]; then LABREC=$(elapsed "$TK"); break; fi
  else LOST=1; fi
  sleep 0.5
done
if [ "$LOST" -eq 0 ]; then log "(el acceso al laboratorio no llego a interrumpirse en la ventana de muestreo)"; fi
NEWN=$(serving_node)
if [ -n "$LABREC" ] && awk -v x="$LABREC" -v t="$LAB_THRESHOLD_S" 'BEGIN{exit !(x<=t)}'; then ok "A2" "tras caer node$VN el acceso al laboratorio se interrumpio y volvio a los ${LABREC}s (<= ${LAB_THRESHOLD_S}s; tunel de vuelta a los ${TUN:-NA}s; nodo nuevo: node${NEWN:-?})"; else bad "A2" "el acceso al laboratorio no volvio en ${LAB_THRESHOLD_S}s tras caer node$VN (medido: ${LABREC:-NA}; tunel: ${TUN:-NA})"; fi
if [ "$JUMP" = "1" ]; then if [ -n "$NEWN" ] && [ "$NEWN" != "$VN" ]; then ok "A2b" "el cliente salto a otro nodo (node$VN -> node$NEWN) y el laboratorio siguio accesible con la IP nueva ($(docker exec "$CL" ip -4 -o addr show tun0 | awk '{print $4}'))"; else bad "A2b" "el cliente no salto a otro nodo (ahora en node${NEWN:-?})"; fi; docker start "cibersistema-openvpn-node$VN" >/dev/null; fi
for k in $(seq 1 40); do [ "$(node_health "$VN")" = "healthy" ] && break; sleep 2; done

# --- A3: sin laboratorio, sin acceso ---
R=$(api POST "/labs/stop/$LAB_ID"); C=$(printf '%s' "$R" | code_of); log "POST /labs/stop -> HTTP $C"; LAB_ID_STOPPED=$LAB_ID; LAB_ID=""
GONE=""; for i in $(seq 1 40); do reach || { GONE=1; break; }; sleep 1; done
if [ -n "$GONE" ]; then ok "A3" "detenido el laboratorio, el cliente deja de llegar a el"; else bad "A3" "el laboratorio detenido sigue accesible"; fi

log ""
log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=$(( $(date +%s) - T_START )) s ==="
for n in "${NODES[@]}"; do log "node$n: $(node_health "$n"), RestartCount=$(docker inspect -f '{{.RestartCount}}' cibersistema-openvpn-node$n | tr -d '\r')"; done
[ "$FAIL" -eq 0 ]
