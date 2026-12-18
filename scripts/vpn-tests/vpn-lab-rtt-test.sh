#!/usr/bin/env bash
# =============================================================================
# vpn-lab-rtt-test.sh - RNF-06 criterio 2: con N tuneles concurrentes (100) con
# trafico interactivo, el percentil 95 del RTT HACIA UN LABORATORIO no supera en
# mas de THRESHOLD_MS (50) al medido sin carga. Cluster (3 nodos + HAProxy) ya
# levantado.
#
# Laboratorio de prueba (sin la plataforma): red interna 172.20.250.0/24 con un
# contenedor que responde ping; los 3 nodos se conectan a esa red (como hace el
# backend con las redes de labs). El permiso de paso se pone en la cadena FORWARD
# (no en LAB_ACL: el backend la reescribe cada pocos segundos y borraria la regla).
#
# Fases:
#   L0  control: SIN permiso el cliente no llega al laboratorio; CON permiso, si
#   A   SIN CARGA: 1 cliente solo; SETS series de SAMPLES pings (0,2 s) al laboratorio
#   B   CON CARGA: N tuneles; los N-1 restantes envian un ping cada LOAD_INT s al
#       laboratorio (trafico interactivo; B1 comprueba que circula con los contadores de
#       tun0 de los nodos); el cliente medidor repite las SETS series
# Veredicto: max(p95 de las series con carga) - mediana(p95 de las series sin carga) <= THRESHOLD_MS
#
# Limites: contenedor por cliente en Docker local, laboratorio de ping (no un
# laboratorio real con servicios), trafico interactivo = ping; n = SETS series.
# No toca la PKI original (volumen temporal). Al terminar desconecta los nodos de la
# red de prueba y quita las reglas que puso.
#
# Uso: scripts/vpn-tests/vpn-lab-rtt-test.sh
# Variables: N (100), SETS (3), SAMPLES (300), LOAD_INT (0.5), THRESHOLD_MS (50),
#            RAM_MIN_MB (1500), CLIENT_MEM (48m), OUT
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL, 2/3 si no se pudo medir.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

N="${N:-100}"; SETS="${SETS:-3}"; SAMPLES="${SAMPLES:-300}"; LOAD_INT="${LOAD_INT:-0.5}"
THRESHOLD_MS="${THRESHOLD_MS:-50}"; RAM_MIN_MB="${RAM_MIN_MB:-1500}"; CLIENT_MEM="${CLIENT_MEM:-48m}"
CONNECT_TIMEOUT=240; BATCH=10
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-rtt-laboratorio.txt}"
IMAGE="openvpn-hardened:latest"; SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1rtt_pki"; PFX="a1rtt-c"; NET="ctf_app_network"; HAP="cibersistema-haproxy-lb"
LABNET="a1rtt_lab"; LABSUB="172.20.250.0/24"; LABIP="172.20.250.10"; LABC="a1rtt-lab"
NODES=(1 2 3)
WORK="$(mktemp -d)"; T_START=$(date +%s)
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  local ids n; ids=$(docker ps -aq --filter "name=^${PFX}" 2>/dev/null)
  [ -n "$ids" ] && docker rm -f $ids >/dev/null 2>&1
  for n in "${NODES[@]}"; do
    while docker exec "cibersistema-openvpn-node$n" iptables -D FORWARD -i tun+ -d "$LABIP/32" -j ACCEPT 2>/dev/null; do :; done
    docker network disconnect -f "$LABNET" "cibersistema-openvpn-node$n" >/dev/null 2>&1
  done
  docker rm -f "$LABC" >/dev/null 2>&1
  docker network rm "$LABNET" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  rm -rf "$WORK"
  log "[$(now)] limpieza terminada (clientes, laboratorio, red $LABNET, reglas FORWARD y volumen eliminados)"
  for n in "${NODES[@]}"; do log "node$n: $(docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$n" 2>/dev/null | tr -d '\r')  redes: $(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "cibersistema-openvpn-node$n" | tr -d '\r')"; done
}
trap cleanup EXIT
trap 'exit 130' INT TERM

free_mb() {
  local kb; kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); else echo 0; fi
}
summ() {  # lee RTTs (ms) por stdin
  sort -n | awk '{v[NR]=$1; s+=$1} END{ if(!NR){print "n=0 p95=NA"; exit}
    p50=v[int((NR-1)*0.50)+1]; p95=v[int((NR-1)*0.95+0.999999)]; if(!p95)p95=v[NR];
    printf "n=%d min=%.2f media=%.2f p50=%.2f p95=%.2f max=%.2f", NR, v[1], s/NR, p50, p95, v[NR] }'
}
p95_of() { sed -n 's/.*p95=\([0-9.]*\).*/\1/p'; }
PASS_N=0; FAIL_N=0
check() {
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"; else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}
ram_guard() { local f; f=$(free_mb); [ "$f" -lt "$RAM_MIN_MB" ] && { log "RAM libre ${f} MB < ${RAM_MIN_MB}: ABORTO"; exit 3; }; }

log "=== vpn-lab-rtt-test.sh (RNF-06.2)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r') | N=$N SETS=$SETS SAMPLES=$SAMPLES LOAD_INT=${LOAD_INT}s umbral=${THRESHOLD_MS} ms"
ram_guard; log "RAM libre $(free_mb) MB"
for n in "${NODES[@]}"; do [ "$(docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$n" | tr -d '\r')" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 2; }; done

# ---- laboratorio de prueba ----
docker network create --internal --subnet "$LABSUB" "$LABNET" >/dev/null || { log "no se pudo crear la red $LABNET"; exit 2; }
docker run -d --name "$LABC" --network "$LABNET" --ip "$LABIP" --memory 32m --entrypoint sh "$IMAGE" -c 'sleep 7200' >/dev/null || { log "no se pudo crear el laboratorio"; exit 2; }
for n in "${NODES[@]}"; do docker network connect "$LABNET" "cibersistema-openvpn-node$n" || { log "no se pudo conectar node$n"; exit 2; }; done
log "Laboratorio de prueba: $LABC en $LABNET ($LABIP); nodos conectados: $(for n in "${NODES[@]}"; do docker exec cibersistema-openvpn-node$n sh -c "ip -4 -o addr show | grep -c 172.20.250" | tr -d '\r'; done | tr '\n' ' ')"

# ---- PKI temporal con N certificados y perfiles ----
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 2; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $N); do /usr/share/easy-rsa/easyrsa build-client-full ${PFX}\$i nopass >/dev/null 2>&1 || echo FALLO \$i; done" | raw
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $N); do cat > /pki/c\$i.ovpn <<EOF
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
cert /pki/issued/${PFX}\$i.crt
key /pki/private/${PFX}\$i.key
tls-crypt /pki/tls-crypt.key
EOF
done"
log "PKI temporal: $N certificados y perfiles"

start_client() {
  docker run -d --name "${PFX}$1" --network "$NET" --memory "$CLIENT_MEM" --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  openvpn --config /pki/c'"$1"'.ovpn --log /tmp/ovpn.log &
  while :; do
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    [ -n "$ip" ] && { echo "$ip" > /tmp/up; break; }
    sleep 0.2
  done
  while :; do sleep 7200; done' >/dev/null
}
wait_up() {  # wait_up <k>: espera tun0 con IP; 0/1
  local k i
  for i in $(seq 1 $((CONNECT_TIMEOUT/2))); do docker exec "${PFX}$1" test -s /tmp/up 2>/dev/null && return 0; sleep 2; done; return 1
}
M="${PFX}1"
measure_set() {  # una serie de SAMPLES pings desde el medidor al laboratorio; imprime el resumen y deja los RTT en $WORK/set.txt
  docker exec "$M" ping -c "$SAMPLES" -i 0.2 -W 2 "$LABIP" 2>&1 | tee "$WORK/ping.txt" | sed -n 's/.*time=\([0-9.]*\) ms.*/\1/p' > "$WORK/set.txt"
  local loss; loss=$(sed -n 's/.* \([0-9.]*\)% packet loss.*/\1/p' "$WORK/ping.txt")
  echo "$(summ < "$WORK/set.txt") perdida=${loss:-?}%"
}

# ---- L0 y fase A: un cliente solo ----
log ""; log "######## L0/A - un cliente, sin carga  $(now) ########"
start_client 1; wait_up 1 || { log "el cliente 1 no establece el tunel"; exit 2; }
log "cliente 1 conectado: $(docker exec "$M" cat /tmp/up | tr -d '\r')"
docker exec "$M" ping -c 3 -W 2 "$LABIP" >/dev/null 2>&1 && R=1 || R=0
check "L0a" "sin permiso, el cliente NO llega al laboratorio (ACL por defecto: denegar)" "$([ "$R" = 0 ] && echo 0 || echo 1)"
for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" iptables -I FORWARD 1 -i tun+ -d "$LABIP/32" -j ACCEPT || { log "no se pudo poner la regla en node$n"; exit 2; }; done
sleep 12   # un ciclo de sincronizacion del backend: la regla en FORWARD debe sobrevivir
docker exec "$M" ping -c 3 -W 2 "$LABIP" >/dev/null 2>&1 && R=0 || R=1
check "L0b" "con la regla en FORWARD el cliente llega al laboratorio (y sigue llegando tras la sincronizacion de LAB_ACL)" "$R"
[ "$R" = 0 ] || exit 2

BASE=()
for s in $(seq 1 "$SETS"); do X=$(measure_set); log "A serie $s (sin carga): $X"; BASE+=("$(echo "$X" | p95_of)"); done

# ---- fase B: N tuneles con trafico interactivo ----
log ""; log "######## B - $N tuneles con trafico interactivo  $(now) ########"
i=2; T_L0=$(date +%s)
while [ "$i" -le "$N" ]; do
  j=$i
  while [ "$j" -lt $((i+BATCH)) ] && [ "$j" -le "$N" ]; do start_client "$j" & j=$((j+1)); done
  wait; i=$j; ram_guard
done
log "lanzados $N clientes en $(( $(date +%s) - T_L0 )) s ; RAM libre $(free_mb) MB"
UP=0; for k in $(seq 1 12); do
  UP=$(docker ps -q --filter "name=^${PFX}" | wc -l)   # contenedores vivos
  n_ok=0; for n in "${NODES[@]}"; do c=$(docker exec "cibersistema-openvpn-node$n" sh -c "grep -c '^CLIENT_LIST.$PFX' /run/openvpn-status.log" 2>/dev/null | tr -d '\r'); n_ok=$((n_ok+${c:-0})); done
  [ "$n_ok" -ge "$N" ] && break; sleep 10
done
log "tuneles listados por los nodos: $n_ok / $N (contenedores vivos: $UP)"
check "B0" "los $N tuneles estan establecidos antes de medir" "$([ "$n_ok" -ge "$N" ] && echo 0 || echo 1)"
[ "$n_ok" -ge $((N*9/10)) ] || { log "menos del 90 % de los tuneles: no se mide"; exit 2; }
# trafico interactivo desde los N-1 restantes
for k in $(seq 2 "$N"); do
  docker exec -d "${PFX}$k" sh -c "ping -i $LOAD_INT -W 2 $LABIP >/dev/null 2>&1" &
  [ $((k % 10)) -eq 0 ] && wait
done; wait
sleep 5
log "nodos: $(for n in "${NODES[@]}"; do docker exec cibersistema-openvpn-node$n sh -c "grep -c '^CLIENT_LIST' /run/openvpn-status.log" | tr -d '\r'; done | tr '\n' ' ') clientes por nodo; RAM libre $(free_mb) MB"
# comprobar que la carga circula: paquetes que entran por tun0 en los nodos durante 10 s (esperado ~ (N-1)*10/LOAD_INT; se exige >= 50 %)
tun_rx() { local t=0 n c; for n in "${NODES[@]}"; do c=$(docker exec "cibersistema-openvpn-node$n" cat /sys/class/net/tun0/statistics/rx_packets 2>/dev/null | tr -d '\r'); t=$((t+${c:-0})); done; echo "$t"; }
RX0=$(tun_rx); sleep 10; RX1=$(tun_rx)
EXP=$(awk -v n="$N" -v i="$LOAD_INT" 'BEGIN{printf "%d", (n-1)*10/i}')
check "B1" "la carga interactiva circula: $((RX1-RX0)) paquetes entrantes por tun0 de los nodos en 10 s (esperado ~$EXP, minimo $((EXP/2)))" "$([ $((RX1-RX0)) -ge $((EXP/2)) ] && echo 0 || echo 1)"
LOADED=()
for s in $(seq 1 "$SETS"); do X=$(measure_set); log "B serie $s (con carga): $X"; LOADED+=("$(echo "$X" | p95_of)"); done

BASE_MED=$(printf '%s\n' "${BASE[@]}" | sort -n | awk '{v[NR]=$1} END{print v[int((NR+1)/2)]}')
LOAD_MAX=$(printf '%s\n' "${LOADED[@]}" | sort -n | tail -n 1)
DIFF=$(awk -v a="$LOAD_MAX" -v b="$BASE_MED" 'BEGIN{printf "%.2f", a-b}')
log "p95 sin carga por serie (ms): ${BASE[*]}  -> mediana $BASE_MED"
log "p95 con carga por serie (ms): ${LOADED[*]}  -> maximo $LOAD_MAX"
OKD=1; awk -v d="$DIFF" -v t="$THRESHOLD_MS" 'BEGIN{exit !(d<=t)}' && OKD=0
check "R1" "p95 con $N tuneles (max ${LOAD_MAX} ms) - p95 sin carga (mediana ${BASE_MED} ms) = ${DIFF} ms <= ${THRESHOLD_MS} ms" "$OKD"
for n in "${NODES[@]}"; do [ "$(docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r')" = "0" ] || log "AVISO: node$n se ha reiniciado"; done
log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
