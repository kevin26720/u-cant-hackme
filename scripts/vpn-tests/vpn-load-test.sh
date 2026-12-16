#!/usr/bin/env bash
# =============================================================================
# vpn-load-test.sh - Prueba de carga del tunel VPN con conexiones concurrentes
# (actividad 15, RNF-06). Cluster: 3 nodos OpenVPN + HAProxy, ya levantados.
#
# Por escalon N: lanza N clientes OpenVPN (un contenedor por cliente, cada uno con
# su propio certificado/CN, limite de memoria y direccion IP propia en la red
# Docker), mide establecimiento del tunel, reparto por nodo, latencia (ping al
# lado servidor del tunel, todos los clientes a la vez), estabilidad durante un
# periodo de mantenimiento y consumo de los nodos/HAProxy; despues borra todos los
# clientes y espera a que la RAM libre se recupere antes del siguiente escalon.
# El escalon 1 hace de linea base ("sin carga").
#
# Un contenedor por cliente (y no varios procesos openvpn en un contenedor): el
# cluster usa HAProxy con "stick on src"; todos los procesos de un contenedor
# compartirian la IP de origen y caerian en un unico nodo, falseando el reparto.
#
# No modifica la PKI existente (copia el volumen a uno temporal) ni la configuracion
# del repositorio ni del cluster. No detiene ningun nodo.
#
# Uso: scripts/vpn-tests/vpn-load-test.sh [escalones...]   (defecto: 1 10 25 50)
# Variables: RAM_MIN_MB (1536), RAM_ABORT_MB (900), HOLD_S (120), PINGS (150),
#            CLIENT_MEM (48m), OUT (archivo de salida cruda)
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

if [ $# -gt 0 ]; then STEPS=("$@"); else STEPS=(1 10 25 50); fi
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
RAM_ABORT_MB="${RAM_ABORT_MB:-900}"
HOLD_S="${HOLD_S:-120}"
PINGS="${PINGS:-150}"
PING_INT="${PING_INT:-0.2}"
CLIENT_MEM="${CLIENT_MEM:-48m}"
CONNECT_TIMEOUT="${CONNECT_TIMEOUT:-150}"
BATCH=10

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-carga.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a2ld_pki"
PFX="a2ld-c"
NET="ctf_app_network"
HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)
CTRL=(cibersistema-openvpn-node1 cibersistema-openvpn-node2 cibersistema-openvpn-node3 "$HAPROXY")
WORK="$(mktemp -d)"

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

# ---- RAM ---------------------------------------------------------------------
free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  echo 0
}
ram_check() {  # pausa (hasta 5 min) bajo RAM_MIN_MB; devuelve 1 si no se recupera
  local tries=0 f
  while :; do
    f=$(free_mb)
    if [ "$f" -ge "$RAM_MIN_MB" ]; then log "[$(now)] RAM libre ${f} MB (>= ${RAM_MIN_MB}): OK ($1)"; return 0; fi
    log "[$(now)] RAM libre ${f} MB < ${RAM_MIN_MB}: PAUSA antes de '$1'"
    tries=$((tries+1)); [ $tries -gt 20 ] && { log "RAM no se recupera tras 5 min"; return 1; }
    sleep 15
  done
}

# ---- utilidades --------------------------------------------------------------
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null; }

stats_raw() {  # tabla cruda de docker stats de nodos + HAProxy
  docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}' "${CTRL[@]}" | raw
}
clients_mem() {  # suma de memoria (MiB) de los contenedores cliente + maximo individual
  docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' $(docker ps -q --filter "name=^${PFX}") 2>/dev/null | awk '
    function mib(s,  v,u){ v=s+0; u=s; gsub(/[0-9.]/,"",u);
      if(u=="KiB")return v/1024; if(u=="MiB")return v; if(u=="GiB")return v*1024; if(u=="B")return v/1048576; return v }
    { m=mib($2); s+=m; if(m>mx)mx=m; c+=$5+0; gsub(/%/,"",$NF); cpu+=$NF; n++ }
    END{ if(n) printf "clientes=%d memoria_total=%.1f MiB media=%.1f MiB max=%.1f MiB cpu_total=%.1f%%\n", n, s, s/n, mx, cpu; else print "sin clientes" }'
}
dockervm_mem() { docker run --rm --entrypoint sh --memory 16m "$IMAGE" -c 'true' >/dev/null 2>&1; }

node_count() {  # clientes de prueba listados en el status del nodo $1
  docker exec "cibersistema-openvpn-node$1" sh -c "grep -c '^CLIENT_LIST.$PFX' /run/openvpn-status.log" 2>/dev/null | tr -d '\r' || echo 0
}
total_count() { local t=0 n c; for n in "${NODES[@]}"; do c=$(node_count "$n"); t=$((t+${c:-0})); done; echo "$t"; }

dist_line() { local n out=""; for n in "${NODES[@]}"; do out="$out node$n=$(node_count "$n")"; done; echo "$out"; }

summ() {  # stdin: una cifra por linea -> n min p50 p95 p99 max media
  sort -n | awk '{v[NR]=$1; s+=$1} END{ if(!NR){print "n=0"; exit}
    p50=v[int((NR-1)*0.50)+1]; p95=v[int((NR-1)*0.95+0.999999)]; if(!p95)p95=v[NR]; p99=v[int((NR-1)*0.99+0.999999)]; if(!p99)p99=v[NR];
    printf "n=%d min=%.2f media=%.2f p50=%.2f p95=%.2f p99=%.2f max=%.2f", NR, v[1], s/NR, p50, p95, p99, v[NR] }'
}

# ---- preparacion -------------------------------------------------------------
MAXN=0; for s in "${STEPS[@]}"; do [ "$s" -gt "$MAXN" ] && MAXN=$s; done
log "=== vpn-load-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | $(docker info --format '{{.OperatingSystem}}, {{.NCPU}} CPU, {{.MemTotal}} bytes' 2>/dev/null)"
log "Imagen: $IMAGE ($(docker run --rm --entrypoint openvpn "$IMAGE" --version 2>/dev/null | head -1))"
log "Escalones: ${STEPS[*]} | HOLD_S=$HOLD_S PINGS=$PINGS (intervalo $PING_INT s) CLIENT_MEM=$CLIENT_MEM RAM_MIN_MB=$RAM_MIN_MB RAM_ABORT_MB=$RAM_ABORT_MB"
ram_check "preparacion" || exit 2
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | raw
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
HAIP=$(docker inspect -f '{{(index .NetworkSettings.Networks "'$NET'").IPAddress}}' "$HAPROXY")
log "IP de HAProxy en $NET: $HAIP"
log "Limites de memoria de los nodos: $(docker inspect -f '{{.Name}}={{.HostConfig.Memory}}' ${CTRL[@]} | tr '\n' ' ')"
log "RestartCount inicial: $(docker inspect -f '{{.Name}}={{.RestartCount}}/{{.State.StartedAt}}' ${CTRL[@]} | tr '\n' ' ')"

log "--- PKI temporal (copia de $SRC_VOL; la original no se modifica) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
log "emitiendo $MAXN certificados de cliente (CN ${PFX}1..${PFX}${MAXN}) en el volumen temporal..."
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $MAXN); do /usr/share/easy-rsa/easyrsa build-client-full ${PFX}\$i nopass >/dev/null 2>&1 || echo FALLO \$i; done
ls /pki/issued | grep -c '^${PFX}'" 2>&1 | raw
# Perfil equivalente al de backend/internal/vpn/vpn.go (OvpnConfig); un perfil por cliente
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $MAXN); do cat > /pki/c\$i.ovpn <<EOF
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

start_client() {  # $1 = indice
  docker run -d --name "${PFX}$1" --network "$NET" --memory "$CLIENT_MEM" --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  s=$(cut -d" " -f1 /proc/uptime)
  openvpn --config /pki/c'"$1"'.ovpn --log /tmp/ovpn.log &
  while :; do
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then e=$(cut -d" " -f1 /proc/uptime); echo "$s $e $ip" > /tmp/up; break; fi
    sleep 0.2
  done
  while :; do sleep 3600; done' >/dev/null
}

declare -a RESULTS
BASE_P95=""
ABORT_ALL=0
for N in "${STEPS[@]}"; do
  [ "$ABORT_ALL" = 1 ] && { log "Escalon $N omitido: la prueba se detuvo antes"; RESULTS+=("N=$N|NO EJECUTADO (prueba detenida antes)"); continue; }
  log ""; log "######## ESCALON N=$N  $(now) ########"
  if ! ram_check "inicio escalon $N"; then
    log "ESCALON $N NO VIABLE: RAM no se recupera; se detiene la prueba"; ABORT_ALL=1
    RESULTS+=("N=$N|NO VIABLE (RAM)"); continue
  fi
  log "--- docker stats ANTES ---"; stats_raw
  FREE_BEFORE=$(free_mb)

  log "--- lanzando $N clientes (lotes de $BATCH) ---"
  T_L0=$(date +%s); LAUNCHED=0; LIMITED=0
  i=1
  while [ "$i" -le "$N" ]; do
    j=$i
    while [ "$j" -lt $((i+BATCH)) ] && [ "$j" -le "$N" ]; do start_client "$j" & j=$((j+1)); done
    wait
    LAUNCHED=$((j-1)); i=$j
    F=$(free_mb)
    if [ "$F" -lt "$RAM_ABORT_MB" ]; then
      log "RAM libre ${F} MB < ${RAM_ABORT_MB} (limite duro) tras lanzar $LAUNCHED clientes: se detiene el lanzamiento"
      LIMITED=1; break
    fi
  done
  log "lanzados: $LAUNCHED de $N en $(( $(date +%s) - T_L0 )) s ; RAM libre: $(free_mb) MB"

  # esperar a que los nodos listen a todos (status se refresca cada 5 s)
  W=0; TOT=0
  while [ "$W" -lt "$CONNECT_TIMEOUT" ]; do
    TOT=$(total_count); [ "$TOT" -ge "$LAUNCHED" ] && break
    sleep 5; W=$((W+5))
  done
  log "tras ${W} s de espera: clientes listados por los nodos = $TOT / $LAUNCHED ; reparto:$(dist_line)"
  sleep 6

  # tiempos de establecimiento y estado por cliente
  : > "$WORK/up.txt"
  for k in $(seq 1 "$LAUNCHED"); do
    ( r=$(docker exec "${PFX}$k" cat /tmp/up 2>/dev/null | tr -d '\r'); echo "$k $r" >> "$WORK/up.txt" ) &
    [ $((k % 10)) -eq 0 ] && wait
  done; wait
  UPOK=$(awk 'NF==4' "$WORK/up.txt" | wc -l)
  awk 'NF==4{printf "%.2f\n", $3-$2}' "$WORK/up.txt" | sort -n > "$WORK/uptimes.txt"
  log "clientes con tunel establecido (tun0 con IP): $UPOK / $N (lanzados $LAUNCHED)"
  log "tiempo de establecimiento (s, desde el arranque de openvpn en el cliente hasta tun0 con IP): $(summ < "$WORK/uptimes.txt")"
  FAILED=$(awk 'NF!=4{print $1}' "$WORK/up.txt" | sort -n | tr '\n' ' ')
  if [ -n "$FAILED" ]; then
    log "clientes SIN tunel: $FAILED"
    for k in $(echo "$FAILED" | cut -d' ' -f1-3); do log "--- log de ${PFX}$k (ultimas 6 lineas) ---"; docker exec "${PFX}$k" tail -n 6 /tmp/ovpn.log 2>&1 | raw; done
  fi
  log "reparto de clientes de prueba por nodo (status log):$(dist_line)"
  log "--- docker stats DURANTE (tunel establecido, sin trafico) ---"; stats_raw
  log "clientes: $(clients_mem)"
  log "RAM libre del host con $UPOK tuneles: $(free_mb) MB (antes de lanzar: ${FREE_BEFORE} MB)"

  # latencia: ping a la IP del lado servidor del tunel, todos a la vez
  log "--- latencia por el tunel: $PINGS pings (intervalo $PING_INT s) desde $UPOK clientes a la vez ---"
  rm -f "$WORK"/pt_*.txt "$WORK"/pe_*.txt
  for k in $(seq 1 "$LAUNCHED"); do
    docker exec "${PFX}$k" sh -c 'ip=$(ip -4 -o addr show tun0 | awk "{print \$4}" | cut -d/ -f1); [ -n "$ip" ] && ping -c '"$PINGS"' -i '"$PING_INT"' -W 2 "${ip%.*}.1"' > "$WORK/pt_$k.txt" 2>&1 &
    [ $((k % 25)) -eq 0 ] && sleep 0.5
  done
  sleep 3; log "--- docker stats DURANTE (con trafico de ping) ---"; stats_raw; log "clientes: $(clients_mem)"
  wait
  cat "$WORK"/pt_*.txt | grep -o 'time=[0-9.]*' | cut -d= -f2 > "$WORK/rtt_t.txt"
  SENT=$(cat "$WORK"/pt_*.txt | grep -c 'bytes from')
  EXPECT=$((UPOK*PINGS))
  LOSS=$(cat "$WORK"/pt_*.txt | grep -o '[0-9]*% packet loss' | awk '{gsub(/%.*/,"",$1); s+=$1; n++} END{ if(n) printf "%.1f", s/n; else print "NA"}')
  log "RTT por tunel (ms), todas las muestras: $(summ < "$WORK/rtt_t.txt")"
  log "respuestas recibidas: $SENT de $EXPECT esperadas ; perdida media por cliente: ${LOSS}%"
  P95_T=$(summ < "$WORK/rtt_t.txt" | sed -n 's/.*p95=\([0-9.]*\).*/\1/p')
  MED_T=$(summ < "$WORK/rtt_t.txt" | sed -n 's/.*media=\([0-9.]*\).*/\1/p')
  for k in 1 2 3; do [ -f "$WORK/pt_$k.txt" ] && { echo -n "ejemplo cliente $k: "; tail -n 2 "$WORK/pt_$k.txt" | tr '\n' ' '; echo; } | raw; done

  # referencia sin tunel: ping desde la misma interfaz eth0 a HAProxy, todos a la vez
  log "--- referencia SIN tunel: ping desde cada cliente a HAProxy ($HAIP) por eth0, a la vez ---"
  for k in $(seq 1 "$LAUNCHED"); do
    docker exec "${PFX}$k" ping -c "$PINGS" -i "$PING_INT" -W 2 "$HAIP" > "$WORK/pe_$k.txt" 2>&1 &
    [ $((k % 25)) -eq 0 ] && sleep 0.5
  done; wait
  cat "$WORK"/pe_*.txt | grep -o 'time=[0-9.]*' | cut -d= -f2 > "$WORK/rtt_e.txt"
  log "RTT eth0->HAProxy (ms): $(summ < "$WORK/rtt_e.txt")"
  P95_E=$(summ < "$WORK/rtt_e.txt" | sed -n 's/.*p95=\([0-9.]*\).*/\1/p')
  if [ "$N" = "${STEPS[0]}" ] && [ -z "$BASE_P95" ]; then BASE_P95="$P95_T"; BASE_MED="$MED_T"; log "(este escalon es la linea base de latencia: p95=${BASE_P95} ms)"; fi
  if [ -n "$BASE_P95" ] && [ -n "$P95_T" ]; then
    DELTA=$(awk -v a="$P95_T" -v b="$BASE_P95" 'BEGIN{printf "%.2f", a-b}')
    log "p95 del escalon - p95 de la linea base (N=${STEPS[0]}) = ${DELTA} ms (umbral propuesto 50 ms)"
  else DELTA="NA"; fi

  # mantenimiento
  log "--- mantenimiento $HOLD_S s ---"
  sleep "$HOLD_S"
  TOT2=$(total_count)
  log "tras el mantenimiento: clientes listados = $TOT2 / $UPOK ; reparto:$(dist_line)"
  RESTARTS=0; for k in $(seq 1 "$LAUNCHED"); do :; done
  log "clientes que reiniciaron openvpn (SIGUSR1/Restart en su log): $(for k in $(seq 1 "$LAUNCHED"); do docker exec "${PFX}$k" grep -c -E 'SIGUSR1|Restart' /tmp/ovpn.log 2>/dev/null; done | awk '$1>0{n++} END{print n+0}')"
  log "--- docker stats FIN DEL MANTENIMIENTO ---"; stats_raw; log "clientes: $(clients_mem)"
  log "estado nodos: $(for n in "${NODES[@]}"; do echo -n "node$n=$(node_health $n) "; done) ; RestartCount/StartedAt: $(docker inspect -f '{{.Name}}={{.RestartCount}}/{{.State.StartedAt}}' ${CTRL[@]} | tr '\n' ' ')"
  log "logs HAProxy (ultimas lineas de servidor):"; docker logs --since 10m "$HAPROXY" 2>&1 | grep -i "Server openvpn_backend" | tail -n 4 | raw
  DIST_FINAL=$(dist_line)
  CL_MEM=$(clients_mem)

  # desmontaje
  log "--- desmontaje ---"
  ids=$(docker ps -aq --filter "name=^${PFX}")
  [ -n "$ids" ] && docker rm -f $ids >/dev/null 2>&1
  log "clientes restantes: $(docker ps -aq --filter "name=^${PFX}" | wc -l)"
  W=0; while [ "$W" -lt 120 ] && [ "$(total_count)" -gt 0 ]; do sleep 5; W=$((W+5)); done
  log "clientes listados por los nodos tras desconectar: $(total_count) (espera ${W} s)"
  log "--- docker stats DESPUES ---"; stats_raw
  RECOVERED="si"
  ram_check "recuperacion tras escalon $N" || RECOVERED="NO"
  log "RAM libre tras el escalon: $(free_mb) MB (antes: ${FREE_BEFORE} MB)"

  RESULTS+=("N=$N|lanzados=$LAUNCHED tunel=$UPOK/$N conectado_tras=${W}s|reparto:${DIST_FINAL}|establecimiento: $(summ < "$WORK/uptimes.txt")|RTT tunel: $(summ < "$WORK/rtt_t.txt")|RTT eth0: $(summ < "$WORK/rtt_e.txt")|delta_p95=${DELTA}ms|perdida=${LOSS}%|tras_hold=$TOT2|${CL_MEM}|RAM_recuperada=$RECOVERED")
  [ "$LIMITED" = 1 ] && { log "Escalon limitado por RAM; no se continua con escalones mayores"; ABORT_ALL=1; }
  [ "$RECOVERED" = "NO" ] && ABORT_ALL=1
  [ "$UPOK" -lt "$N" ] && { log "no todos los clientes conectaron en el escalon $N; no se fuerzan escalones mayores"; ABORT_ALL=1; }
done

log ""; log "================ RESUMEN ================"
for r in "${RESULTS[@]}"; do log "$r"; log ""; done
log "Umbral RNF-06 criterio 2: p95 RTT <= linea base + 50 ms (propuesto como referencia local)"
log "Fin: $(now)"
