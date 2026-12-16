#!/usr/bin/env bash
# =============================================================================
# vpn-alt-remote-test.sh - Dos entradas independientes al cluster (RNF-04 criterio 2, RNF-11).
# Cluster: 3 nodos OpenVPN + 2 HAProxy (cibersistema-haproxy-lb: host 1194;
#          cibersistema-haproxy-alt: host 443 -> 1194 interno), ya levantados.
#
# Comprobaciones:
#   R1 (RNF-11) perfil con SOLO "remote host.docker.internal 443" (puerto 443 publicado en el host)
#      establece el tunel. Si host.docker.internal no resuelve: INFO no evaluable (no FAIL).
#   R2 perfil con DOS remote (lb, alt; tcp, en ese orden) y ambos HAProxy arriba establece el tunel;
#      guarda: HAProxy registro "Connect from" (docker logs).
#   R3 (REPS veces) con el cliente conectado por el primer remote, "docker stop haproxy-lb" (parada manual,
#      no se reinicia solo); se mide el tiempo hasta que un ping a x.x.x.1 (lado servidor del tunel, deducido
#      de la IP de tun0 /24) vuelve a responder. Umbral <= 60 s. Ademas debe haber una linea "Connect from"
#      NUEVA en haproxy-alt. Despues se arranca haproxy-lb y se espera a que acepte conexiones.
#   R4 con haproxy-lb PARADO, un cliente NUEVO (a1alt-client2) con el perfil de dos remote conecta usando
#      el segundo remote; tiempo hasta tener IP en tun0 y ping al servidor <= 60 s. Luego se arranca haproxy-lb.
#   R5 simetrico: con haproxy-alt parado, el cliente (primer remote, lb) mantiene el tunel sin cortes
#      (0 muestras fallidas durante 20 s). Luego se arranca haproxy-alt.
#
# No modifica la PKI existente: copia el volumen de PKI a un volumen temporal (a1alt_pki) y emite alli los
# certificados de prueba. El trap de limpieza elimina los contenedores a1alt-* y el volumen, y arranca los
# dos HAProxy si alguno no esta Running. No toca los nodos OpenVPN ni otros contenedores.
#
# Uso: scripts/vpn-tests/vpn-alt-remote-test.sh [REPS]      (REPS por defecto 3, aplica a R3)
# Variables: RAM_MIN_MB (1536), OUT (archivo de salida cruda), CLIENT_EXTRA (directivas extra del perfil)
# Codigo de salida: 0 si todo PASS, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

REPS="${1:-3}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
THRESHOLD_S=60
RECOVER_TIMEOUT=120
STABLE_S=20

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-remote-alterno.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1alt_pki"
CLIENT="a1alt-client"
CLIENT2="a1alt-client2"
CN="a1alt-client"
CN2="a1alt-client2"
NET="ctf_app_network"
HAP_LB="cibersistema-haproxy-lb"
HAP_ALT="cibersistema-haproxy-alt"
NODES=(1 2 3)
CL="$CLIENT"     # contenedor sobre el que actua cexec

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)

hap_running() { [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null | tr -d '\r')" = "true" ]; }

cleanup() {
  log "[$(now)] LIMPIEZA"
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
  log "[$(now)] limpieza terminada (contenedores a1alt-* y volumen de prueba eliminados; HAProxy verificados)"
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
log "=== vpn-alt-remote-test.sh (RNF-04 criterio 2, RNF-11)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
log "REPS=$REPS umbral=${THRESHOLD_S}s RAM_MIN_MB=$RAM_MIN_MB"
ram_check "preparacion"
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | raw
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
for h in "$HAP_LB" "$HAP_ALT"; do hap_running "$h" || { log "$h no esta Running; abortando"; exit 1; }; done

log "--- PKI temporal (copia del volumen $SRC_VOL; la PKI original no se modifica) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
for c in "$CN" "$CN2"; do
  docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$c" nopass 2>&1 | tail -n 4 | raw
done
# REMOTE_MODE=host (defecto): los dos remote son host.docker.internal con los puertos publicados 1194 y 443
# (misma topologia que produccion: un host, dos puertos; un puerto cerrado rechaza al instante).
# REMOTE_MODE=names: nombres de contenedor; al parar uno su IP desaparece de la red y el cliente espera el
# tiempo de espera de TCP (artefacto de la prueba: 78 a 127 s medidos el 14/12/2026).
REMOTE_MODE="${REMOTE_MODE:-host}"
if [ "$REMOTE_MODE" = "names" ]; then
  R_TWO=$'remote cibersistema-haproxy-lb 1194\nremote cibersistema-haproxy-alt 1194'
else
  R_TWO=$'remote host.docker.internal 1194\nremote host.docker.internal 443'
fi
make_profile "two.ovpn"  "$CN"  "$R_TWO"
make_profile "two2.ovpn" "$CN2" "$R_TWO"
make_profile "p443.ovpn" "$CN"  "remote host.docker.internal 443"
log "Perfil de dos remote:"; docker run --rm -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c 'grep -E "^(remote|proto|connect-retry)" /pki/two.ovpn' | tr -d '\r' | raw

log ""; log "================ COMPROBACIONES ================"

# ---- R1: solo remote host.docker.internal 443 ---------------------------------
log ""; log "######## R1 - remote unico host.docker.internal:443 (RNF-11)  $(now) ########"
ram_check "R1"
CL="$CLIENT"
ALT0=$(hap_count "$HAP_ALT")
start_client "$CLIENT" "p443.ovpn"
sleep 2
HDI=$(cexec sh -c 'getent hosts host.docker.internal 2>/dev/null | head -n1')
if [ -z "$HDI" ]; then
  log "INFO  R1  host.docker.internal no resuelve dentro del contenedor; no evaluable, no cuenta (el puerto 443 del host no se puede alcanzar desde la red docker en este entorno)"
else
  log "host.docker.internal resuelve a: $HDI"
  if wait_ok 120; then
    ALT1=$(hap_count "$HAP_ALT")
    check "R1" "tunel establecido por host.docker.internal:443 en ${WAIT_S}s" 0 "IP tun0: $(cexec tail -n 1 /tmp/mon.log) | Connect from en haproxy-alt: $ALT0 -> $ALT1"
  else
    check "R1" "tunel establecido por host.docker.internal:443" 1 "no hubo tunel en 120 s"; client_log_tail
  fi
fi
docker rm -f "$CLIENT" >/dev/null 2>&1

# ---- R2: dos remote, ambos HAProxy arriba -------------------------------------
log ""; log "######## R2 - perfil con dos remote, ambos HAProxy arriba  $(now) ########"
ram_check "R2"
LB0=$(hap_count "$HAP_LB"); ALT0=$(hap_count "$HAP_ALT")
start_client "$CLIENT" "two.ovpn"
if wait_ok 120; then
  LB1=$(hap_count "$HAP_LB"); ALT1=$(hap_count "$HAP_ALT")
  if [ "$LB1" -gt "$LB0" ] || [ "$ALT1" -gt "$ALT0" ]; then
    check "R2" "tunel con perfil de dos remote en ${WAIT_S}s; HAProxy registro la conexion" 0 "Connect from lb: $LB0 -> $LB1 (esperado: sube, primer remote) | alt: $ALT0 -> $ALT1 | $(cexec tail -n 1 /tmp/mon.log)"
  else
    check "R2" "tunel con perfil de dos remote; HAProxy registro la conexion" 1 "tunel arriba pero ningun HAProxy registro 'Connect from' (lb $LB0->$LB1, alt $ALT0->$ALT1)"
  fi
else
  check "R2" "tunel con perfil de dos remote" 1 "no hubo tunel en 120 s"; client_log_tail
fi

# ---- R3: caida de haproxy-lb con el cliente conectado por el primer remote ----
R3T=()
for i in $(seq 1 "$REPS"); do
  log ""; log "######## R3 - parada de $HAP_LB, repeticion $i/$REPS  $(now) ########"
  ram_check "R3 rep $i"
  hap_running "$HAP_LB" && hap_running "$HAP_ALT" || { log "algun HAProxy no esta Running antes de R3 rep $i"; docker start "$HAP_LB" "$HAP_ALT" >/dev/null 2>&1; }
  wait_accept "$HAP_LB" || log "AVISO: $HAP_LB no acepta conexiones antes de R3 rep $i"
  wait_accept "$HAP_ALT" || log "AVISO: $HAP_ALT no acepta conexiones antes de R3 rep $i"
  # cliente nuevo (conecta por el primer remote)
  CL="$CLIENT"
  LB0=$(hap_count "$HAP_LB")
  start_client "$CLIENT" "two.ovpn"
  if ! wait_ok 120; then
    check "R3.$i" "cliente conectado antes de la parada" 1 "el cliente no conecto"; client_log_tail; R3T+=("NA"); continue
  fi
  sleep 6
  LB1=$(hap_count "$HAP_LB")
  if [ "$LB1" -le "$LB0" ]; then
    log "AVISO R3.$i: no se vio 'Connect from' nuevo en $HAP_LB; el cliente podria no estar usando el primer remote"
  fi
  ALT0=$(hap_count "$HAP_ALT")
  T0=$(uptime_c); TK=$(date +%s.%N)
  log "[t0 uptime=$T0] docker stop $HAP_LB (parada manual; no se reinicia solo). Connect from alt antes: $ALT0"
  docker stop "$HAP_LB" | raw
  STOPDUR=$(el "$TK")
  T1=$(uptime_c)
  log "docker stop tardo ${STOPDUR}s (uptime tras el stop: $T1)"
  REC=""; W=0
  while [ "$W" -lt "$RECOVER_TIMEOUT" ]; do
    R=$(recovery_after_fail "$T0"); [ -n "$R" ] && { REC="$R"; break; }; sleep 1; W=$((W+1))
  done
  sleep 3
  ALT1=$(hap_count "$HAP_ALT")
  LASTS=$(cexec tail -n 1 /tmp/mon.log)
  if [ -n "$REC" ]; then
    TF=${REC% *}; TR=${REC#* }
    FROM_CMD=$(awk -v a="$T0" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    FROM_STOP=$(awk -v a="$T1" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    log "R3 rep $i: primer fallo uptime=$TF recuperado uptime=$TR => ${FROM_CMD}s desde el comando docker stop; ${FROM_STOP}s desde que stop termino"
  elif [ "$ALT1" -gt "$ALT0" ] && case "$LASTS" in *" OK "*) true;; *) false;; esac; then
    FROM_CMD="0.0"
    log "R3 rep $i: no se observo muestra fallida (corte menor que el muestreo) pero el cliente sigue OK y paso por alt"
  else
    FROM_CMD="NA"
    log "R3 rep $i: NO RECUPERADO en ${RECOVER_TIMEOUT}s"; client_log_tail
  fi
  R3T+=("$FROM_CMD")
  if [ "$FROM_CMD" != "NA" ] && awk -v m="$FROM_CMD" -v t="$THRESHOLD_S" 'BEGIN{exit !(m<=t)}' && [ "$ALT1" -gt "$ALT0" ]; then
    check "R3.$i" "relevo por haproxy-alt en ${FROM_CMD}s (<= ${THRESHOLD_S}s)" 0 "Connect from alt: $ALT0 -> $ALT1 | ultima muestra: $LASTS"
  else
    check "R3.$i" "relevo por haproxy-alt dentro de ${THRESHOLD_S}s con 'Connect from' nuevo en alt" 1 "tiempo=$FROM_CMD | Connect from alt: $ALT0 -> $ALT1 | ultima muestra: $LASTS"
  fi
  cexec grep -E "Connection reset|TCP connection established|Restart pause|SIGUSR1|Initialization Sequence Completed|TLS Error|Connection refused" /tmp/ovpn.log | tail -n 12 | raw
  log "[$(now)] docker start $HAP_LB"
  docker start "$HAP_LB" | raw
  if wait_accept "$HAP_LB"; then log "$HAP_LB acepta conexiones de nuevo"; else log "AVISO: $HAP_LB no acepta conexiones tras 60 s"; fi
  sleep 5
done

# ---- R5: caida de haproxy-alt con el cliente por el primer remote -------------
log ""; log "######## R5 - parada de $HAP_ALT con el cliente conectado por $HAP_LB  $(now) ########"
ram_check "R5"
hap_running "$HAP_LB" && hap_running "$HAP_ALT" || { log "algun HAProxy no esta Running antes de R5"; docker start "$HAP_LB" "$HAP_ALT" >/dev/null 2>&1; }
wait_accept "$HAP_LB" || log "AVISO: $HAP_LB no acepta conexiones antes de R5"
wait_accept "$HAP_ALT" || log "AVISO: $HAP_ALT no acepta conexiones antes de R5"
CL="$CLIENT"
LB0=$(hap_count "$HAP_LB")
start_client "$CLIENT" "two.ovpn"
if ! wait_ok 120; then
  check "R5" "cliente conectado antes de parar haproxy-alt" 1 "el cliente no conecto"; client_log_tail
else
  sleep 6
  LB1=$(hap_count "$HAP_LB")
  log "Connect from en $HAP_LB: $LB0 -> $LB1 (el cliente usa el primer remote si sube)"
  T0=$(uptime_c)
  log "[t0 uptime=$T0] docker stop $HAP_ALT (parada manual)"
  docker stop "$HAP_ALT" | raw
  sleep "$STABLE_S"
  T9=$(uptime_c)
  TOT=$(cexec cat /tmp/mon.log | awk -v a="$T0" -v b="$T9" '$1>a && $1<=b{n++} END{print n+0}')
  BAD=$(cexec cat /tmp/mon.log | awk -v a="$T0" -v b="$T9" '$1>a && $1<=b && $2!="OK"{n++} END{print n+0}')
  log "R5: muestras en la ventana: $TOT; fallidas: $BAD; ultima: $(cexec tail -n 1 /tmp/mon.log)"
  if [ "$BAD" -eq 0 ] && [ "$TOT" -ge 10 ] && [ "$LB1" -gt "$LB0" ]; then
    check "R5" "con haproxy-alt parado el tunel por haproxy-lb no sufre cortes (0 fallidas de $TOT muestras)" 0
  else
    check "R5" "con haproxy-alt parado el tunel por haproxy-lb no sufre cortes" 1 "fallidas=$BAD de $TOT muestras (minimo 10 esperadas); Connect from lb: $LB0 -> $LB1"
  fi
  log "[$(now)] docker start $HAP_ALT"
  docker start "$HAP_ALT" | raw
  if wait_accept "$HAP_ALT"; then log "$HAP_ALT acepta conexiones de nuevo"; else log "AVISO: $HAP_ALT no acepta conexiones tras 60 s"; fi
fi
docker rm -f "$CLIENT" >/dev/null 2>&1

# ---- R4: cliente nuevo con haproxy-lb parado ----------------------------------
log ""; log "######## R4 - cliente nuevo con $HAP_LB parado  $(now) ########"
ram_check "R4"
CL="$CLIENT2"
wait_accept "$HAP_ALT" || log "AVISO: $HAP_ALT no acepta conexiones antes de R4"
ALT0=$(hap_count "$HAP_ALT")
log "[$(now)] docker stop $HAP_LB (parada manual)"
docker stop "$HAP_LB" | raw
if nc_ok "$HAP_LB"; then log "AVISO R4: $HAP_LB aun acepta conexiones tras parar"; else log "con $HAP_LB parado, el 1194 de lb esta rechazado (esperado)"; fi
TK=$(date +%s.%N)
start_client "$CLIENT2" "two2.ovpn"
if wait_ok "$THRESHOLD_S"; then
  T_UP="$WAIT_S"
  TOT_S=$(el "$TK")
  ALT1=$(hap_count "$HAP_ALT")
  IPC=$(cexec tail -n 1 /tmp/mon.log)
  if [ "$ALT1" -gt "$ALT0" ]; then
    check "R4" "cliente nuevo conecta por el segundo remote con haproxy-lb parado en ${TOT_S}s (<= ${THRESHOLD_S}s)" 0 "Connect from alt: $ALT0 -> $ALT1 | $IPC"
  else
    check "R4" "cliente nuevo conecta con haproxy-lb parado; debe verse 'Connect from' nuevo en alt" 1 "tiempo ${TOT_S}s pero alt no registro conexion nueva ($ALT0 -> $ALT1)"
  fi
else
  check "R4" "cliente nuevo conecta por el segundo remote con haproxy-lb parado en <= ${THRESHOLD_S}s" 1 "no hubo tunel en ${THRESHOLD_S}s"; client_log_tail
fi
cexec grep -E "Connection refused|TCP connection established|Initialization Sequence Completed|TLS Error" /tmp/ovpn.log | tail -n 8 | raw
docker rm -f "$CLIENT2" >/dev/null 2>&1
log "[$(now)] docker start $HAP_LB"
docker start "$HAP_LB" | raw
if wait_accept "$HAP_LB"; then log "$HAP_LB acepta conexiones de nuevo"; else log "AVISO: $HAP_LB no acepta conexiones tras 60 s"; fi

# ---- resumen ------------------------------------------------------------------
log ""; log "================ RESUMEN ================"
log "R3 tiempos de relevo (s, desde el comando docker stop): ${R3T[*]:-<ninguno>}"
log "Estado final: $(docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | tr '\n' ';')"
log "RNF-04 crit.2 / RNF-11: PASS=$PASS_N FAIL=$FAIL_N"
log "Duracion total: $(( $(date +%s) - T_START )) s"
log "Fin: $(now)"
if [ "$FAIL_N" -eq 0 ]; then exit 0; else exit 1; fi
