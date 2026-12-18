#!/usr/bin/env bash
# =============================================================================
# vpn-load-fault-test.sh - CAIDA DE UN NODO CON 100 TUNELES ACTIVOS (RNF-03.1 a escala, reconexion masiva, RNF-06).
# Hasta ahora la caida de un nodo se probo con 1 a 6 clientes. Aqui hay N (100) tuneles activos repartidos por los 3
# nodos; se DETIENE el nodo con mas clientes (docker stop, queda caido hasta medir) y se mide:
#   F0  los N clientes estan operativos antes del fallo (reparto por nodo)
#   F1  los clientes de los OTROS nodos no pierden ni una muestra de ping (RNF-03.1 «sin afectar a otros»)
#   F2  los clientes del nodo caido (reconexion masiva simultanea) recuperan el tunel; se informa el reparto de tiempos y
#       se exige que TODOS lo recuperen y que el peor caso sea <= THRESHOLD_S (60 s, criterio de RNF-03.1)
#   F3  EXTRA clientes NUEVOS se conectan a los 10 s del fallo, con la masa reconectando: todos obtienen tunel
#   F4  los nodos que no se detuvieron no se reiniciaron; al final los N+EXTRA clientes se reparten entre los 2 nodos vivos
# Cada cliente lleva su propio monitor (ping a x.x.x.1 cada ~1 s con la hora del VM de Docker); al final se lee en lotes
# de 10 (no 100 docker exec a la vez). Antes de cada lote se espera a que haya RAM libre (RAM_MIN_MB): la prueba se pausa
# en lugar de colapsar el equipo. No modifica la PKI real (volumen temporal) ni el resto del cluster. El trap borra los
# clientes y vuelve a arrancar el nodo detenido.
# Variables: N (100), EXTRA (5), THRESHOLD_S (60), RAM_MIN_MB (2200), CLIENT_MEM (48m), OUT, MODE (stop|kill)
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
N="${N:-100}"; EXTRA="${EXTRA:-5}"; THRESHOLD_S="${THRESHOLD_S:-60}"
RAM_MIN_MB="${RAM_MIN_MB:-2200}"; CLIENT_MEM="${CLIENT_MEM:-48m}"; BATCH=10; MODE="${MODE:-stop}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-caida-nodo-bajo-carga.txt}"
IMAGE="openvpn-hardened:latest"; SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a12lf_pki"; PFX="a12lf-c"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"; NODES=(1 2 3)
TOTAL=$((N+EXTRA)); WORK="$(mktemp -d)"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
T_START=$(date +%s); VICTIM=""
free_mb() { local kb; kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n '); [[ "$kb" =~ ^[0-9]+$ ]] && echo $((kb/1024)) || echo 0; }
RAM_MIN_SEEN=999999; RAM_WAITS=0
ram_wait() {  # espera (hasta 10 min) a que haya RAM libre; registra el minimo visto
  local f t=0
  while :; do
    f=$(free_mb); [ "$f" -lt "$RAM_MIN_SEEN" ] && RAM_MIN_SEEN=$f
    [ "$f" -ge "$RAM_MIN_MB" ] && return 0
    RAM_WAITS=$((RAM_WAITS+1)); log "   [RAM] libre ${f} MB < ${RAM_MIN_MB}: pausa antes de '$1'"
    t=$((t+1)); [ "$t" -gt 60 ] && { log "RAM insuficiente tras 10 min; abortando"; exit 2; }; sleep 10
  done
}
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
restarts() { for n in "${NODES[@]}"; do docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r'; done | tr '\n' ','; }
node_cns() { docker exec "cibersistema-openvpn-node$1" sh -c "grep '^CLIENT_LIST.$PFX' /run/openvpn-status.log | tr '\\t' ',' | cut -d, -f2" 2>/dev/null | tr -d '\r' | sort -u; }
node_count() { node_cns "$1" | grep -c . ; }
cleanup() {
  log "[$(now)] LIMPIEZA"
  local ids; ids=$(docker ps -aq --filter "name=^${PFX}" 2>/dev/null); [ -n "$ids" ] && docker rm -f $ids >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  for n in "${NODES[@]}"; do [ "$(docker inspect -f '{{.State.Running}}' cibersistema-openvpn-node$n 2>/dev/null | tr -d '\r')" = "true" ] || { docker start cibersistema-openvpn-node$n >/dev/null 2>&1; log "limpieza: node$n arrancado"; }; done
  rm -rf "$WORK"; log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

log "=== vpn-load-fault-test.sh (caida de un nodo con $N tuneles activos)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r') | imagen $IMAGE ($(docker run --rm --entrypoint openvpn $IMAGE --version 2>/dev/null | head -1 | cut -c1-24)) | N=$N EXTRA=$EXTRA MODE=$MODE THRESHOLD_S=$THRESHOLD_S RAM_MIN_MB=$RAM_MIN_MB"
ram_wait "preparacion"; log "RAM libre inicial: $(free_mb) MB"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
RC0=$(restarts)

log "--- PKI temporal ($TOTAL certificados de cliente) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $TOTAL); do /usr/share/easy-rsa/easyrsa build-client-full ${PFX}\$i nopass >/dev/null 2>&1 || echo FALLO \$i; done
ls /pki/issued | grep -c '^${PFX}'" 2>&1 | tee -a "$OUT"
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "
for i in \$(seq 1 $TOTAL); do cat > /pki/c\$i.ovpn <<EOF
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
cert /pki/issued/${PFX}\$i.crt
key /pki/private/${PFX}\$i.key
tls-crypt /pki/tls-crypt.key
EOF
done"

start_client() {  # monitor: "epoch OK|FAIL|NOTUN ip" cada ~1 s en /tmp/mon.log (hora del VM)
  docker run -d --name "${PFX}$1" --network "$NET" --memory "$CLIENT_MEM" --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  openvpn --config /pki/c'"$1"'.ovpn --log /tmp/ovpn.log &
  while :; do
    t=$(date +%s)
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then
      if ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1; then echo "$t OK $ip"; else echo "$t FAIL $ip"; fi
    else echo "$t NOTUN -"; fi
    sleep 1
  done >> /tmp/mon.log' >/dev/null
}
launch() {  # launch <desde> <hasta> en lotes de BATCH, con espera de RAM
  local i=$1 j
  while [ "$i" -le "$2" ]; do
    ram_wait "lote desde cliente $i"
    j=$i; while [ "$j" -lt $((i+BATCH)) ] && [ "$j" -le "$2" ]; do start_client "$j" & j=$((j+1)); done; wait; i=$j
  done
}
tot_connected() { local t=0 n c; for n in "${NODES[@]}"; do [ "$(docker inspect -f '{{.State.Running}}' cibersistema-openvpn-node$n | tr -d '\r')" = "true" ] || continue; c=$(node_count "$n"); t=$((t+${c:-0})); done; echo "$t"; }
dist() { local n o=""; for n in "${NODES[@]}"; do o="$o node$n=$([ "$(docker inspect -f '{{.State.Running}}' cibersistema-openvpn-node$n | tr -d '\r')" = true ] && node_count "$n" || echo caido)"; done; echo "$o"; }

log ""; log "######## F0 - lanzamiento de $N clientes  $(now) ########"
launch 1 "$N"
W=0; while [ "$W" -lt 240 ]; do [ "$(tot_connected)" -ge "$N" ] && break; sleep 5; W=$((W+5)); done
sleep 10
CONN=$(tot_connected); log "tras ${W} s: $CONN / $N conectados;$(dist)"
[ "$CONN" -ge "$N" ] && ok "F0" "los $N clientes estan conectados antes del fallo;$(dist)" || { bad "F0" "solo $CONN de $N conectados"; exit 1; }
# nodo con mas clientes
VICTIM=1; VC=0; for n in "${NODES[@]}"; do c=$(node_count "$n"); [ "$c" -gt "$VC" ] && { VC=$c; VICTIM=$n; }; done
node_cns "$VICTIM" > "$WORK/victim_cns.txt"
for n in "${NODES[@]}"; do node_cns "$n" > "$WORK/cns_$n.txt"; done
log "nodo con mas clientes: node$VICTIM ($VC clientes; $(grep -c "^$PFX" "$WORK/victim_cns.txt") nombres leidos del estado); estabilizando 20 s antes del fallo"
[ "$(grep -c "^$PFX" "$WORK/victim_cns.txt")" = "$VC" ] || { bad "F0b" "no se pudo leer la lista de clientes del nodo (formato del estado)"; exit 1; }
sleep 20; ram_wait "fallo"

# ---- F1/F2/F3: el fallo ----
log ""; log "######## FALLO: $MODE de node$VICTIM con $VC clientes  $(now) ########"
T0=$(docker exec "${PFX}1" date +%s | tr -d '\r')
if [ "$MODE" = "kill" ]; then
  TPID=$(docker inspect -f '{{.State.Pid}}' cibersistema-openvpn-node$VICTIM | tr -d '\r')
  docker run --rm --pid=host --privileged --user root --entrypoint sh "$IMAGE" -c "kill -9 $TPID" >/dev/null
else docker stop "cibersistema-openvpn-node$VICTIM" >/dev/null; fi
log "[$(now)] T0=$T0 (hora del VM)"
sleep 8
log "--- $EXTRA clientes NUEVOS a los ~10 s del fallo ---"
launch $((N+1)) "$TOTAL"
T_EX=$(docker exec "${PFX}$((N+1))" date +%s | tr -d '\r')
# esperar a que todos esten conectados en los nodos vivos (max 240 s)
W=0; while [ "$W" -lt 240 ]; do [ "$(tot_connected)" -ge "$TOTAL" ] && break; sleep 5; W=$((W+5)); done
CONN=$(tot_connected); log "a los $(( $(docker exec ${PFX}1 date +%s | tr -d '\r') - T0 )) s del fallo: $CONN / $TOTAL conectados;$(dist)"
sleep 15   # margen para que los monitores registren la recuperacion

# ---- lectura de monitores en lotes ----
log ""; log "--- lectura de los monitores en lotes de $BATCH ---"
i=1; while [ "$i" -le "$TOTAL" ]; do
  ram_wait "lectura desde cliente $i"
  j=$i; while [ "$j" -lt $((i+BATCH)) ] && [ "$j" -le "$TOTAL" ]; do docker exec "${PFX}$j" cat /tmp/mon.log 2>/dev/null | tr -d '\r' > "$WORK/mon_$j.txt" & j=$((j+1)); done; wait; i=$j
done
# analisis: por cliente, muestras no OK a partir de T0-1 y segundos hasta la ultima recuperacion
: > "$WORK/res.txt"
for k in $(seq 1 "$N"); do
  awk -v t0="$T0" -v k="$k" '{t[NR]=$1; st[NR]=$2} END{ for(i=1;i<=NR;i++) if(t[i]>=t0-1 && st[i]!="OK"){bad++; lb=t[i]}; if(!bad){printf "%d INTACTO 0 0\n", k; exit}; for(i=1;i<=NR;i++) if(t[i]>lb && st[i]=="OK"){rec=t[i]-t0; found=1; break}; printf "%d AFECTADO %d %s\n", k, bad, (found? rec : "NUNCA") }' "$WORK/mon_$k.txt" >> "$WORK/res.txt"
done
inVictim() { grep -qx "$PFX$1" "$WORK/victim_cns.txt"; }
INT_OTHERS=0; AFF_OTHERS=0; AFF_V=0; INT_V=0; : > "$WORK/rec.txt"; NEVER=0
while read -r k st bad rec; do
  if inVictim "$k"; then
    if [ "$st" = "AFECTADO" ]; then AFF_V=$((AFF_V+1)); if [ "$rec" = "NUNCA" ]; then NEVER=$((NEVER+1)); else echo "$rec" >> "$WORK/rec.txt"; fi; else INT_V=$((INT_V+1)); fi
  else
    if [ "$st" = "AFECTADO" ]; then AFF_OTHERS=$((AFF_OTHERS+1)); log "   cliente $k (NO estaba en node$VICTIM) perdio $bad muestras"; else INT_OTHERS=$((INT_OTHERS+1)); fi
  fi
done < "$WORK/res.txt"
NV=$(grep -c . "$WORK/victim_cns.txt"); NO=$((N-NV))

log ""
[ "$AFF_OTHERS" -eq 0 ] && ok "F1" "los $INT_OTHERS clientes de los otros nodos no perdieron ni una muestra de ping durante la caida de node$VICTIM" || bad "F1" "$AFF_OTHERS de $NO clientes de otros nodos perdieron muestras"
SUMM=$(sort -n "$WORK/rec.txt" | awk '{v[NR]=$1; s+=$1} END{ if(!NR){print "sin datos"; exit} printf "n=%d min=%d p50=%d p95=%d max=%d media=%.1f", NR, v[1], v[int((NR-1)*0.5)+1], v[int((NR-1)*0.95+0.999999)], v[NR], s/NR }')
MAXREC=$(sort -n "$WORK/rec.txt" | tail -n 1); MAXREC=${MAXREC:-0}
log "clientes de node$VICTIM: $NV; afectados $AFF_V; sin interrupcion visible $INT_V; nunca recuperados $NEVER"
log "segundos hasta recuperar el tunel (desde T0): $SUMM"
if [ "$NEVER" -eq 0 ] && [ "$AFF_V" -gt 0 ]; then ok "F2a" "los $AFF_V clientes del nodo caido recuperaron el tunel (reconexion masiva)"; else bad "F2a" "recuperacion incompleta: afectados $AFF_V, nunca recuperados $NEVER"; fi
if [ "$NEVER" -eq 0 ] && [ "$AFF_V" -gt 0 ] && [ "$MAXREC" -le "$THRESHOLD_S" ]; then ok "F2b" "el peor caso fue ${MAXREC} s (<= ${THRESHOLD_S} s, criterio de RNF-03.1)"; else bad "F2b" "el peor caso fue ${MAXREC} s frente al criterio de ${THRESHOLD_S} s"; fi
# nuevos
NEWOK=0; for k in $(seq $((N+1)) "$TOTAL"); do awk '$2=="OK"{f=1} END{exit !f}' "$WORK/mon_$k.txt" && NEWOK=$((NEWOK+1)); done
FIRST=""; for k in $(seq $((N+1)) "$TOTAL"); do t=$(awk '$2=="OK"{print $1; exit}' "$WORK/mon_$k.txt"); [ -n "$t" ] && FIRST="$FIRST $((t-T0))"; done
log "clientes nuevos: $NEWOK / $EXTRA con tunel; segundos desde T0 hasta su primer ping OK:$FIRST"
[ "$NEWOK" -eq "$EXTRA" ] && ok "F3" "los $EXTRA clientes nuevos conectados durante la caida obtuvieron tunel" || bad "F3" "solo $NEWOK de $EXTRA clientes nuevos obtuvieron tunel"
# F4
RC1=$(restarts); log "RestartCount antes: $RC0 despues: $RC1"
OTH_OK=1; k=0; for n in "${NODES[@]}"; do a=$(echo "$RC0" | cut -d, -f$((n))); b=$(echo "$RC1" | cut -d, -f$((n))); [ "$n" = "$VICTIM" ] && continue; [ "$a" = "$b" ] || OTH_OK=0; done
[ "$OTH_OK" = 1 ] && ok "F4a" "los nodos que no se detuvieron no se reiniciaron" || bad "F4a" "algun nodo vivo se reinicio"
log "reparto final:$(dist)"
log "RAM libre minima vista: ${RAM_MIN_SEEN} MB (umbral ${RAM_MIN_MB}); pausas por falta de RAM: $RAM_WAITS"
log ""; log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
