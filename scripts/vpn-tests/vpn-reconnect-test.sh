#!/usr/bin/env bash
# =============================================================================
# vpn-reconnect-test.sh - Prueba de reconexion automatica del cluster OpenVPN
# (actividad 17, RNF-04). Cluster: 3 nodos OpenVPN + HAProxy, ya levantados.
#
# Casos:
#   A (x REPS)   : se detiene el nodo que atiende al cliente; se mide el tiempo
#                  hasta recuperar el tunel (ping a la IP del lado servidor).
#   B (x 1)      : se detiene un nodo que NO atiende al cliente; el tunel no
#                  debe verse afectado.
#   C (x REPS_C) : interrupcion de red del cliente de 60 s (descarta el trafico
#                  hacia HAProxy) y medicion del tiempo hasta recuperar el
#                  tunel desde el restablecimiento (criterio 1 de RNF-04).
#
# No modifica la PKI existente: copia el volumen de PKI a un volumen temporal,
# emite alli el certificado de prueba y lo borra al terminar. No toca la
# configuracion del repositorio. Solo detiene/arranca los nodos del cluster
# durante la prueba y los deja arriba y healthy.
#
# Uso: scripts/vpn-tests/vpn-reconnect-test.sh [REPS] [REPS_C]
# Variables: RAM_MIN_MB (1536), OUT (archivo de salida cruda)
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

REPS="${1:-3}"
REPS_C="${2:-3}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
THRESHOLD_S=60
RECOVER_TIMEOUT=240

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-reconexion.txt}"

IMAGE="openvpn-hardened:latest"        # imagen existente (no se construye nada)
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1rc_pki"
CLIENT="a1rc-client"
CN="a1rc-client"
NET="ctf_app_network"
HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }            # pipe -> salida cruda
now() { date '+%Y-%m-%d %H:%M:%S'; }

STOPPED_NODE=""
cleanup() {
  log "[$(now)] LIMPIEZA"
  if [ -n "$STOPPED_NODE" ]; then docker start "cibersistema-openvpn-node$STOPPED_NODE" >/dev/null 2>&1; fi
  for n in "${NODES[@]}"; do
    [ "$(docker inspect -f '{{.State.Running}}' cibersistema-openvpn-node$n 2>/dev/null)" = "true" ] || docker start cibersistema-openvpn-node$n >/dev/null 2>&1
  done
  docker rm -f "$CLIENT" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedor y volumen de prueba eliminados)"
}
trap cleanup EXIT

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
cexec() { docker exec "$CLIENT" "$@"; }
uptime_c() { cexec cut -d' ' -f1 /proc/uptime | tr -d '\r'; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null; }

serving_node() {   # imprime el numero de nodo que lista al CN en su status
  local n
  for n in "${NODES[@]}"; do
    if docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$CN" /run/openvpn-status.log 2>/dev/null; then echo "$n"; return 0; fi
  done
  return 1
}

wait_connected() {  # espera tunel con ping OK; devuelve 0/1
  local i s
  for i in $(seq 1 60); do
    s=$(cexec tail -n 1 /tmp/mon.log 2>/dev/null | tr -d '\r')
    case "$s" in *" OK "*) sleep 6; serving_node >/dev/null && return 0;; esac
    sleep 2
  done
  return 1
}

start_node_wait() {
  local n="$1" i
  docker start "cibersistema-openvpn-node$n" | raw
  STOPPED_NODE=""
  for i in $(seq 1 60); do
    [ "$(node_health "$n")" = "healthy" ] && break
    sleep 2
  done
  log "node$n health: $(node_health "$n")"
  sleep 15   # 2 checks de HAProxy (inter 5s, rise 2) + margen
  log "--- logs HAProxy (ultimos eventos de servidor) ---"
  docker logs --since 3m "$HAPROXY" 2>&1 | grep -i "Server openvpn_backend" | tail -n 6 | raw
}

recovery_after_fail() {  # $1=t0 ; imprime "tfail trec" cuando hay fallo y luego OK
  cexec cat /tmp/mon.log 2>/dev/null | awk -v t0="$1" '$1>t0 && !f && $2!="OK"{f=$1} f && $2=="OK" && $1>f {print f, $1; exit}'
}

# ---- preparacion -------------------------------------------------------------
log "=== vpn-reconnect-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | $(docker info --format '{{.OperatingSystem}}, {{.NCPU}} CPU, {{.MemTotal}} bytes' 2>/dev/null)"
log "Imagen: $IMAGE ($(docker run --rm --entrypoint openvpn "$IMAGE" --version 2>/dev/null | head -1))"
log "REPS=$REPS REPS_C=$REPS_C umbral=${THRESHOLD_S}s RAM_MIN_MB=$RAM_MIN_MB"
ram_check "preparacion"
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | raw
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done

log "--- PKI temporal (copia del volumen $SRC_VOL; la PKI original no se modifica) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN" nopass 2>&1 | tail -n 4 | raw
# Perfil equivalente al que genera backend/internal/vpn/vpn.go (OvpnConfig), con remote = HAProxy
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/client.ovpn <<EOF
client
dev tun
proto tcp
remote $HAPROXY 1194
resolv-retry infinite
${CLIENT_RETRY_LINE-connect-retry 1 5}
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
tls-cipher TLS-ECDHE-RSA-WITH-AES-256-GCM-SHA384:TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384:TLS-DHE-RSA-WITH-AES-256-GCM-SHA384
verb 3
ca /pki/ca.crt
cert /pki/issued/$CN.crt
key /pki/private/$CN.key
tls-crypt /pki/tls-crypt.key
EOF"

log "--- cliente de prueba (128m, NET_ADMIN, /dev/net/tun) ---"
docker run -d --name "$CLIENT" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  openvpn --config /pki/client.ovpn --log /tmp/ovpn.log &
  while :; do
    u=$(cut -d" " -f1 /proc/uptime)
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then
      if ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1; then echo "$u OK $ip"; else echo "$u FAIL $ip"; fi
    else echo "$u NOTUN -"; sleep 0.5; fi
    sleep 0.3
  done >> /tmp/mon.log' | raw
if ! wait_connected; then
  log "El cliente no conecto en 2 min. Log del cliente:"; cexec tail -n 30 /tmp/ovpn.log | raw; exit 1
fi
log "Cliente conectado. Nodo que atiende: node$(serving_node)"
cexec tail -n 3 /tmp/mon.log | raw
cexec grep -E "Initialization Sequence Completed|PUSH: Received|ifconfig|keepalive|ping" /tmp/ovpn.log | tail -n 8 | raw

declare -a A_TIMES A_TIMES_STOPEND
# ---- CASO A ------------------------------------------------------------------
for i in $(seq 1 "$REPS"); do
  log ""; log "######## CASO A - repeticion $i/$REPS  $(now) ########"
  ram_check "caso A rep $i"
  wait_connected || { log "cliente no conectado al inicio de la rep $i"; A_TIMES+=("NA"); continue; }
  SN=$(serving_node); log "Nodo que atiende antes: node$SN"
  cexec tail -n 2 /tmp/mon.log | raw
  T0=$(uptime_c); TS=$(date +%s.%N)
  log "[t0 uptime=$T0] docker stop node$SN"
  STOPPED_NODE="$SN"
  docker stop "cibersistema-openvpn-node$SN" | raw
  TE=$(date +%s.%N)
  STOP_DUR=$(awk -v a="$TS" -v b="$TE" 'BEGIN{printf "%.1f", b-a}')
  R=""; W=0
  while [ "$W" -lt "$RECOVER_TIMEOUT" ]; do
    R=$(recovery_after_fail "$T0")
    [ -n "$R" ] && break
    sleep 2; W=$((W+2))
  done
  if [ -z "$R" ]; then
    log "REP $i: NO RECUPERADO en ${RECOVER_TIMEOUT}s"; A_TIMES+=("NA")
  else
    TF=${R% *}; TR=${R#* }
    REC=$(awk -v a="$T0" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    OUTAGE=$(awk -v a="$TF" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    log "REP $i: t0=$T0 primer_fallo=$TF recuperado=$TR  => recuperacion desde stop: ${REC}s (docker stop tardo ${STOP_DUR}s; ventana sin tunel observada: ${OUTAGE}s)"
    A_TIMES+=("$REC")
  fi
  sleep 8
  NS=$(serving_node || echo "?"); log "Nodo que atiende despues: node$NS"
  cexec tail -n 3 /tmp/mon.log | raw
  log "--- log del cliente (eventos de reconexion) ---"
  cexec grep -E "Connection reset|Restart|SIGUSR1|SIGTERM|Peer Connection Initiated|Initialization Sequence|TCP connection|Connection refused|ping-restart|Inactivity|has been reset|Closing|link remote" /tmp/ovpn.log | tail -n 14 | raw
  start_node_wait "$SN"
  log "Estado nodos: $(for n in "${NODES[@]}"; do echo -n "node$n=$(node_health $n) "; done)"
done

# ---- CASO B ------------------------------------------------------------------
log ""; log "######## CASO B - nodo que NO atiende al cliente  $(now) ########"
ram_check "caso B"
wait_connected || log "cliente no conectado al inicio del caso B"
SN=$(serving_node); log "Nodo que atiende: node$SN"
for n in "${NODES[@]}"; do [ "$n" != "$SN" ] && { OTHER="$n"; break; }; done
RESTARTS_BEFORE=$(cexec grep -c -E "SIGUSR1|SIGTERM|Restart" /tmp/ovpn.log | tr -d '\r')
T0=$(uptime_c); log "[t0 uptime=$T0] docker stop node$OTHER (no atiende)"
STOPPED_NODE="$OTHER"
docker stop "cibersistema-openvpn-node$OTHER" | raw
sleep 40
T1=$(uptime_c)
B_TOTAL=$(cexec cat /tmp/mon.log | awk -v a="$T0" -v b="$T1" '$1>a && $1<=b{n++} END{print n+0}')
B_BAD=$(cexec cat /tmp/mon.log | awk -v a="$T0" -v b="$T1" '$1>a && $1<=b && $2!="OK"{n++} END{print n+0}')
RESTARTS_AFTER=$(cexec grep -c -E "SIGUSR1|SIGTERM|Restart" /tmp/ovpn.log | tr -d '\r')
log "CASO B: muestras de ping en la ventana (${T0}..${T1}): total=$B_TOTAL fallidas=$B_BAD ; reinicios del cliente: antes=$RESTARTS_BEFORE despues=$RESTARTS_AFTER ; nodo que atiende ahora: node$(serving_node || echo '?')"
cexec tail -n 3 /tmp/mon.log | raw
start_node_wait "$OTHER"
log "Estado nodos: $(for n in "${NODES[@]}"; do echo -n "node$n=$(node_health $n) "; done)"

# ---- CASO C ------------------------------------------------------------------
declare -a C_TIMES
for i in $(seq 1 "$REPS_C"); do
  log ""; log "######## CASO C - interrupcion de red del cliente 60 s, rep $i/$REPS_C  $(now) ########"
  ram_check "caso C rep $i"
  wait_connected || { log "cliente no conectado al inicio de C rep $i"; C_TIMES+=("NA"); continue; }
  SN=$(serving_node); log "Nodo que atiende antes: node$SN"
  RS_B=$(cexec grep -c -E "SIGUSR1|Restart" /tmp/ovpn.log | tr -d '\r')
  TD=$(uptime_c); log "[uptime=$TD] iptables OUTPUT DROP tcp/1194 en el cliente (60 s)"
  cexec iptables -I OUTPUT -p tcp --dport 1194 -j DROP
  sleep 60
  cexec iptables -D OUTPUT -p tcp --dport 1194 -j DROP
  T0=$(uptime_c); log "[t0 uptime=$T0] red restablecida"
  R=""; W=0
  while [ "$W" -lt "$RECOVER_TIMEOUT" ]; do
    R=$(cexec cat /tmp/mon.log | awk -v t0="$T0" '$1>t0 && $2=="OK"{print $1; exit}')
    [ -n "$R" ] && break
    sleep 2; W=$((W+2))
  done
  if [ -z "$R" ]; then log "C REP $i: NO RECUPERADO en ${RECOVER_TIMEOUT}s"; C_TIMES+=("NA")
  else
    REC=$(awk -v a="$T0" -v b="$R" 'BEGIN{printf "%.1f", b-a}')
    log "C REP $i: tunel operativo ${REC}s despues del restablecimiento"; C_TIMES+=("$REC")
  fi
  RS_A=$(cexec grep -c -E "SIGUSR1|Restart" /tmp/ovpn.log | tr -d '\r')
  log "reinicios del cliente durante C: $((RS_A-RS_B)) ; nodo que atiende despues: node$(serving_node || echo '?')"
  cexec tail -n 3 /tmp/mon.log | raw
  cexec grep -E "Connection reset|Restart|SIGUSR1|Peer Connection Initiated|Initialization Sequence|ping-restart|Inactivity" /tmp/ovpn.log | tail -n 8 | raw
done

# ---- RESUMEN -----------------------------------------------------------------
stats() {  # lista de numeros -> min max prom (ignora NA)
  printf '%s\n' "$@" | awk '$1!="NA"&&$1!=""{v[n++]=$1; s+=$1; if(min==""||$1<min)min=$1; if($1>max)max=$1} $1=="NA"{na++} END{if(n) printf "n=%d min=%.1f max=%.1f prom=%.1f no_recuperadas=%d\n", n,min,max,s/n,na+0; else printf "sin datos validos, no_recuperadas=%d\n", na+0}'
}
log ""; log "================ RESUMEN ================"
log "Caso A (stop del nodo que atiende), segundos desde el stop: ${A_TIMES[*]:-}"
log "  $(stats "${A_TIMES[@]:-}")"
log "Caso B: muestras=$B_TOTAL fallidas=$B_BAD reinicios_cliente=$((RESTARTS_AFTER-RESTARTS_BEFORE))"
log "Caso C (corte de red 60 s), segundos desde el restablecimiento: ${C_TIMES[*]:-}"
log "  $(stats "${C_TIMES[@]:-}")"
log "Umbral RNF-04 criterio 1: ${THRESHOLD_S}s"
log "Fin: $(now)"
