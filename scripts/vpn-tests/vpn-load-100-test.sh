#!/usr/bin/env bash
# =============================================================================
# vpn-load-100-test.sh - RNF-06 criterio 1: N tuneles concurrentes (defecto 100)
# mantenidos HOLD_S segundos (defecto 1800), con comprobacion cada INTERVAL s.
# Mismo metodo que vpn-load-test.sh (un contenedor por cliente, CN y certificado
# propios en un volumen temporal copiado de shared_pki, limite de memoria, lotes
# de 10). No modifica ese script, la PKI original ni el cluster; no detiene nodos.
# Si la RAM libre del host baja de RAM_MIN_MB durante el mantenimiento, ABORTA
# limpiamente (borra clientes) y lo registra.
# Variables: N (100) HOLD_S (1800) INTERVAL (60) RAM_MIN_MB (1500) PINGS (150)
#            CLIENT_MEM (48m) OUT
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
N="${N:-100}"; HOLD_S="${HOLD_S:-1800}"; INTERVAL="${INTERVAL:-60}"
RAM_MIN_MB="${RAM_MIN_MB:-1500}"; PINGS="${PINGS:-150}"; PING_INT=0.2
CLIENT_MEM="${CLIENT_MEM:-48m}"; CONNECT_TIMEOUT=180; BATCH=10
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-carga-100.txt}"
IMAGE="openvpn-hardened:latest"; SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a3ld_pki"; PFX="a3ld-c"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)
CTRL=(cibersistema-openvpn-node1 cibersistema-openvpn-node2 cibersistema-openvpn-node3 "$HAPROXY")
WORK="$(mktemp -d)"; START_EPOCH=$(date +%s)
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
cleanup() {
  log "[$(now)] LIMPIEZA"
  local ids; ids=$(docker ps -aq --filter "name=^${PFX}" 2>/dev/null)
  [ -n "$ids" ] && docker rm -f $ids >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  rm -rf "$WORK"
  log "[$(now)] limpieza terminada (clientes y volumen de prueba eliminados)"
}
trap cleanup EXIT
free_mb() {
  local kb; kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); else echo 0; fi
}
stats_raw() { docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}' "${CTRL[@]}" | raw; }
clients_mem() {
  docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' $(docker ps -q --filter "name=^${PFX}") 2>/dev/null | awk '
    function mib(s,  v,u){ v=s+0; u=s; gsub(/[0-9.]/,"",u); if(u=="KiB")return v/1024; if(u=="MiB")return v; if(u=="GiB")return v*1024; return v }
    { m=mib($2); s+=m; if(m>mx)mx=m; c=$NF; gsub(/%/,"",c); cpu+=c; n++ }
    END{ if(n) printf "clientes=%d mem_total=%.1f MiB media=%.1f max=%.1f cpu_total=%.1f%%", n, s, s/n, mx, cpu; else print "sin clientes" }'
}
node_count() { docker exec "cibersistema-openvpn-node$1" sh -c "grep -c '^CLIENT_LIST.$PFX' /run/openvpn-status.log" 2>/dev/null | tr -d '\r' || echo 0; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null; }
restarts() { docker inspect -f '{{.Name}}={{.RestartCount}}/{{.State.StartedAt}}' "${CTRL[@]}" | tr '\n' ' '; }
summ() {
  sort -n | awk '{v[NR]=$1; s+=$1} END{ if(!NR){print "n=0"; exit}
    p50=v[int((NR-1)*0.50)+1]; p95=v[int((NR-1)*0.95+0.999999)]; if(!p95)p95=v[NR]; p99=v[int((NR-1)*0.99+0.999999)]; if(!p99)p99=v[NR];
    printf "n=%d min=%.2f media=%.2f p50=%.2f p95=%.2f p99=%.2f max=%.2f", NR, v[1], s/NR, p50, p95, p99, v[NR] }'
}

log "=== vpn-load-100-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | $(docker info --format '{{.OperatingSystem}}, {{.NCPU}} CPU, {{.MemTotal}} bytes' 2>/dev/null)"
log "Imagen: $IMAGE ($(docker run --rm --entrypoint openvpn "$IMAGE" --version 2>/dev/null | head -1))"
log "N=$N HOLD_S=$HOLD_S INTERVAL=$INTERVAL PINGS=$PINGS CLIENT_MEM=$CLIENT_MEM RAM_MIN_MB=$RAM_MIN_MB"
F=$(free_mb); log "RAM libre inicial: ${F} MB"
[ "$F" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente para iniciar; abortado"; exit 2; }
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | raw
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no healthy; abortando"; exit 1; }; done
HAIP=$(docker inspect -f '{{(index .NetworkSettings.Networks "'$NET'").IPAddress}}' "$HAPROXY")
log "IP HAProxy: $HAIP"
log "Limites de memoria: $(docker inspect -f '{{.Name}}={{.HostConfig.Memory}}' ${CTRL[@]} | tr '\n' ' ')"
RESTARTS0=$(restarts); log "RestartCount/StartedAt inicial: $RESTARTS0"

log "--- PKI temporal ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $N); do /usr/share/easy-rsa/easyrsa build-client-full ${PFX}\$i nopass >/dev/null 2>&1 || echo FALLO \$i; done
ls /pki/issued | grep -c '^${PFX}'" 2>&1 | raw
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $N); do cat > /pki/c\$i.ovpn <<EOF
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
cert /pki/issued/${PFX}\$i.crt
key /pki/private/${PFX}\$i.key
tls-crypt /pki/tls-crypt.key
EOF
done"

start_client() {
  docker run -d --name "${PFX}$1" --network "$NET" --memory "$CLIENT_MEM" --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  s=$(cut -d" " -f1 /proc/uptime)
  openvpn --config /pki/c'"$1"'.ovpn --log /tmp/ovpn.log &
  while :; do
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then e=$(cut -d" " -f1 /proc/uptime); echo "$s $e $ip" > /tmp/up; break; fi
    sleep 0.2
  done
  while :; do sleep 7200; done' >/dev/null
}

log ""; log "######## LANZAMIENTO N=$N  $(now) ########"
log "--- docker stats ANTES ---"; stats_raw
FREE_BEFORE=$(free_mb); T_L0=$(date +%s); i=1; LAUNCHED=0
while [ "$i" -le "$N" ]; do
  j=$i
  while [ "$j" -lt $((i+BATCH)) ] && [ "$j" -le "$N" ]; do start_client "$j" & j=$((j+1)); done
  wait; LAUNCHED=$((j-1)); i=$j
  F=$(free_mb); [ "$F" -lt "$RAM_MIN_MB" ] && { log "RAM libre ${F} MB < ${RAM_MIN_MB} tras $LAUNCHED clientes: ABORTO"; exit 3; }
done
log "lanzados $LAUNCHED de $N en $(( $(date +%s) - T_L0 )) s ; RAM libre $(free_mb) MB"
tot() { local t=0 n c; for n in "${NODES[@]}"; do c=$(node_count "$n"); t=$((t+${c:-0})); done; echo "$t"; }
dist() { local n o=""; for n in "${NODES[@]}"; do o="$o node$n=$(node_count "$n")"; done; echo "$o"; }
W=0; TOT=0
while [ "$W" -lt "$CONNECT_TIMEOUT" ]; do TOT=$(tot); [ "$TOT" -ge "$LAUNCHED" ] && break; sleep 5; W=$((W+5)); done
log "tras ${W} s: listados por nodos = $TOT / $LAUNCHED ; reparto:$(dist)"
sleep 6
: > "$WORK/up.txt"
for k in $(seq 1 "$LAUNCHED"); do
  ( r=$(docker exec "${PFX}$k" cat /tmp/up 2>/dev/null | tr -d '\r'); echo "$k $r" >> "$WORK/up.txt" ) &
  [ $((k % 10)) -eq 0 ] && wait
done; wait
UPOK=$(awk 'NF==4' "$WORK/up.txt" | wc -l)
awk 'NF==4{printf "%.2f\n", $3-$2}' "$WORK/up.txt" | sort -n > "$WORK/uptimes.txt"
log "tuneles establecidos (tun0 con IP): $UPOK / $N ; establecimiento (s): $(summ < "$WORK/uptimes.txt")"
FAILED=$(awk 'NF!=4{print $1}' "$WORK/up.txt" | sort -n | tr '\n' ' ')
[ -n "$FAILED" ] && log "clientes SIN tunel: $FAILED"
log "reparto:$(dist)"
log "--- docker stats (tuneles establecidos, sin trafico) ---"; stats_raw; log "clientes: $(clients_mem)"
log "RAM libre con $UPOK tuneles: $(free_mb) MB (antes: ${FREE_BEFORE})"

rtt_phase() {  # $1 = etiqueta
  rm -f "$WORK"/pt_*.txt
  log "--- RTT por tunel ($1): $PINGS pings (intervalo $PING_INT s) desde todos los clientes a la vez, $(now) ---"
  for k in $(seq 1 "$LAUNCHED"); do
    docker exec "${PFX}$k" sh -c 'ip=$(ip -4 -o addr show tun0 | awk "{print \$4}" | cut -d/ -f1); [ -n "$ip" ] && ping -c '"$PINGS"' -i '"$PING_INT"' -W 2 "${ip%.*}.1"' > "$WORK/pt_$k.txt" 2>&1 &
    [ $((k % 25)) -eq 0 ] && sleep 0.5
  done
  sleep 3; log "docker stats con trafico de ping:"; stats_raw; log "clientes: $(clients_mem)"
  wait
  cat "$WORK"/pt_*.txt | grep -o 'time=[0-9.]*' | cut -d= -f2 > "$WORK/rtt_$1.txt"
  local sent loss; sent=$(cat "$WORK"/pt_*.txt | grep -c 'bytes from')
  loss=$(cat "$WORK"/pt_*.txt | grep -o '[0-9]*% packet loss' | awk '{gsub(/%.*/,"",$1); s+=$1; n++} END{ if(n) printf "%.2f", s/n; else print "NA"}')
  log "RTT ($1) ms: $(summ < "$WORK/rtt_$1.txt")"
  log "respuestas $sent de $((UPOK*PINGS)) ; perdida media por cliente: ${loss}%"
  # p95 por tunel (cada cliente), distribucion del p95 entre clientes
  for k in $(seq 1 "$LAUNCHED"); do grep -o 'time=[0-9.]*' "$WORK/pt_$k.txt" 2>/dev/null | cut -d= -f2 | sort -n | awk -v k="$k" '{v[NR]=$1} END{ if(NR){i=int((NR-1)*0.95+0.999999); print k, v[i]}}'; done > "$WORK/p95c_$1.txt"
  log "p95 por cliente (ms) entre clientes: $(awk '{print $2}' "$WORK/p95c_$1.txt" | summ)"
  eval "LOSS_$1=$loss; SENT_$1=$sent"
}
rtt_phase inicio

# ---- mantenimiento con comprobacion cada INTERVAL s ----
log ""; log "######## MANTENIMIENTO ${HOLD_S}s, comprobacion cada ${INTERVAL}s  $(now) ########"
for k in $(seq 1 "$LAUNCHED"); do echo 0 > "$WORK/miss_$k"; : > "$WORK/missmin_$k"; done
T0=$(date +%s); M=0; ABORTED=0; MINFREE=999999
while :; do
  M=$((M+1)); TARGET=$((T0 + M*INTERVAL))
  while [ "$(date +%s)" -lt "$TARGET" ]; do sleep 1; done
  EL=$(( $(date +%s) - T0 ))
  # ping a cada cliente (2 paquetes) en paralelo
  rm -f "$WORK"/mp_*.txt
  for k in $(seq 1 "$LAUNCHED"); do
    docker exec "${PFX}$k" sh -c 'ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1); [ -n "$ip" ] && ping -c 2 -i 0.3 -W 2 "${ip%.*}.1"' > "$WORK/mp_$k.txt" 2>&1 &
    [ $((k % 25)) -eq 0 ] && wait
  done; wait
  OKP=0; MISS=""
  for k in $(seq 1 "$LAUNCHED"); do
    if grep -q 'bytes from' "$WORK/mp_$k.txt" 2>/dev/null; then OKP=$((OKP+1)); else MISS="$MISS $k"; echo "$M" >> "$WORK/missmin_$k"; fi
  done
  LIST=$(tot); DIST=$(dist)
  RUN=$(docker ps -q --filter "name=^${PFX}" | wc -l)
  FR=$(free_mb); [ "$FR" -lt "$MINFREE" ] && MINFREE=$FR
  H=""; for n in "${NODES[@]}"; do H="$H$(node_health $n | cut -c1)"; done
  log "[$(now)] min=$M t=${EL}s listados=$LIST/$LAUNCHED ping_ok=$OKP/$LAUNCHED cont_up=$RUN reparto:$DIST salud=$H RAMlibre=${FR}MB"
  [ -n "$MISS" ] && log "   clientes sin respuesta de ping en min $M:$MISS"
  log "   stats: $(docker stats --no-stream --format '{{.Name}} {{.MemUsage}} cpu={{.CPUPerc}}' "${CTRL[@]}" | sed 's/cibersistema-//; s/ \/ [0-9.]*[A-Za-z]*//' | tr '\n' ';')"
  log "   $(clients_mem) | restarts: $(restarts | sed 's/cibersistema-//g')"
  if [ "$FR" -lt "$RAM_MIN_MB" ]; then
    log "!!! RAM libre ${FR} MB < ${RAM_MIN_MB}: ABORTO LIMPIO en min $M (t=${EL}s)"; ABORTED=1; break
  fi
  [ "$EL" -ge "$HOLD_S" ] && break
done
log "mantenimiento terminado: minutos=$M abortado=$ABORTED duracion_real=$(( $(date +%s) - T0 )) s ; RAM libre minima observada: ${MINFREE} MB"

# ---- cierre ----
log ""; log "######## EVALUACION FINAL $(now) ########"
rtt_phase fin
log "listados por nodos: $(tot) / $LAUNCHED ; reparto:$(dist)"
log "salud nodos: $(for n in "${NODES[@]}"; do echo -n "node$n=$(node_health $n) "; done)"
log "RestartCount/StartedAt inicial: $RESTARTS0"
log "RestartCount/StartedAt final:   $(restarts)"
log "contenedores cliente con restart de Docker: $(docker inspect -f '{{.Name}} {{.RestartCount}} {{.State.Status}}' $(docker ps -aq --filter "name=^${PFX}") 2>/dev/null | awk '$2>0||$3!="running"' | wc -l)"
RESTOVPN=""; NR=0
for k in $(seq 1 "$LAUNCHED"); do
  c=$(docker exec "${PFX}$k" grep -c -E 'SIGUSR1|Restart|SIGTERM|Connection reset|Inactivity' /tmp/ovpn.log 2>/dev/null); c=${c:-0}
  [ "${c:-0}" -gt 0 ] && { NR=$((NR+1)); RESTOVPN="$RESTOVPN $k"; }
done
log "clientes con reinicio/caida de openvpn en su log (SIGUSR1|Restart|SIGTERM|Connection reset|Inactivity): $NR :$RESTOVPN"
for k in $(echo $RESTOVPN | cut -d' ' -f1-3); do [ -n "$k" ] && { log "--- ultimas 15 lineas log ${PFX}$k ---"; docker exec "${PFX}$k" tail -n 15 /tmp/ovpn.log 2>&1 | raw; }; done
GOOD=0; BAD=""
for k in $(seq 1 "$LAUNCHED"); do
  if [ ! -s "$WORK/missmin_$k" ]; then GOOD=$((GOOD+1)); else BAD="$BAD $k(min:$(tr '\n' ',' < "$WORK/missmin_$k"))"; fi
done
log "CLIENTES OPERATIVOS DURANTE TODO EL PERIODO (ping OK en los $M controles): $GOOD / $N"
[ -n "$BAD" ] && { log "clientes con algun control fallido:$BAD"; for k in $(echo "$BAD" | tr ' ' '\n' | sed 's/(.*//' | grep . | head -3); do log "--- log ${PFX}$k ---"; docker inspect -f 'estado={{.State.Status}} desde={{.State.StartedAt}} oom={{.State.OOMKilled}}' "${PFX}$k" | raw; docker exec "${PFX}$k" tail -n 15 /tmp/ovpn.log 2>&1 | raw; done; }
log "logs HAProxy (eventos de servidor en la ventana):"; docker logs --since "$START_EPOCH" "$HAPROXY" 2>&1 | grep -i "Server openvpn_backend" | tail -n 6 | raw
log "RESUMEN: N=$N lanzados=$LAUNCHED tunel_inicial=$UPOK operativos_todo_periodo=$GOOD minutos=$M abortado=$ABORTED RAM_min=${MINFREE}MB"
log "RTT inicio: $(summ < "$WORK/rtt_inicio.txt") | perdida=${LOSS_inicio}%"
log "RTT fin:    $(summ < "$WORK/rtt_fin.txt") | perdida=${LOSS_fin}%"
log "Fin: $(now)"
