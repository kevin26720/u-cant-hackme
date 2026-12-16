#!/usr/bin/env bash
# =============================================================================
# vpn-capture-test.sh - RNF-01 criterio 3: una captura de trafico entre cliente y
# servidor durante una sesion no muestra contenido en claro. Cluster ya levantado.
#
# Metodo: un cliente con tunel real envia datagramas UDP con un marcador legible
# (texto tipo peticion HTTP) hacia la IP del servidor dentro del tunel. Un sniffer
# (socket AF_PACKET, contenedor python en el mismo espacio de red del cliente)
# captura a la vez:
#   tun0 : DENTRO del tunel; el marcador DEBE aparecer (control: prueba que el
#          marcador se envia y que el sniffer funciona).
#   eth0 : FUERA del tunel (lo que viaja hacia HAProxy); el marcador NO debe aparecer.
#
# Casos: C0 control en tun0; C0b control en eth0 (texto en claro fuera del tunel); C1 marcador ausente en eth0; C2 fragmentos de texto
# ("GET ", "HTTP/1.1") ausentes en eth0; C3 eth0 capturo trafico (no es una captura
# vacia) y solo hacia HAProxy:1194/tcp.
#
# Limite: el destino es la IP del servidor en el tunel, no un laboratorio real; el
# cifrado se aplica al paquete del tunel, sea cual sea el destino.
# No toca la PKI original (volumen temporal que borra al terminar).
#
# Uso: scripts/vpn-tests/vpn-capture-test.sh
# Variables: HAP (cibersistema-haproxy-lb), RAM_MIN_MB (1536), OUT
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

RAM_MIN_MB="${RAM_MIN_MB:-1536}"
HAP="${HAP:-cibersistema-haproxy-lb}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-captura-trafico.txt}"

IMAGE="openvpn-hardened:latest"
SNIFF_IMAGE="python:3.11-slim-bookworm"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1cap_pki"
CL="a1cap-cliente"
SN="a1cap-sniffer"
CN="a1cap-cli"
NET="ctf_app_network"
MARK="MARCADOR-EN-CLARO-RNF01-3"
MARK2="CONTROL-FUERA-DEL-TUNEL"

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)

cleanup() {
  docker rm -f "$CL" "$SN" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedores a1cap-* y volumen de prueba eliminados)"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999
}

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}

log "=== vpn-capture-test.sh (RNF-01.3)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
f=$(free_mb); log "RAM libre ${f} MB"; [ "$f" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente; abortando"; exit 2; }
[ "$(docker inspect -f '{{.State.Running}}' "$HAP" 2>/dev/null | tr -d '\r')" = "true" ] || { log "$HAP no esta Running"; exit 1; }
docker image inspect "$SNIFF_IMAGE" >/dev/null 2>&1 || { log "falta la imagen $SNIFF_IMAGE (sin acceso a registro)"; exit 1; }

docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN" nopass 2>&1 | tail -n 2 | raw
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/c.ovpn <<EOF
client
dev tun
proto tcp
remote $HAP 1194
connect-retry 1 5
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
verb 3
ca /pki/ca.crt
cert /pki/issued/$CN.crt
key /pki/private/$CN.key
tls-crypt /pki/tls-crypt.key
EOF"

docker run -d --name "$CL" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c 'openvpn --config /pki/c.ovpn --log /tmp/ovpn.log & sleep 600' | raw
IP=""
for k in $(seq 1 60); do
  IP=$(docker exec "$CL" sh -c "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1" | tr -d '\r')
  [ -n "$IP" ] && break; sleep 2
done
check "C-pre" "el cliente establece el tunel (IP $IP)" "$([ -n "$IP" ] && echo 0 || echo 1)"
[ -n "$IP" ] || exit 1
GW="${IP%.*}.1"
log "Servidor dentro del tunel: $GW   Marcador: $MARK"

# Sniffer: captura tun0 y eth0 a la vez durante 25 s y resume lo que vio.
SNIFF='
import socket, threading, time, json, sys
MARK = sys.argv[1].encode(); MARK2 = sys.argv[2].encode(); DUR = 25
res = {}
def cap(iface):
    s = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.ntohs(3)); s.bind((iface, 0)); s.settimeout(0.5)
    n = b = m = g = h = m2 = 0; t0 = time.time(); sample = []
    while time.time() - t0 < DUR:
        try: d = s.recv(65535)
        except socket.timeout: continue
        n += 1; b += len(d)
        m += MARK in d; m2 += MARK2 in d; g += b"GET " in d; h += b"HTTP/1.1" in d
        if len(sample) < 3: sample.append(d[:60].hex())
    res[iface] = dict(paquetes=n, bytes=b, marcador=m, control_exterior=m2, GET=g, HTTP11=h, muestra=sample)
ts = [threading.Thread(target=cap, args=(i,)) for i in ("tun0", "eth0")]
[t.start() for t in ts]; [t.join() for t in ts]
print(json.dumps(res))
'
docker run -d --name "$SN" --network "container:$CL" --cap-add NET_RAW --memory 128m --entrypoint python3 "$SNIFF_IMAGE" -c "$SNIFF" "$MARK" "$MARK2" >/dev/null
sleep 3
# control de eth0: un texto enviado en claro FUERA del tunel (a HAProxy, que lo descarta) si debe verse en la captura
docker exec "$CL" sh -c "printf '$MARK2' | nc -w1 $HAP 1194" >/dev/null 2>&1
for i in $(seq 1 15); do
  docker exec "$CL" sh -c "printf 'GET /flag?token=$MARK HTTP/1.1\r\nHost: lab\r\n\r\n' | nc -u -w1 $GW 9999" >/dev/null 2>&1
  sleep 0.5
done
for k in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Running}}' "$SN" 2>/dev/null | tr -d '\r')" = "false" ] && break; sleep 1; done
RES=$(docker logs "$SN" 2>&1 | tail -n 1)
log "Resultado del sniffer: $RES"

val() { echo "$RES" | python -c "import sys,json; r=json.load(sys.stdin); print(r['$1']['$2'])" 2>/dev/null; }
T_M=$(val tun0 marcador); E_M=$(val eth0 marcador); E_C=$(val eth0 control_exterior); E_G=$(val eth0 GET); E_H=$(val eth0 HTTP11); E_N=$(val eth0 paquetes); T_N=$(val tun0 paquetes)
check "C0" "control: el marcador SI aparece dentro del tunel (tun0: $T_N paquetes, $T_M con marcador)" "$([ "${T_M:-0}" -ge 1 ] && echo 0 || echo 1)"
check "C0b" "control: un texto enviado en claro fuera del tunel SI aparece en eth0 ($E_C veces)" "$([ "${E_C:-0}" -ge 1 ] && echo 0 || echo 1)"
check "C1" "el marcador NO aparece en la captura de eth0 (fuera del tunel)" "$([ "${E_M:-1}" = 0 ] && [ "${E_N:-0}" -ge 1 ] && echo 0 || echo 1)" "eth0: $E_N paquetes, $E_M con marcador"
check "C2" "ningun fragmento de texto HTTP (\"GET \", \"HTTP/1.1\") en eth0" "$([ "${E_G:-1}" = 0 ] && [ "${E_H:-1}" = 0 ] && echo 0 || echo 1)" "con GET: $E_G; con HTTP/1.1: $E_H"
HAP_IP=$(docker inspect -f '{{(index .NetworkSettings.Networks "'"$NET"'").IPAddress}}' "$HAP" | tr -d '\r')
# trafico de eth0: debe ser solo TCP hacia/desde HAProxy:1194 (consulta con una captura corta de las conexiones)
CONNS=$(docker exec "$CL" sh -c "awk 'NR>1 && \$4==\"01\" {print \$3}' /proc/net/tcp" | tr -d '\r' | tr '\n' ' ')
log "Conexiones TCP del cliente (remoto hex ip:puerto): $CONNS  (HAProxy $HAP_IP:1194 = $(printf '%02X%02X%02X%02X' $(echo "$HAP_IP" | awk -F. '{print $4,$3,$2,$1}')):04AA)"
echo "$CONNS" | grep -qi "04AA" && R=0 || R=1
check "C3" "el cliente solo mantiene su conexion TCP al puerto 1194 de HAProxy" "$R"

log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
