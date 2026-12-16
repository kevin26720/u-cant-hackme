#!/usr/bin/env bash
# =============================================================================
# vpn-fault-isolation-test.sh - RNF-03 criterio 1 ("sin afectar a otros") y casos C5:
# caida BRUSCA de un nodo y perdida SILENCIOSA de red.
#
# Se conectan NCLI clientes de prueba (PKI temporal, copia del volumen real) y cada uno registra un ping cada 0,3 s
# hacia el servidor de su tunel. Todos comparten el reloj de la VM de Docker (/proc/uptime), asi que los tiempos
# de unos y otros son comparables.
#
# F1  muerte brusca de un nodo (kill -9 del PID real desde el host; NO docker stop/kill, que desactivan el reinicio)
#     F1a  Docker reinicia el nodo y vuelve a estar healthy (<= THRESHOLD_S)
#     F1b  los clientes del nodo caido recuperan el tunel (<= THRESHOLD_S desde la muerte)
#     F1c  los clientes de los OTROS nodos no pierden ni una muestra durante la ventana de observacion
#     F1d  control: los clientes del nodo caido SI pierden muestras (la medicion es capaz de ver un fallo)
# F2  perdida silenciosa de red de un cliente durante SILENT_S (> ping-restart 120 s del servidor): DROP de todo el
#     trafico TCP del 1194 en el contenedor del cliente, sin cerrar la conexion
#     F2a  durante el corte el cliente pierde el tunel (control)
#     F2b  el cliente lo detecta por si mismo (ping-restart / inactividad en su log)
#     F2c  restablecida la red, el tunel vuelve en <= THRESHOLD_S
#     F2d  los demas clientes no pierden muestras durante todo el episodio
#     F2e  el CN queda listado una sola vez en el cluster (sin sesion fantasma)
# Mutacion: MUTATE=1 mata HAProxy en F1 en vez de un nodo; F1c debe fallar (afecta a todos).
# Siempre restaura nodos y HAProxy y borra clientes y volumenes temporales (trap). No toca la PKI real.
# Uso: scripts/vpn-tests/vpn-fault-isolation-test.sh      Variables: NCLI (6), THRESHOLD_S (60), SILENT_S (150), OUT, MUTATE
# Codigo de salida: 0 si no hay FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

NCLI="${NCLI:-6}"
THRESHOLD_S="${THRESHOLD_S:-60}"
SILENT_S="${SILENT_S:-150}"
OBS_S="${OBS_S:-90}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
MUTATE="${MUTATE:-0}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-fallos-aislados.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a5ft_pki"
PFX="a5ft-c"
NET="ctf_app_network"
HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
T_START=$(date +%s)

cleanup() {
  log "[$(now)] LIMPIEZA"
  for n in "${NODES[@]}"; do
    [ "$(docker inspect -f '{{.State.Running}}' cibersistema-openvpn-node$n 2>/dev/null)" = "true" ] || docker start cibersistema-openvpn-node$n >/dev/null 2>&1
  done
  [ "$(docker inspect -f '{{.State.Running}}' $HAPROXY 2>/dev/null)" = "true" ] || docker start "$HAPROXY" >/dev/null 2>&1
  for i in $(seq 1 "$NCLI"); do docker rm -f "$PFX$i" >/dev/null 2>&1; done
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (clientes $PFX* y volumen de prueba eliminados)"
}
trap cleanup EXIT

free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999
}
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
cx() { local c="$1"; shift; docker exec "$PFX$c" "$@"; }
up() { cx 1 cut -d' ' -f1 /proc/uptime | tr -d '\r'; }       # reloj comun (kernel de la VM)
serving_node() {  # $1 = indice de cliente -> numero de nodo que lo lista
  local n
  for n in "${NODES[@]}"; do
    docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$PFX$1[^0-9]" /run/openvpn-status.log 2>/dev/null && { echo "$n"; return 0; }
  done
  return 1
}
count_sessions() {  # $1 = indice -> cuantas veces esta listado en todo el cluster
  local n c=0
  for n in "${NODES[@]}"; do
    docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$PFX$1[^0-9]" /run/openvpn-status.log 2>/dev/null && c=$((c+1))
  done
  echo "$c"
}
last_ok() { cx "$1" tail -n 1 /tmp/mon.log 2>/dev/null | tr -d '\r' | grep -q " OK "; }
wait_all_ok() {  # $1 = timeout en s
  local t=0 i okc
  while [ "$t" -lt "$1" ]; do
    okc=0; for i in $(seq 1 "$NCLI"); do last_ok "$i" && okc=$((okc+1)); done
    [ "$okc" -eq "$NCLI" ] && return 0
    sleep 3; t=$((t+3))
  done
  return 1
}
fails_in() {  # $1 cliente, $2 desde, $3 hasta -> muestras sin OK en la ventana
  cx "$1" cat /tmp/mon.log | awk -v a="$2" -v b="$3" '$1>a && $1<=b && $2!="OK"{n++} END{print n+0}'
}
recover_of() {  # $1 cliente, $2 t0 -> "tfail trec" (primer fallo tras t0 y primer OK posterior)
  cx "$1" cat /tmp/mon.log 2>/dev/null | awk -v t0="$2" '$1>t0 && !f && $2!="OK"{f=$1} f && $2=="OK" && $1>f {print f, $1; exit}'
}

log "=== vpn-fault-isolation-test.sh (RNF-03.1 sin afectar a otros; C5)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | NCLI=$NCLI THRESHOLD_S=$THRESHOLD_S SILENT_S=$SILENT_S OBS_S=$OBS_S MUTATE=$MUTATE"
F=$(free_mb); log "RAM libre ${F} MB (minimo ${RAM_MIN_MB})"
[ "$F" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente; abortando"; exit 2; }
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done

log "--- PKI temporal (copia de $SRC_VOL; la real no se modifica) y $NCLI clientes ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
for i in $(seq 1 "$NCLI"); do
  docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$PFX$i" nopass >/dev/null 2>&1
  docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/c$i.ovpn <<EOF
client
dev tun
proto tcp
remote $HAPROXY 1194
resolv-retry infinite
connect-retry 1 5
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
tls-cipher TLS-ECDHE-RSA-WITH-AES-256-GCM-SHA384:TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384:TLS-DHE-RSA-WITH-AES-256-GCM-SHA384
verb 3
ca /pki/ca.crt
cert /pki/issued/$PFX$i.crt
key /pki/private/$PFX$i.key
tls-crypt /pki/tls-crypt.key
EOF"
  docker run -d --name "$PFX$i" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c "
    openvpn --config /pki/c$i.ovpn --log /tmp/ovpn.log &
    while :; do
      u=\$(cut -d' ' -f1 /proc/uptime)
      ip=\$(ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1)
      if [ -n \"\$ip\" ]; then
        if ping -c1 -W1 \"\${ip%.*}.1\" >/dev/null 2>&1; then echo \"\$u OK \$ip\"; else echo \"\$u FAIL \$ip\"; fi
      else echo \"\$u NOTUN -\"; sleep 0.5; fi
      sleep 0.3
    done >> /tmp/mon.log" >/dev/null
done
if ! wait_all_ok 150; then log "No todos los clientes conectaron en 150 s"; for i in $(seq 1 "$NCLI"); do log "c$i: $(cx $i tail -n 1 /tmp/mon.log 2>/dev/null)"; done; exit 1; fi
sleep 8
declare -a NODE_OF
for i in $(seq 1 "$NCLI"); do NODE_OF[$i]=$(serving_node "$i"); done
log "Reparto: $(for i in $(seq 1 "$NCLI"); do printf 'c%s=node%s ' "$i" "${NODE_OF[$i]}"; done)"

# ---------------------------- F1 ----------------------------------------------
VICTIM="${NODE_OF[1]}"
VICTIMS=(); OTHERS=()
for i in $(seq 1 "$NCLI"); do if [ "${NODE_OF[$i]}" = "$VICTIM" ]; then VICTIMS+=("$i"); else OTHERS+=("$i"); fi; done
log ""; log "######## F1 - muerte brusca de node$VICTIM (clientes afectados: ${VICTIMS[*]}; otros: ${OTHERS[*]})  $(now) ########"
if [ "${#OTHERS[@]}" -lt 1 ]; then bad "F0" "todos los clientes cayeron en el mismo nodo; la prueba no puede medir el efecto sobre otros"; exit 1; fi
ok "F0" "reparto utilizable: ${#VICTIMS[@]} clientes en node$VICTIM y ${#OTHERS[@]} en otros nodos"

if [ "$MUTATE" = "1" ]; then TARGET="$HAPROXY"; log "MUTACION: se mata HAProxy en vez de node$VICTIM"; else TARGET="cibersistema-openvpn-node$VICTIM"; fi
RC0=$(docker inspect -f '{{.RestartCount}}' "$TARGET" | tr -d '\r'); TPID=$(docker inspect -f '{{.State.Pid}}' "$TARGET" | tr -d '\r'); TIMG=$(docker inspect -f '{{.Config.Image}}' "$TARGET" | tr -d '\r')
T0=$(up); TK=$(date +%s.%N)
log "[t0 uptime=$T0] kill -9 del PID $TPID de $TARGET (RestartCount=$RC0)"
docker run --rm --pid=host --privileged --user root --entrypoint sh "$TIMG" -c "kill -9 $TPID" | raw
AUTO=""
for k in $(seq 1 240); do
  RC=$(docker inspect -f '{{.RestartCount}}' "$TARGET" 2>/dev/null | tr -d '\r'); RC="${RC:-$RC0}"
  if [ "$RC" -gt "$RC0" ] && [ "$(docker inspect -f '{{.State.Running}}' "$TARGET" 2>/dev/null | tr -d '\r')" = "true" ]; then
    if [ "$MUTATE" = "1" ] || [ "$(node_health "$VICTIM")" = "healthy" ]; then AUTO=$(awk -v a="$TK" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'); break; fi
  fi
  sleep 0.5
done
if [ -n "$AUTO" ] && awk -v x="$AUTO" -v t="$THRESHOLD_S" 'BEGIN{exit !(x<=t)}'; then ok "F1a" "$TARGET reiniciado por Docker y listo en ${AUTO}s (<= ${THRESHOLD_S}s)"; else bad "F1a" "$TARGET no volvio solo en ${THRESHOLD_S}s (medido: ${AUTO:-NA})"; fi

# esperar a que todos los afectados recuperen o se agote la ventana
SEEN=""; END=$(awk -v a="$T0" -v b="$OBS_S" 'BEGIN{printf "%.2f", a+b}')
while :; do
  NOWU=$(up); awk -v n="$NOWU" -v e="$END" 'BEGIN{exit !(n>=e)}' && break
  sleep 3
done
MAXREC=0; ALLREC=1; AFF=("${VICTIMS[@]}"); [ "$MUTATE" = "1" ] && AFF=($(seq 1 "$NCLI"))
for i in "${AFF[@]}"; do
  R=$(recover_of "$i" "$T0")
  if [ -z "$R" ]; then log "c$i: sin fallo+recuperacion dentro de la ventana"; ALLREC=0; continue; fi
  TF=${R% *}; TR=${R#* }; D=$(awk -v a="$T0" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
  log "c$i (afectado): primer fallo ${TF}, recuperado ${TR} => ${D}s desde la muerte"
  awk -v x="$D" -v m="$MAXREC" 'BEGIN{exit !(x>m)}' && MAXREC=$D
done
if [ "$ALLREC" -eq 1 ] && awk -v x="$MAXREC" -v t="$THRESHOLD_S" 'BEGIN{exit !(x<=t)}'; then ok "F1b" "todos los afectados recuperan el tunel; el mayor tardo ${MAXREC}s (<= ${THRESHOLD_S}s)"; else bad "F1b" "algun afectado no recupero en ${THRESHOLD_S}s (mayor: ${MAXREC}s; recuperados todos: $ALLREC)"; fi

OTH_FAIL=0
for i in "${OTHERS[@]}"; do n=$(fails_in "$i" "$T0" "$END"); log "c$i (otro nodo, node${NODE_OF[$i]}): muestras sin OK en la ventana de ${OBS_S}s = $n"; OTH_FAIL=$((OTH_FAIL+n)); done
if [ "$OTH_FAIL" -eq 0 ]; then ok "F1c" "los clientes de otros nodos no perdieron ninguna muestra durante ${OBS_S}s"; else bad "F1c" "los clientes de otros nodos perdieron $OTH_FAIL muestras"; fi
VIC_FAIL=0; for i in "${VICTIMS[@]}"; do n=$(fails_in "$i" "$T0" "$END"); VIC_FAIL=$((VIC_FAIL+n)); done
if [ "$VIC_FAIL" -gt 0 ]; then ok "F1d" "control: los clientes del nodo caido SI registraron fallos ($VIC_FAIL muestras): la medicion detecta una caida"; else bad "F1d" "control: ningun fallo registrado en los clientes del nodo caido; la medicion no habria visto la caida"; fi

if ! wait_all_ok 120; then log "aviso: no todos los clientes volvieron a OK tras F1"; fi
for n in "${NODES[@]}"; do for k in $(seq 1 30); do [ "$(node_health "$n")" = "healthy" ] && break; sleep 2; done; done
sleep 20

# ---------------------------- F2 ----------------------------------------------
if [ "$MUTATE" = "1" ]; then log ""; log "(mutacion: se omite F2)"; else
SC=$NCLI
for i in $(seq 1 "$NCLI"); do NODE_OF[$i]=$(serving_node "$i"); done
log ""; log "######## F2 - perdida silenciosa de red de c$SC durante ${SILENT_S}s (> ping-restart 120)  $(now) ########"
if ! last_ok "$SC"; then bad "F2" "c$SC no estaba conectado al empezar"; else
S0=$(up); log "[t=$S0] iptables DROP (entrada y salida) tcp/1194 en c$SC"
cx "$SC" iptables -I OUTPUT -p tcp --dport 1194 -j DROP; cx "$SC" iptables -I INPUT -p tcp --sport 1194 -j DROP
sleep "$SILENT_S"
S1=$(up); log "[t=$S1] se restablece la red de c$SC"
cx "$SC" iptables -D OUTPUT -p tcp --dport 1194 -j DROP; cx "$SC" iptables -D INPUT -p tcp --sport 1194 -j DROP
CUTF=$(fails_in "$SC" "$S0" "$S1")
if [ "$CUTF" -gt 0 ]; then ok "F2a" "control: durante el corte c$SC perdio el tunel ($CUTF muestras sin OK)"; else bad "F2a" "control: c$SC no registro fallos durante el corte; el corte no tuvo efecto"; fi
REC=""; for k in $(seq 1 60); do REC=$(cx "$SC" cat /tmp/mon.log | awk -v t="$S1" '$1>t && $2=="OK"{print $1; exit}'); [ -n "$REC" ] && break; sleep 2; done
if [ -n "$REC" ]; then D=$(awk -v a="$S1" -v b="$REC" 'BEGIN{printf "%.1f", b-a}'); else D=NA; fi
if [ -n "$REC" ] && awk -v x="$D" -v t="$THRESHOLD_S" 'BEGIN{exit !(x<=t)}'; then ok "F2c" "restablecida la red, el tunel de c$SC volvio en ${D}s (<= ${THRESHOLD_S}s)"; else bad "F2c" "el tunel de c$SC no volvio en ${THRESHOLD_S}s tras restablecer la red (medido: $D)"; fi
DET=$(cx "$SC" grep -c -E "Inactivity timeout|ping-restart|Connection reset|SIGUSR1" /tmp/ovpn.log | tr -d '\r')
cx "$SC" grep -E "Inactivity timeout|ping-restart|Connection reset|SIGUSR1" /tmp/ovpn.log | tail -n 3 | raw
if [ "${DET:-0}" -ge 1 ]; then ok "F2b" "c$SC detecto la perdida por si mismo (lineas de inactividad/reinicio en su log: $DET)"; else bad "F2b" "no hay rastro en el log de c$SC de que detectara la perdida"; fi
O2=0; for i in $(seq 1 $((NCLI-1))); do n=$(fails_in "$i" "$S0" "$(up)"); O2=$((O2+n)); done
if [ "$O2" -eq 0 ]; then ok "F2d" "los demas clientes no perdieron ninguna muestra durante todo el episodio"; else bad "F2d" "los demas clientes perdieron $O2 muestras durante el episodio"; fi
sleep 10; SC_COUNT=$(count_sessions "$SC")
if [ "$SC_COUNT" -eq 1 ]; then ok "F2e" "c$SC aparece una sola vez en el cluster (sin sesion fantasma)"; else bad "F2e" "c$SC aparece $SC_COUNT veces en los nodos"; fi
fi
fi

log ""
DUR=$(( $(date +%s) - T_START ))
log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=${DUR} s ==="
for n in "${NODES[@]}"; do log "node$n: $(node_health "$n"), RestartCount=$(docker inspect -f '{{.RestartCount}}' cibersistema-openvpn-node$n | tr -d '\r')"; done
[ "$FAIL" -eq 0 ]
