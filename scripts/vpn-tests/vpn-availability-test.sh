#!/usr/bin/env bash
# =============================================================================
# vpn-availability-test.sh - Disponibilidad del cluster REAL (fase C; RNF-03 criterios 1-3)
#
# Con un cliente de prueba conectado por HAProxy (PKI temporal, como vpn-reconnect-test.sh) se mide, REPS veces cada una:
#   C1 caida del HAProxy principal: se detiene 20 s y se arranca; mientras esta caido NO se puede abrir
#      una conexion nueva al 1194; se mide el tiempo hasta recuperar el tunel, por cualquiera de las dos entradas, desde la caida.
#   C2 caida de DOS de los TRES nodos (el que atiende al cliente y otro): el cliente debe recuperar el tunel por el
#      nodo que queda; despues se arrancan los dos y se mide en cuanto tiempo HAProxy los marca UP (criterio 2).
#   C3 reinicio completo del cluster (los 3 nodos detenidos 20 s y arrancados): el mismo certificado debe volver a
#      funcionar; se mide el tiempo hasta recuperar el tunel desde el arranque.
# Umbral de referencia: 60 s (RNF-03). El criterio 3 de RNF-03 pide la caida de cada componente POR SEPARADO: los nodos
# por separado ya los cubre vpn-reconnect-test.sh; aqui se cubre HAProxy y los escenarios multiples.
# SIEMPRE restaura nodos y HAProxy al terminar (trap). No toca la PKI real ni la configuracion del repositorio.
# Uso: scripts/vpn-tests/vpn-availability-test.sh [REPS]      Variables: OUT
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

REPS="${1:-2}"
THRESHOLD_S=60
RECOVER_TIMEOUT=240

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-disponibilidad.txt}"

IMAGE="openvpn-hardened:latest"        # imagen existente (no se construye nada)
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
SRC_VOL="${COMPOSE_PREFIX}_shared_pki"
TMP_VOL="c3av_pki"
CLIENT="c3av-client"
CN="c3av-client"
NET="ctf_vpn_edge"
HAPROXY="cibersistema-haproxy-lb"
HAPROXY_ALT="cibersistema-haproxy-alt"   # segunda entrada (443 en el host, 1194 dentro de Docker)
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
  [ "$(docker inspect -f '{{.State.Running}}' $HAPROXY 2>/dev/null)" = "true" ] || docker start "$HAPROXY" >/dev/null 2>&1
  docker rm -f "$CLIENT" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedor y volumen de prueba eliminados)"
}
trap cleanup EXIT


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

fresh_client() {  # reinicia el cliente para que empiece por la primera entrada (tras un fallo puede quedar en la alterna)
  docker restart -t 1 "$CLIENT" >/dev/null
  sleep 8   # el archivo de estado de los nodos se refresca cada 5 s
  wait_connected || return 1
  log "Entrada en uso: $(cexec grep 'TCP connection established' /tmp/ovpn.log | tail -n 1 | grep -oE '[0-9.]+:[0-9]+' | tail -n 1) (principal=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$NET\").IPAddress}}" "$HAPROXY"))"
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
log "=== vpn-availability-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | $(docker info --format '{{.OperatingSystem}}, {{.NCPU}} CPU, {{.MemTotal}} bytes' 2>/dev/null)"
log "Imagen: $IMAGE ($(docker run --rm --entrypoint openvpn "$IMAGE" --version 2>/dev/null | head -1))"
log "REPS=$REPS umbral=${THRESHOLD_S}s"
docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | raw
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done

log "--- PKI temporal (copia del volumen $SRC_VOL; la PKI original no se modifica) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN" nopass 2>&1 | tail -n 4 | raw
# Perfil equivalente al que genera backend/internal/vpn/vpn.go (OvpnConfig): las dos entradas y los mismos tiempos de espera
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/client.ovpn <<EOF
client
dev tun
proto tcp
remote $HAPROXY 1194
remote $HAPROXY_ALT 1194
resolv-retry infinite
${CLIENT_RETRY_LINE-connect-retry 1 5}
connect-timeout 10
hand-window 15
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


declare -a C1T C1K C2T C2U C3T
ONLY="${ONLY:-}"   # p. ej. ONLY="C1b C2": ejecuta solo esos escenarios
want() { [ -z "$ONLY" ] || [[ " $ONLY " == *" $1 "* ]]; }
since_ok() {  # $1=t0 (uptime del cliente) ; imprime tiempo hasta el primer OK posterior a t0 y a un fallo, o vacio
  cexec cat /tmp/mon.log 2>/dev/null | awk -v t0="$1" '$1>t0 && $2!="OK"{f=1} f && $1>t0 && $2=="OK"{print $1; exit}'
}
wait_recover() {  # $1=t0 ; espera hasta RECOVER_TIMEOUT y devuelve "tfail trec" (primer fallo y primer OK posterior)
  local W=0 R
  while [ "$W" -lt "$RECOVER_TIMEOUT" ]; do R=$(recovery_after_fail "$1"); [ -n "$R" ] && { echo "$R"; return 0; }; sleep 2; W=$((W+2)); done
  return 1
}
nc_new() { docker run --rm --network "$NET" --entrypoint sh "$IMAGE" -c "nc -z -w 3 $HAPROXY 1194" >/dev/null 2>&1; }

for i in $(seq 1 "$REPS"); do
  if want C1; then
  # ---------------- C1: caida de HAProxy ----------------
  log ""; log "######## C1 - caida de HAProxy, repeticion $i/$REPS  $(now) ########"
  fresh_client || { log "cliente no conectado al inicio de C1 rep $i"; C1T+=("NA"); continue; }
  T0=$(uptime_c); log "[t0 uptime=$T0] docker stop $HAPROXY"; docker stop "$HAPROXY" | raw
  sleep 20
  nc_new; NEWDOWN=$?
  log "con HAProxy detenido, una conexion NUEVA al 1194: $([ $NEWDOWN -ne 0 ] && echo 'rechazada (esperado: esa entrada esta detenida)' || echo 'ACEPTADA')"
  TS=$(uptime_c); log "[arranque uptime=$TS] docker start $HAPROXY"; docker start "$HAPROXY" | raw
  R=$(wait_recover "$T0")
  if [ -z "$R" ]; then log "C1 rep $i: NO RECUPERADO en ${RECOVER_TIMEOUT}s"; C1T+=("NA")
  else TF=${R% *}; TR=${R#* }
    FROM_START=$(awk -v a="$TS" -v b="$TR" 'BEGIN{printf "%.1f", b-a}'); awk -v x="$FROM_START" 'BEGIN{exit !(x<0)}' && FROM_START="se recupero antes, por la otra entrada"; FROM_STOP=$(awk -v a="$T0" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    log "C1 rep $i: primer fallo=$TF recuperado=$TR => desde la caida: ${FROM_STOP}s; desde el arranque de HAProxy: ${FROM_START}"; C1T+=("${FROM_STOP}"); fi
  cexec tail -n 2 /tmp/mon.log | raw

  fi
  if want C1b; then
  # ---------------- C1b: caida ABRUPTA de HAProxy, SIN intervencion manual (criterio 3) ----------------
  # Muerte real del proceso con kill -9 del PID del host (USR1 es parada suave; TERM/KILL desde dentro no hacen nada porque HAProxy es PID 1. NO docker stop/kill: la API de Docker los marca como parada manual y desactiva el reinicio
  # automatico; verificado). La politica restart: unless-stopped debe levantarlo sola. Aqui el script NO arranca nada.
  log ""; log "######## C1b - HAProxy sale por fallo del proceso, recuperacion automatica, repeticion $i/$REPS  $(now) ########"
  fresh_client || { log "cliente no conectado al inicio de C1b rep $i"; C1K+=("NA"); continue; }
  RC0=$(docker inspect -f '{{.RestartCount}}' "$HAPROXY" | tr -d '\r'); T0=$(uptime_c); TK=$(date +%s.%N)
  log "[t0 uptime=$T0] muerte del proceso de HAProxy (kill -9 del PID real desde el host; sin docker start posterior; RestartCount=$RC0)"
  HPID=$(docker inspect -f '{{.State.Pid}}' "$HAPROXY" | tr -d '\r'); HIMG=$(docker inspect -f '{{.Config.Image}}' "$HAPROXY" | tr -d '\r')
  # kill -9 sobre el PID real del host (no via API de Docker). Desde dentro, HAProxy (PID 1) ignora TERM/KILL: no tiene manejador de TERM y el kernel descarta esas senales para PID 1.
  MSYS_NO_PATHCONV=1 docker run --rm --pid=host --privileged --user root --entrypoint sh "$HIMG" -c "kill -9 $HPID" | raw
  AUTO=""; for k in $(seq 1 240); do
    RC=$(docker inspect -f '{{.RestartCount}}' "$HAPROXY" 2>/dev/null | tr -d '\r'); RC="${RC:-$RC0}"
    [ "$RC" -gt "$RC0" ] && [ "$(docker inspect -f '{{.State.Running}}' "$HAPROXY" 2>/dev/null | tr -d '\r')" = true ] && { AUTO=$(awk -v a="$TK" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'); break; }
    sleep 0.5; done
  if [ -z "$AUTO" ]; then log "C1b rep $i: HAProxy NO se reinicio solo en 120 s (requiere intervencion manual)"; C1K+=("NA")
  else
    log "C1b rep $i: HAProxy reiniciado automaticamente por Docker en ${AUTO}s (RestartCount=$RC)"
    OKT=""; for k in $(seq 1 60); do
      L=$(cexec tail -n 1 /tmp/mon.log 2>/dev/null | tr -d '\r'); case "$L" in *" OK "*) OKT=$(date +%s.%N); break;; esac; sleep 2; done
    if [ -n "$OKT" ]; then REC=$(awk -v a="$TK" -v b="$OKT" 'BEGIN{printf "%.1f", b-a}')
      FALLO=$(cexec cat /tmp/mon.log | awk -v t0="$T0" '$1>t0 && $2!="OK"{n++} END{print n+0}')
      log "C1b rep $i: tunel OK ${REC}s despues del fallo (muestras con fallo observadas: $FALLO; 0 = corte menor que el muestreo)"; C1K+=("$REC")
    else log "C1b rep $i: HAProxy volvio pero el tunel NO se recupero en 120 s"; C1K+=("NA"); fi
  fi
  cexec tail -n 2 /tmp/mon.log | raw
  for k in $(seq 1 30); do [ "$(docker inspect -f '{{.State.Running}}' "$HAPROXY" 2>/dev/null)" = true ] && break; sleep 2; done
  sleep 10

  fi
  if want C2; then
  # ---------------- C2: caida de dos de los tres nodos ----------------
  log ""; log "######## C2 - caida de DOS nodos, repeticion $i/$REPS  $(now) ########"
  fresh_client || { log "cliente no conectado al inicio de C2 rep $i"; C2T+=("NA"); continue; }
  SN=$(serving_node); for n in "${NODES[@]}"; do [ "$n" != "$SN" ] && { OTHER=$n; break; }; done
  for n in "${NODES[@]}"; do [ "$n" != "$SN" ] && [ "$n" != "$OTHER" ] && SURV=$n; done
  log "nodo que atiende: node$SN; se detienen node$SN y node$OTHER; queda node$SURV"
  TDL=$(date -u +%Y-%m-%dT%H:%M:%S.%NZ); T0=$(uptime_c); TD=$(date +%s.%N)
  docker stop "cibersistema-openvpn-node$SN" "cibersistema-openvpn-node$OTHER" | raw
  STOPPED_NODE="$SN"
  R=$(wait_recover "$T0")
  if [ -z "$R" ]; then log "C2 rep $i: NO RECUPERADO en ${RECOVER_TIMEOUT}s"; C2T+=("NA")
  else TF=${R% *}; TR=${R#* }; REC=$(awk -v a="$T0" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    NOW="?"; for _w in $(seq 1 10); do NOW=$(serving_node) && break; NOW="?"; sleep 2; done  # el status se refresca cada 5 s
    log "C2 rep $i: recuperado en ${REC}s desde la caida; ahora lo atiende node$NOW (debe ser node$SURV)"
    [ "$NOW" = "$SURV" ] && C2T+=("$REC") || C2T+=("WRONGNODE:$REC"); fi
  log "--- C2 rep $i: eventos del cliente OpenVPN (hora UTC del contenedor) ---"
  cexec grep -E "Connection reset|TCP connection established|Restart pause|SIGUSR1|SIGHUP|Initialization Sequence Completed|Inactivity timeout|TLS Error|AUTH_FAILED" /tmp/ovpn.log | tail -n 30 | raw
  # el cliente puede recuperarse (12 s) antes de que HAProxy de por caidos los nodos (unos 28 s): si se arrancan antes,
  # nunca pasan a DOWN y no hay aviso de UP que medir
  W=0; while [ "$W" -lt 60 ]; do
    DN=$(docker logs --since "$TDL" "$HAPROXY" 2>&1 | grep "is DOWN" | grep -oE "openvpn_backend/[A-Za-z0-9_-]+" | sort -u | wc -l); [ "$DN" -ge 2 ] && break; sleep 2; W=$((W+2)); done
  log "C2 rep $i: nodos que HAProxy da por caidos antes de arrancarlos: $DN de 2"
  # reincorporacion (criterio 2): arrancar los dos y medir cuando HAProxy los marca UP
  TU=$(date -u +%Y-%m-%dT%H:%M:%S.%NZ); TS_EP=$(date +%s.%N)
  docker start "cibersistema-openvpn-node$SN" "cibersistema-openvpn-node$OTHER" | raw; STOPPED_NODE=""
  UPOK=""; W=0; while [ "$W" -lt 90 ]; do
    UPN=$(docker logs --since "$TU" "$HAPROXY" 2>&1 | grep -i "is UP" | grep -oE "openvpn_backend/[A-Za-z0-9_-]+" | sort -u | wc -l); [ "$UPN" -ge 2 ] && { UPOK=$(date +%s.%N); break; }; sleep 2; W=$((W+2)); done
  if [ -n "$UPOK" ]; then U=$(awk -v a="$TS_EP" -v b="$UPOK" 'BEGIN{printf "%.1f", b-a}'); log "C2 rep $i: HAProxy marca UP los 2 nodos reincorporados en ${U}s desde su arranque"; C2U+=("$U")
  else log "C2 rep $i: HAProxy NO marco UP los 2 nodos en 90 s"; docker logs --since "$TU" "$HAPROXY" 2>&1 | tail -n 5 | raw; C2U+=("NA"); fi
  for n in "$SN" "$OTHER"; do for k in $(seq 1 60); do [ "$(node_health $n)" = healthy ] && break; sleep 2; done; done
  sleep 10

  fi
  if want C3; then
  # ---------------- C3: reinicio completo de los 3 nodos ----------------
  log ""; log "######## C3 - reinicio completo del cluster (3 nodos), repeticion $i/$REPS  $(now) ########"
  wait_connected || { log "cliente no conectado al inicio de C3 rep $i"; C3T+=("NA"); continue; }
  T0=$(uptime_c); docker stop "${NODES[@]/#/cibersistema-openvpn-node}" | raw
  sleep 20
  TS=$(uptime_c); docker start "${NODES[@]/#/cibersistema-openvpn-node}" | raw
  R=$(wait_recover "$T0")
  if [ -z "$R" ]; then log "C3 rep $i: NO RECUPERADO en ${RECOVER_TIMEOUT}s"; C3T+=("NA")
  else TF=${R% *}; TR=${R#* }; FROM_START=$(awk -v a="$TS" -v b="$TR" 'BEGIN{printf "%.1f", b-a}')
    log "C3 rep $i: recuperado ${FROM_START}s despues de arrancar los nodos (mismo certificado, sin intervencion)"; C3T+=("$FROM_START"); fi
  for n in "${NODES[@]}"; do for k in $(seq 1 60); do [ "$(node_health $n)" = healthy ] && break; sleep 2; done; done
  sleep 10
  fi
done

verdict() { # $1=nombre $2..=tiempos
  local name="$1"; shift; local ok=0 bad=0 max=0 t
  for t in "$@"; do case "$t" in NA|WRONGNODE*) bad=$((bad+1));; *) ok=$((ok+1)); max=$(awk -v a="$max" -v b="$t" 'BEGIN{print (b>a)?b:a}');; esac; done
  if [ "$bad" -eq 0 ] && [ "$ok" -gt 0 ] && awk -v m="$max" -v t="$THRESHOLD_S" 'BEGIN{exit !(m<=t)}'; then log "[CUMPLE] $name: $* (maximo ${max}s <= ${THRESHOLD_S}s)"; else log "[NO CUMPLE] $name: $* (maximo ${max}s; fallidos/erroneos: $bad)"; fi
}
log ""; log "=== RESUMEN (umbral de referencia ${THRESHOLD_S}s, RNF-03) ==="
info()    { log "[INFO]  $1: ${*:2}"; }
if want C1; then info "C1 HAProxy principal detenido con docker stop 20 s: segundos desde la caida (no es criterio 3)" "${C1T[@]}"; fi
if want C1b; then verdict "C1b HAProxy cae por salida del proceso: recuperacion AUTOMATICA del tunel (criterio 3)" "${C1K[@]}"; fi
if want C2; then verdict "C2 dos nodos caidos: tunel recuperado por el nodo restante" "${C2T[@]}"; fi
if want C2; then verdict "C2 reincorporacion de los dos nodos (HAProxy los marca UP)" "${C2U[@]}"; fi
if want C3; then info "C3 reinicio completo arrancado A MANO: reconexion con el mismo certificado" "${C3T[@]}"; fi
log "Estado final: $(docker ps --format '{{.Names}} {{.Status}}' | grep -E 'openvpn-node|haproxy' | tr '\n' ';')"
