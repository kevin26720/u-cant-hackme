#!/usr/bin/env bash
# =============================================================================
# vpn-origin-limit-test.sh - RNF-06 criterio 4: limite de conexiones simultaneas
# por origen en HAProxy. Cluster (3 nodos + HAProxy) ya levantado.
#
# Casos:
#   L1 : el origen A abre LIMIT+EXTRA conexiones TCP a HAProxy y las mantiene.
#        Esperado: se aceptan como mucho LIMIT y las excedentes se rechazan.
#   L2 : mientras A esta al limite, otro origen B (otra IP) conecta y su tunel
#        OpenVPN real, establecido antes, sigue pasando ping (sin afectar a los demas).
#   L3 : al cerrar las conexiones de A, A vuelve a poder conectar.
#
# Las conexiones de A son TCP crudas (el limite actua en la capa TCP, antes del
# handshake TLS). No toca la PKI original (usa un volumen temporal que borra).
#
# Uso: scripts/vpn-tests/vpn-origin-limit-test.sh
# Variables: LIMIT (20, debe coincidir con MAX_CONN_PER_IP de HAProxy), EXTRA (10),
#            HAP (cibersistema-haproxy-lb), RAM_MIN_MB (1536), OUT
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

LIMIT="${LIMIT:-20}"
EXTRA="${EXTRA:-10}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
HAP="${HAP:-cibersistema-haproxy-lb}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-limite-por-origen.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1lim_pki"
CA="a1lim-origen-a"
CB="a1lim-origen-b"
CN_B="a1lim-b"
NET="ctf_app_network"
TOTAL=$((LIMIT+EXTRA))

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)

cleanup() {
  docker rm -f "$CA" "$CB" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedores a1lim-* y volumen de prueba eliminados)"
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

# Abre $2 conexiones TCP a HAProxy desde el contenedor $1 y las mantiene ~$3 s; devuelve cuantas siguen establecidas tras 6 s.
hold_conns() {
  docker exec -d "$1" sh -c "for i in \$(seq 1 $2); do (sleep $3 | nc -w $3 $HAP 1194 >/dev/null 2>&1 &) ; done"
  sleep 6
  # conexiones ESTABLISHED (estado 01 en /proc/net/tcp): una rechazada por HAProxy queda en CLOSE_WAIT
  docker exec "$1" sh -c "awk 'NR>1 && \$4==\"01\"' /proc/net/tcp | wc -l" | tr -d '\r'
}

log "=== vpn-origin-limit-test.sh (RNF-06.4)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
log "LIMIT=$LIMIT EXTRA=$EXTRA (A abre $TOTAL conexiones) HAProxy=$HAP"
f=$(free_mb); log "RAM libre ${f} MB"; [ "$f" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente; abortando"; exit 2; }
[ "$(docker inspect -f '{{.State.Running}}' "$HAP" 2>/dev/null | tr -d '\r')" = "true" ] || { log "$HAP no esta Running"; exit 1; }
log "Limite configurado en HAProxy: $(docker exec "$HAP" sh -c 'grep -E "sc0_conn_cur|src_conn_cur" /tmp/haproxy.cfg' 2>/dev/null | tr -d '\r' | head -n1 | sed 's/^ *//')"

docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN_B" nopass 2>&1 | tail -n 2 | raw
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/b.ovpn <<EOF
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
cert /pki/issued/$CN_B.crt
key /pki/private/$CN_B.key
tls-crypt /pki/tls-crypt.key
EOF"

# Origen B: tunel real con monitor de ping (otra IP que A).
docker run -d --name "$CB" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  openvpn --config /pki/b.ovpn --log /tmp/ovpn.log &
  while :; do
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then
      if ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1; then echo "$(cut -d" " -f1 /proc/uptime) OK"; else echo "$(cut -d" " -f1 /proc/uptime) FAIL"; fi
    else echo "$(cut -d" " -f1 /proc/uptime) NOTUN"; fi
    sleep 0.5
  done >> /tmp/mon.log' | raw
# Origen A: solo clientes TCP.
docker run -d --name "$CA" --network "$NET" --memory 128m --entrypoint sh "$IMAGE" -c 'sleep 600' | raw

for k in $(seq 1 60); do docker exec "$CB" tail -n1 /tmp/mon.log 2>/dev/null | grep -q " OK" && break; sleep 2; done
docker exec "$CB" tail -n1 /tmp/mon.log 2>/dev/null | grep -q " OK" && B_UP=0 || B_UP=1
check "L0" "el origen B establece un tunel real antes de la prueba" "$B_UP"
IP_A=$(docker inspect -f '{{(index .NetworkSettings.Networks "'"$NET"'").IPAddress}}' "$CA" | tr -d '\r')
IP_B=$(docker inspect -f '{{(index .NetworkSettings.Networks "'"$NET"'").IPAddress}}' "$CB" | tr -d '\r')
log "Origen A=$IP_A  Origen B=$IP_B"

# L1: A abre TOTAL conexiones
MARK=$(docker exec "$CB" sh -c 'wc -l < /tmp/mon.log' | tr -d '\r')
ALIVE=$(hold_conns "$CA" "$TOTAL" 60)
log "L1: A abrio $TOTAL conexiones; siguen abiertas tras 6 s: $ALIVE (limite $LIMIT)"
if [ "$ALIVE" -le "$LIMIT" ] && [ "$ALIVE" -ge $((LIMIT-2)) ]; then check "L1" "A queda limitado a $LIMIT conexiones simultaneas ($((TOTAL-ALIVE)) rechazadas)" 0
else check "L1" "A queda limitado a $LIMIT conexiones simultaneas" 1 "se aceptaron $ALIVE de $TOTAL"; fi

# L2: B sigue bien mientras A esta al limite
sleep 4
FAILS=$(docker exec "$CB" sh -c "tail -n +$((MARK+1)) /tmp/mon.log | grep -c -v ' OK'" | tr -d '\r')
SAMPLES=$(docker exec "$CB" sh -c "tail -n +$((MARK+1)) /tmp/mon.log | wc -l" | tr -d '\r')
check "L2a" "el tunel de B no pierde pings durante la saturacion de A ($SAMPLES muestras)" "$([ "$FAILS" = 0 ] && echo 0 || echo 1)" "muestras no OK: $FAILS"
docker run --rm --network "$NET" --entrypoint sh "$IMAGE" -c "nc -z -w 3 $HAP 1194" >/dev/null 2>&1 && R=0 || R=1
check "L2b" "una tercera IP conecta a HAProxy mientras A esta al limite" "$R"

# L3: A libera y vuelve a poder conectar
docker exec "$CA" sh -c 'pkill nc; pkill sleep' >/dev/null 2>&1
sleep 3
docker exec "$CA" sh -c "nc -z -w 3 $HAP 1194" >/dev/null 2>&1 && R=0 || R=1
check "L3" "al cerrar sus conexiones, A vuelve a conectar" "$R"

log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
