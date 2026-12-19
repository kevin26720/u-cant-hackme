#!/usr/bin/env bash
# =============================================================================
# vpn-capture-lab-test.sh - RNF-01 criterio 3 con un LABORATORIO REAL: una captura de trafico entre el cliente y
# el servidor, mientras el usuario usa un laboratorio de verdad por el tunel, no muestra contenido en claro.
#
# Diferencia con vpn-capture-test.sh: aquel envia un marcador UDP a la IP del servidor dentro del tunel; este inicia un
# laboratorio con la plataforma real (administrador, perfil emitido por el backend), el cliente le hace peticiones HTTP
# con un marcador en la URL y un sniffer (socket AF_PACKET, en el mismo espacio de red del cliente) captura a la vez:
#   tun0 : DENTRO del tunel; la peticion ("GET ", "HTTP/1.1", el marcador) y la respuesta del laboratorio (HTML) DEBEN verse.
#   eth0 : FUERA del tunel; no debe verse ninguno de ellos.
#
# Casos: L0 control en tun0 (peticion y respuesta en claro dentro del tunel); L0b control en eth0 (un texto enviado en
# claro fuera del tunel si se ve); L1 marcador ausente en eth0; L2 sin "GET ", "HTTP/1.1" ni HTML en eth0; L3 eth0 capturo
# trafico; L4 el cliente solo mantiene su conexion TCP al 1194 de HAProxy.
# Siempre detiene el laboratorio y borra el cliente (trap). No modifica la PKI (usa el certificado del propio administrador).
#
# Variables: LAB_ADMIN_USER, LAB_ADMIN_PASS (obligatorias; no se escriben en archivos ni en la salida), TEMPLATE_ID, API, OUT, HAP
# Codigo de salida: 0 si no hay FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
: "${LAB_ADMIN_USER:?falta LAB_ADMIN_USER}"; : "${LAB_ADMIN_PASS:?falta LAB_ADMIN_PASS}"
API="${API:-http://127.0.0.1:4000/api}"
TEMPLATE_ID="${TEMPLATE_ID:-120805b9-2a73-4e67-b4c0-ce77d8f9bcc3}"
HAP="${HAP:-cibersistema-haproxy-lb}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-captura-laboratorio.txt}"
IMAGE="openvpn-hardened:latest"; SNIFF_IMAGE="python:3.11-slim-bookworm"; NET="ctf_app_network"
CL="a1capl-cliente"; SN="a1capl-sniffer"
MARK="MARCADOR-LAB-REAL-RNF01-3"; MARK2="CONTROL-FUERA-DEL-TUNEL-LAB"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS_N=0; FAIL_N=0
check() { if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"; else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi; [ -n "${4:-}" ] && log "        $4"; }
T_START=$(date +%s)
TOK=""; LAB_ID=""; LAB_IP=""
jget() { python3 -c "import sys,json
try:
    d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
d=d.get('data',d) if isinstance(d,dict) else d
k=sys.argv[1]
if isinstance(d,list): d=d[0] if d else {}
print(d.get(k,'') if isinstance(d,dict) else '')" "$1"; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  if [ -n "$TOK" ]; then
    AID=$(curl -s -m 20 -H "Authorization: Bearer $TOK" "$API/labs/active" 2>/dev/null | jget id)
    [ -n "$AID" ] && curl -s -m 60 -X POST -H "Authorization: Bearer $TOK" "$API/labs/stop/$AID" >/dev/null 2>&1 && log "laboratorio $AID detenido"
  fi
  docker rm -f "$CL" "$SN" >/dev/null 2>&1
  log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

log "=== vpn-capture-lab-test.sh (RNF-01.3 con laboratorio real)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r') | API=$API | plantilla $TEMPLATE_ID"
docker image inspect "$SNIFF_IMAGE" >/dev/null 2>&1 || { log "falta la imagen $SNIFF_IMAGE"; exit 1; }

LOGIN=$(curl -s -m 20 -X POST -H 'Content-Type: application/json' -d "$(python3 -c "import json,os;print(json.dumps({'identifier':os.environ['LAB_ADMIN_USER'],'password':os.environ['LAB_ADMIN_PASS']}))")" "$API/auth/login")
TOK=$(printf '%s' "$LOGIN" | python3 -c "import sys,json;d=json.load(sys.stdin);d=d.get('data',d);print(d.get('access_token',''))" 2>/dev/null)
[ -n "$TOK" ] || { log "no se pudo iniciar sesion en la plataforma"; exit 1; }
log "sesion iniciada (el usuario y la contrasena no se imprimen)"

PROF=$(curl -s -m 30 -H "Authorization: Bearer $TOK" "$API/vpn/config")
case "$PROF" in "{"*) PROF=$(printf '%s' "$PROF" | python3 -c "import sys,json;d=json.load(sys.stdin);d=d.get('data',d);print(d if isinstance(d,str) else d.get('config',''))");; esac
printf '%s' "$PROF" | grep -q '^remote ' || { log "el backend no devolvio un perfil .ovpn"; exit 1; }
PROF=$(printf '%s\n' "$PROF" | sed "s/^remote localhost 1194/remote $HAP 1194/")
# dentro de Docker el cliente llega a HAProxy por su nombre: se usa solo ese remote
PROF=$(printf '%s\n' "$PROF" | grep -v '^remote ' ; echo "remote $HAP 1194")
printf '%s\n' "$PROF" | grep -q '^connect-retry' || PROF=$(printf '%s\nconnect-retry 1 5\n' "$PROF")
docker run -d --name "$CL" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun --entrypoint sh "$IMAGE" -c 'sleep 900' >/dev/null
printf '%s\n' "$PROF" | docker exec -i "$CL" sh -c 'cat > /tmp/c.ovpn'
docker exec -d "$CL" sh -c 'openvpn --config /tmp/c.ovpn --log /tmp/ovpn.log'
IP=""; for i in $(seq 1 60); do IP=$(docker exec "$CL" sh -c "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1" | tr -d '\r'); [ -n "$IP" ] && break; sleep 2; done
check "L-pre" "el cliente establece el tunel con el perfil emitido por el backend (IP $IP)" "$([ -n "$IP" ] && echo 0 || echo 1)"
[ -n "$IP" ] || exit 1
for i in $(seq 1 30); do ST=$(curl -s -m 10 -H "Authorization: Bearer $TOK" "$API/vpn/status"); case "$ST" in *'"connected":true'*) break;; esac; sleep 1; done

R=$(curl -s -m 120 -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TEMPLATE_ID\"}" -w '\n%{http_code}' "$API/labs/start")
C=$(printf '%s' "$R" | tail -n 1); [ "$C" = "200" ] || [ "$C" = "201" ] || { log "no se pudo iniciar el laboratorio (HTTP $C)"; exit 1; }
for i in $(seq 1 60); do
  ACT=$(curl -s -m 20 -H "Authorization: Bearer $TOK" "$API/labs/active")
  LAB_ID=$(printf '%s' "$ACT" | jget id); LAB_IP=$(printf '%s' "$ACT" | grep -o '172\.20\.[0-9]*\.[0-9]*' | head -n 1)
  [ -n "$LAB_ID" ] && [ -n "$LAB_IP" ] && break; sleep 1
done
log "laboratorio iniciado: ip=$LAB_IP"
OKR=""; for i in $(seq 1 120); do docker exec "$CL" wget -q -T 2 -O /dev/null "http://$LAB_IP:80/" >/dev/null 2>&1 && { OKR=1; break; }; sleep 1; done
[ -n "$OKR" ] || { log "el cliente no llego al laboratorio por el tunel"; exit 1; }
log "el cliente llega al laboratorio por el tunel; empieza la captura"

SNIFF='
import socket, threading, time, json, sys
MARK = sys.argv[1].encode(); MARK2 = sys.argv[2].encode(); DUR = 25
res = {}
def cap(iface):
    s = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.ntohs(3)); s.bind((iface, 0)); s.settimeout(0.5)
    n = b = m = g = h = m2 = html = 0; t0 = time.time()
    while time.time() - t0 < DUR:
        try: d = s.recv(65535)
        except socket.timeout: continue
        n += 1; b += len(d)
        m += MARK in d; m2 += MARK2 in d; g += b"GET " in d; h += b"HTTP/1.1" in d
        html += (b"<!DOCTYPE" in d) or (b"<html" in d) or (b"</html>" in d)
    res[iface] = dict(paquetes=n, bytes=b, marcador=m, control_exterior=m2, GET=g, HTTP11=h, HTML=html)
ts = [threading.Thread(target=cap, args=(i,)) for i in ("tun0", "eth0")]
[t.start() for t in ts]; [t.join() for t in ts]
print(json.dumps(res))
'
docker run -d --name "$SN" --network "container:$CL" --cap-add NET_RAW --memory 128m --entrypoint python3 "$SNIFF_IMAGE" -c "$SNIFF" "$MARK" "$MARK2" >/dev/null
sleep 3
docker exec "$CL" sh -c "printf '$MARK2' | nc -w1 $HAP 1194" >/dev/null 2>&1
for i in $(seq 1 12); do
  docker exec "$CL" wget -q -T 3 -O /dev/null --header "X-Marca: $MARK" "http://$LAB_IP:80/?marcador=$MARK" >/dev/null 2>&1
  sleep 1
done
for k in $(seq 1 40); do [ "$(docker inspect -f '{{.State.Running}}' "$SN" 2>/dev/null | tr -d '\r')" = "false" ] && break; sleep 1; done
RES=$(docker logs "$SN" 2>&1 | tail -n 1)
log "Resultado del sniffer: $RES"
val() { echo "$RES" | python3 -c "import sys,json; r=json.load(sys.stdin); print(r['$1']['$2'])" 2>/dev/null; }
T_M=$(val tun0 marcador); T_G=$(val tun0 GET); T_H=$(val tun0 HTML); T_N=$(val tun0 paquetes)
E_M=$(val eth0 marcador); E_C=$(val eth0 control_exterior); E_G=$(val eth0 GET); E_V=$(val eth0 HTTP11); E_H=$(val eth0 HTML); E_N=$(val eth0 paquetes)
check "L0" "control: dentro del tunel SI se ven la peticion y la respuesta del laboratorio (tun0: $T_N paquetes; marcador $T_M, GET $T_G, HTML $T_H)" "$([ "${T_M:-0}" -ge 1 ] && [ "${T_G:-0}" -ge 1 ] && [ "${T_H:-0}" -ge 1 ] && echo 0 || echo 1)"
check "L0b" "control: un texto enviado en claro fuera del tunel SI aparece en eth0 ($E_C veces)" "$([ "${E_C:-0}" -ge 1 ] && echo 0 || echo 1)"
check "L1" "el marcador NO aparece en la captura de eth0 (fuera del tunel)" "$([ "${E_M:-1}" = 0 ] && [ "${E_N:-0}" -ge 1 ] && echo 0 || echo 1)" "eth0: $E_N paquetes, $E_M con marcador"
check "L2" "ni \"GET \", ni \"HTTP/1.1\", ni HTML del laboratorio en eth0" "$([ "${E_G:-1}" = 0 ] && [ "${E_V:-1}" = 0 ] && [ "${E_H:-1}" = 0 ] && echo 0 || echo 1)" "con GET: $E_G; con HTTP/1.1: $E_V; con HTML: $E_H"
check "L3" "eth0 capturo trafico (no es una captura vacia)" "$([ "${E_N:-0}" -ge 1 ] && echo 0 || echo 1)" "$E_N paquetes"
HAP_IP=$(docker inspect -f '{{(index .NetworkSettings.Networks "'"$NET"'").IPAddress}}' "$HAP" | tr -d '\r')
CONNS=$(docker exec "$CL" sh -c "awk 'NR>1 && \$4==\"01\" {print \$3}' /proc/net/tcp" | tr -d '\r' | tr '\n' ' ')
log "Conexiones TCP del cliente (remoto hex ip:puerto): $CONNS  (HAProxy $HAP_IP:1194 = $(printf '%02X%02X%02X%02X' $(echo "$HAP_IP" | awk -F. '{print $4,$3,$2,$1}')):04AA)"
echo "$CONNS" | grep -qi "04AA" && R=0 || R=1
check "L4" "el cliente solo mantiene su conexion TCP al puerto 1194 de HAProxy" "$R"

log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
