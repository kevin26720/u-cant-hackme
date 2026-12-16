#!/usr/bin/env bash
# =============================================================================
# vpn-internet-test.sh - RNF-13 criterio 1: con el tunel activo, DNS y navegacion
# a Internet funcionan igual que sin tunel. Cluster ya levantado; el contenedor
# cliente necesita salida real a Internet (se comprueba al principio).
#
# Un mismo cliente se mide ANTES y DESPUES de abrir el tunel:
#   I1 /etc/resolv.conf identico (el tunel no cambia el DNS)
#   I2 la ruta predeterminada no cambia y una IP publica sale por eth0, no por tun0
#   I3 el DNS resuelve el mismo nombre publico con el tunel activo
#   I4 una peticion HTTP real a un sitio publico devuelve el mismo codigo y los bytes
#      viajan por eth0: el contador de tun0 no crece (< 2 KB) y el de eth0 si
#   I5 control: una direccion de laboratorio (172.20.x) y el servidor del tunel
#      SI salen por tun0 (el tunel esta realmente activo y repartiendo rutas)
# Mutacion: CLIENT_EXTRA="redirect-gateway def1" (tunel completo) debe hacer fallar I2 e I4.
#
# Limites: contenedor, no un PC de usuario con navegador; el DNS es el resolvedor de
# Docker; un sitio publico (SITE, example.com); n=1.
# No toca la PKI original (volumen temporal que borra al terminar).
#
# Uso: scripts/vpn-tests/vpn-internet-test.sh
# Variables: SITE (example.com), CLIENT_EXTRA, HAP, RAM_MIN_MB (1536), OUT
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

SITE="${SITE:-example.com}"
CLIENT_EXTRA="${CLIENT_EXTRA:-}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
HAP="${HAP:-cibersistema-haproxy-lb}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-salida-internet.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1net_pki"
CL="a1net-cliente"
CN="a1net-cli"
NET="ctf_app_network"

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)

cleanup() {
  docker rm -f "$CL" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedor a1net-* y volumen de prueba eliminados)"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999
}
cx() { docker exec "$CL" sh -c "$1" 2>/dev/null | tr -d '\r'; }

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}

log "=== vpn-internet-test.sh (RNF-13.1)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')   SITE=$SITE   CLIENT_EXTRA='${CLIENT_EXTRA}'"
f=$(free_mb); log "RAM libre ${f} MB"; [ "$f" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente; abortando"; exit 2; }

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
${CLIENT_EXTRA}
EOF"

docker run -d --name "$CL" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c 'sleep 600' | raw

# ---- ANTES del tunel ----
RES0=$(cx "wget -T 8 -q -O /dev/null -S http://$SITE 2>&1 | grep -m1 'HTTP/' | awk '{print \$2}'")
[ "$RES0" = "200" ] || { log "el cliente no tiene salida a Internet (HTTP $RES0); no se puede evaluar RNF-13.1 aqui"; exit 2; }
DNS_CONF0=$(cx "sha256sum /etc/resolv.conf | cut -d' ' -f1")
DEF0=$(cx "ip route | grep '^default'")
IPS0=$(cx "nslookup $SITE 2>/dev/null | awk '/^Address: /{print \$2}' | grep -v ':' | sort -u | head -n 1")
PUB="$IPS0"
log "Antes del tunel: HTTP $RES0; ruta predeterminada: $DEF0; IP publica de $SITE: $PUB"

# ---- abrir el tunel ----
docker exec -d "$CL" sh -c 'openvpn --config /pki/c.ovpn --log /tmp/ovpn.log'
IP=""
for k in $(seq 1 100); do IP=$(cx "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1"); [ -n "$IP" ] && break; sleep 1; done
check "I0" "el tunel queda establecido (IP $IP)" "$([ -n "$IP" ] && echo 0 || echo 1)"
[ -n "$IP" ] || { cx "tail -n 15 /tmp/ovpn.log" | raw; exit 1; }
sleep 3
log "Rutas con el tunel: $(cx 'ip route' | tr '\n' ';')"

# ---- DESPUES ----
DNS_CONF1=$(cx "sha256sum /etc/resolv.conf | cut -d' ' -f1")
check "I1" "/etc/resolv.conf identico antes y despues del tunel" "$([ "$DNS_CONF0" = "$DNS_CONF1" ] && echo 0 || echo 1)"

DEF1=$(cx "ip route | grep '^default'")
DEV_PUB=$(cx "ip route get $PUB | head -n 1 | sed -n 's/.* dev \\([^ ]*\\).*/\\1/p'")
check "I2" "ruta predeterminada sin cambios y $PUB sale por eth0 (no por tun0)" "$([ "$DEF0" = "$DEF1" ] && [ "$DEV_PUB" = "eth0" ] && echo 0 || echo 1)" "antes: $DEF0 | despues: $DEF1 | salida hacia $PUB: ${DEV_PUB:-?}"

IPS1=$(cx "nslookup $SITE 2>/dev/null | awk '/^Address: /{print \$2}' | grep -v ':' | sort -u | head -n 1")
check "I3" "el DNS resuelve $SITE con el tunel activo ($IPS1)" "$([ -n "$IPS1" ] && echo 0 || echo 1)"

TUN_RX0=$(cx "cat /sys/class/net/tun0/statistics/rx_bytes"); TUN_TX0=$(cx "cat /sys/class/net/tun0/statistics/tx_bytes")
ETH_RX0=$(cx "cat /sys/class/net/eth0/statistics/rx_bytes"); ETH_TX0=$(cx "cat /sys/class/net/eth0/statistics/tx_bytes")
OK=0; for i in 1 2 3 4 5; do r=$(cx "wget -T 8 -q -O /dev/null -S http://$SITE 2>&1 | grep -m1 'HTTP/' | awk '{print \$2}'"); [ "$r" = "200" ] && OK=$((OK+1)); done
TUN_RX1=$(cx "cat /sys/class/net/tun0/statistics/rx_bytes"); TUN_TX1=$(cx "cat /sys/class/net/tun0/statistics/tx_bytes")
ETH_RX1=$(cx "cat /sys/class/net/eth0/statistics/rx_bytes"); ETH_TX1=$(cx "cat /sys/class/net/eth0/statistics/tx_bytes")
TUN_D=$(( (TUN_RX1-TUN_RX0) + (TUN_TX1-TUN_TX0) )); ETH_D=$(( (ETH_RX1-ETH_RX0) + (ETH_TX1-ETH_TX0) ))
check "I4" "5 peticiones HTTP a $SITE con el tunel: $OK de 5 con codigo 200 (antes: $RES0); bytes por tun0 $TUN_D (< 2000) y por eth0 $ETH_D (>= 2000)" "$([ "$OK" = 5 ] && [ "$TUN_D" -lt 2000 ] && [ "$ETH_D" -ge 2000 ] && echo 0 || echo 1)"

DEV_LAB=$(cx "ip route get 172.20.0.5 | head -n 1 | sed -n 's/.* dev \\([^ ]*\\).*/\\1/p'")
DEV_GW=$(cx "ip route get ${IP%.*}.1 | head -n 1 | sed -n 's/.* dev \\([^ ]*\\).*/\\1/p'")
check "I5" "control: 172.20.0.5 (laboratorios) y ${IP%.*}.1 (servidor del tunel) salen por tun0" "$([ "$DEV_LAB" = "tun0" ] && [ "$DEV_GW" = "tun0" ] && echo 0 || echo 1)" "laboratorios: ${DEV_LAB:-?}; servidor del tunel: ${DEV_GW:-?}"

log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
