#!/usr/bin/env bash
# =============================================================================
# vpn-haproxy-hang-test.sh - Un HAProxy VIVO PERO COLGADO (RNF-04 criterio 2, RNF-03.3).
# Hasta ahora solo se habia probado la MUERTE del proceso (el puerto rechaza al instante). Un proceso colgado es
# distinto: el nucleo sigue aceptando conexiones TCP en su puerto pero nadie las atiende. Se simula con
# "docker pause" (congela el proceso; los sockets siguen abiertos) sobre cibersistema-haproxy-lb.
#
#   H1  cliente NUEVO con el perfil de dos remote (lb, alt) y el primero colgado: debe acabar con tunel por el
#       segundo (se exige: tunel antes de RECOVER_TIMEOUT; linea "Connect from" nueva en haproxy-alt).
#   H2  cliente YA CONECTADO por el primer remote: se congela el HAProxy; el cliente deberia reconectar por el
#       segundo (misma exigencia). Se informa el tiempo medido (de la ultima muestra OK a la siguiente) y se
#       compara con el criterio de 60 s SIN darlo por bueno: si lo supera se dice (INFO), no se ajusta el umbral.
#   H3  el HAProxy descongelado vuelve a aceptar conexiones y el cliente de H1 sigue con tunel (nada roto).
#   H4  ningun nodo OpenVPN se reinicio durante la prueba (RestartCount igual).
# No modifica la PKI real (copia en un volumen temporal) ni los nodos. El trap descongela ambos HAProxy.
# Uso: scripts/vpn-tests/vpn-haproxy-hang-test.sh      Variables: RAM_MIN_MB (1536), OUT, REMOTE_MODE (host|names)
# Codigo de salida: 0 si todo PASS.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
CRITERIO_S=60
RECOVER_TIMEOUT=240
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-haproxy-colgado.txt}"
IMAGE="openvpn-hardened:latest"; SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"; TMP_VOL="a10hg_pki"
CLIENT="a10hg-client"; CLIENT2="a10hg-client2"; CN="a10hg-client"; CN2="a10hg-client2"
NET="ctf_app_network"; HAP_LB="cibersistema-haproxy-lb"; HAP_ALT="cibersistema-haproxy-alt"; NODES=(1 2 3)
CL="$CLIENT"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)
hap_running() { [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null | tr -d '\r')" = "true" ]; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  docker unpause "$HAP_LB" >/dev/null 2>&1; docker unpause "$HAP_ALT" >/dev/null 2>&1
  docker rm -f "$CLIENT" "$CLIENT2" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  local h k
  for h in "$HAP_LB" "$HAP_ALT"; do
    hap_running "$h" || { log "limpieza: $h no estaba Running; arrancando"; docker start "$h" >/dev/null 2>&1; }
  done
  for h in "$HAP_LB" "$HAP_ALT"; do
    for k in $(seq 1 30); do hap_running "$h" && break; sleep 2; done
    log "limpieza: $h Running=$(docker inspect -f '{{.State.Running}}' "$h" 2>/dev/null | tr -d '\r')"
  done
  log "[$(now)] limpieza terminada (contenedores a10hg-* y volumen de prueba eliminados; HAProxy verificados)"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# ---- RAM ---------------------------------------------------------------------
free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999
}
ram_check() {
  local tries=0 f
  while :; do
    f=$(free_mb)
    if [ "$f" -ge "$RAM_MIN_MB" ]; then log "[$(now)] RAM libre ${f} MB (>= ${RAM_MIN_MB}): OK ($1)"; return 0; fi
    log "[$(now)] RAM libre ${f} MB < ${RAM_MIN_MB}: PAUSA antes de '$1'"
    tries=$((tries+1)); [ $tries -gt 40 ] && { log "RAM insuficiente tras 10 min; abortando"; exit 2; }
    sleep 15
  done
}

# ---- utilidades --------------------------------------------------------------
cexec() { docker exec "$CL" "$@" | tr -d '\r'; }
uptime_c() { cexec cut -d' ' -f1 /proc/uptime; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
el() { awk -v a="$1" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'; }   # segundos desde $1 (date +%s.%N)
hap_count() { docker logs "$1" 2>&1 | grep -c "Connect from" || true; }   # lineas "Connect from" acumuladas
nc_ok() { docker run --rm --network "$NET" --entrypoint sh "$IMAGE" -c "nc -z -w 3 $1 1194" >/dev/null 2>&1; }
wait_accept() {  # espera a que el HAProxy $1 acepte conexiones en 1194 desde la red; 0/1
  local k
  for k in $(seq 1 30); do nc_ok "$1" && return 0; sleep 2; done
  return 1
}

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
  return 0
}

make_profile() {  # make_profile <archivo> <CN> <lineas remote>  (perfil equivalente a OvpnConfig de vpn.go)
  docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/$1 <<EOF
client
dev tun
proto tcp
$3
resolv-retry infinite
connect-retry 1 5
${CLIENT_EXTRA:-}
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
tls-cipher TLS-ECDHE-RSA-WITH-AES-256-GCM-SHA384:TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384:TLS-DHE-RSA-WITH-AES-256-GCM-SHA384
verb 3
ca /pki/ca.crt
cert /pki/issued/$2.crt
key /pki/private/$2.key
tls-crypt /pki/tls-crypt.key
EOF"
}

start_client() {  # start_client <contenedor> <perfil.ovpn> : arranca openvpn + monitor de ping 2/s (/tmp/mon.log)
  docker rm -f "$1" >/dev/null 2>&1
  docker run -d --name "$1" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
    --add-host host.docker.internal:host-gateway -e PROFILE="$2" \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  openvpn --config "/pki/$PROFILE" --log /tmp/ovpn.log &
  while :; do
    u=$(cut -d" " -f1 /proc/uptime)
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then
      if ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1; then echo "$u OK $ip"; else echo "$u FAIL $ip"; fi
    else echo "$u NOTUN -"; sleep 0.5; fi
    sleep 0.3
  done >> /tmp/mon.log' | raw
}

WAIT_S=""
wait_ok() {  # wait_ok <timeout s> : espera una muestra OK en el monitor; fija WAIT_S; 0/1
  local t0 s
  t0=$(date +%s.%N); WAIT_S=""
  while :; do
    s=$(cexec tail -n 1 /tmp/mon.log 2>/dev/null)
    case "$s" in *" OK "*) WAIT_S=$(el "$t0"); return 0;; esac
    awk -v a="$t0" -v b="$(date +%s.%N)" -v t="$1" 'BEGIN{exit !(b-a>t)}' && return 1
    sleep 1
  done
}

recovery_after_fail() {  # $1=t0 (uptime cliente); imprime "tfail trec" tras un fallo y luego OK
  cexec cat /tmp/mon.log 2>/dev/null | awk -v t0="$1" '$1>t0 && !f && $2!="OK"{f=$1} f && $2=="OK" && $1>f {print f, $1; exit}'
}

client_log_tail() { log "Log del cliente $CL (ultimas lineas):"; cexec tail -n 25 /tmp/ovpn.log 2>/dev/null | raw; }


# ---- preparacion -------------------------------------------------------------
log "=== vpn-haproxy-hang-test.sh (HAProxy vivo pero colgado)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r') | imagen $IMAGE ($(docker image inspect -f '{{.Id}}' $IMAGE | cut -c8-19))"
ram_check "preparacion"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
for h in "$HAP_LB" "$HAP_ALT"; do hap_running "$h" || { log "$h no esta Running; abortando"; exit 1; }; done
RC0=$(for n in "${NODES[@]}"; do docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r'; done | tr '\n' ',')
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
for c in "$CN" "$CN2"; do
  docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$c" nopass 2>&1 | tail -n 2 | raw
done
REMOTE_MODE="${REMOTE_MODE:-host}"
if [ "$REMOTE_MODE" = "names" ]; then R_TWO=$'remote cibersistema-haproxy-lb 1194\nremote cibersistema-haproxy-alt 1194'
else R_TWO=$'remote host.docker.internal 1194\nremote host.docker.internal 443'; fi
make_profile "two.ovpn"  "$CN"  "$R_TWO"
make_profile "two2.ovpn" "$CN2" "$R_TWO"
log "Perfil de dos remote ($REMOTE_MODE):"; docker run --rm -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c 'grep -E "^(remote|proto|connect-retry)" /pki/two.ovpn' | tr -d '\r' | raw

# ---- H2 (primero, con el cliente ya conectado) --------------------------------
log ""; log "######## H2 - cliente conectado por el primer remote; HAProxy-lb se cuelga  $(now) ########"
ram_check "H2"; CL="$CLIENT"; ALT0=$(hap_count "$HAP_ALT")
start_client "$CLIENT" "two.ovpn"
if wait_ok 90; then log "tunel establecido en ${WAIT_S} s"; else check "H2.0" "el cliente conecta antes de colgar el HAProxy" 1; client_log_tail; exit 1; fi
sleep 8
T0=$(uptime_c); LB0=$(hap_count "$HAP_LB")
log "[$(now)] docker pause $HAP_LB (uptime cliente $T0)"; docker pause "$HAP_LB" >/dev/null
# primero se espera a VER la caida (una muestra no OK); si no llega en 150 s, el cuelgue no interrumpio el tunel
WF=""; t0=$(date +%s)
while [ $(( $(date +%s) - t0 )) -lt 150 ]; do
  S=$(cexec tail -n 1 /tmp/mon.log 2>/dev/null); case "$S" in *" OK "*) ;; *) WF=1; break;; esac; sleep 1
done
if [ -z "$WF" ]; then
  log "el tunel NO se interrumpio en 150 s con el HAProxy congelado"; REC="SIN-CAIDA"
elif wait_ok "$RECOVER_TIMEOUT"; then REC=$(recovery_after_fail "$T0"); else REC=""; fi
log "monitor del cliente (caida y recuperacion): '${REC}'"
ALT1=$(hap_count "$HAP_ALT")
if [ "$REC" = "SIN-CAIDA" ]; then
  log "INFO  H2x  con el HAProxy congelado el tunel ya establecido siguio respondiendo (el cuelgue no lo interrumpio en 150 s)"
elif [ -n "$REC" ]; then
  TF=${REC% *}; TR=${REC#* }; DT=$(awk -v a="$TF" -v b="$TR" 'BEGIN{printf "%.1f", b-a}'); DP=$(awk -v a="$T0" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
  check "H2a" "tras colgarse el HAProxy del primer remote el cliente recupero el tunel (por el segundo remote)" 0 "sin servicio ${DT} s (desde la ultima muestra OK hasta la primera recuperada); ${DP} s desde el cuelgue"
  [ "$ALT1" -gt "$ALT0" ] && check "H2b" "la recuperacion paso por haproxy-alt (nueva linea Connect from)" 0 "lineas: $ALT0 -> $ALT1" || check "H2b" "la recuperacion paso por haproxy-alt" 1 "lineas: $ALT0 -> $ALT1"
  awk -v d="$DP" -v c="$CRITERIO_S" 'BEGIN{exit !(d<=c)}' && log "INFO  H2c  ${DP} s desde el cuelgue: DENTRO del criterio de ${CRITERIO_S} s" || log "INFO  H2c  ${DP} s desde el cuelgue: SUPERA el criterio de ${CRITERIO_S} s (dato real; no se ajusta el umbral)"
else
  check "H2a" "tras colgarse el HAProxy del primer remote el cliente recupero el tunel en ${RECOVER_TIMEOUT} s" 1; client_log_tail
fi
docker unpause "$HAP_LB" >/dev/null; log "[$(now)] docker unpause $HAP_LB"
wait_accept "$HAP_LB" && check "H3a" "el HAProxy descongelado vuelve a aceptar conexiones" 0 || check "H3a" "el HAProxy descongelado vuelve a aceptar conexiones" 1
docker rm -f "$CLIENT" >/dev/null 2>&1; sleep 5

# ---- H1 (cliente NUEVO con el primer remote colgado) --------------------------
log ""; log "######## H1 - cliente NUEVO con el primer remote colgado  $(now) ########"
ram_check "H1"; CL="$CLIENT2"; ALT0=$(hap_count "$HAP_ALT")
docker pause "$HAP_LB" >/dev/null; log "[$(now)] docker pause $HAP_LB"
start_client "$CLIENT2" "two2.ovpn"
T1=$(date +%s.%N)
if wait_ok "$RECOVER_TIMEOUT"; then
  ALT1=$(hap_count "$HAP_ALT")
  check "H1a" "un cliente nuevo con el primer remote colgado obtiene tunel (por el segundo) en ${WAIT_S} s" 0
  [ "$ALT1" -gt "$ALT0" ] && check "H1b" "entro por haproxy-alt (nueva linea Connect from)" 0 "lineas: $ALT0 -> $ALT1" || check "H1b" "entro por haproxy-alt" 1 "lineas: $ALT0 -> $ALT1"
  awk -v d="$WAIT_S" -v c="$CRITERIO_S" 'BEGIN{exit !(d<=c)}' && log "INFO  H1c  ${WAIT_S} s hasta tener tunel: DENTRO del criterio de ${CRITERIO_S} s" || log "INFO  H1c  ${WAIT_S} s hasta tener tunel: SUPERA el criterio de ${CRITERIO_S} s (dato real; no se ajusta el umbral)"
else
  check "H1a" "un cliente nuevo con el primer remote colgado obtiene tunel en ${RECOVER_TIMEOUT} s" 1; client_log_tail
fi
docker unpause "$HAP_LB" >/dev/null; log "[$(now)] docker unpause $HAP_LB"
wait_accept "$HAP_LB" && check "H3b" "tras descongelar, el HAProxy acepta conexiones" 0 || check "H3b" "tras descongelar, el HAProxy acepta conexiones" 1
sleep 5; S=$(cexec tail -n 1 /tmp/mon.log 2>/dev/null); case "$S" in *" OK "*) check "H3c" "el cliente nuevo sigue con tunel tras descongelar" 0;; *) check "H3c" "el cliente nuevo sigue con tunel tras descongelar" 1 "ultima muestra: $S";; esac

# ---- H4 ----------------------------------------------------------------------
RC1=$(for n in "${NODES[@]}"; do docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r'; done | tr '\n' ',')
[ "$RC0" = "$RC1" ] && check "H4" "ningun nodo OpenVPN se reinicio durante la prueba (RestartCount $RC1)" 0 || check "H4" "ningun nodo OpenVPN se reinicio" 1 "antes $RC0 despues $RC1"
log ""; log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
