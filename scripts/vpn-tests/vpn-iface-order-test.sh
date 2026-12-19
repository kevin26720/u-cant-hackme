#!/usr/bin/env bash
# =============================================================================
# vpn-iface-order-test.sh - RNF-03: un nodo reiniciado con redes de laboratorio conectadas sigue siendo alcanzable.
#
# Hallazgo del 16/12/2026: tras reiniciar un nodo OpenVPN que ya tenia una red de laboratorio conectada, Docker numera
# sus interfaces en un orden que cambia de un reinicio a otro: a veces la red de la plataforma (app_network) queda como
# eth1 y la del lab como eth0. entrypoint.sh abria el 1194 y bloqueaba el trafico hacia app_network POR LA INTERFAZ
# eth0, asi que en ese caso HAProxy no llegaba al nodo ("Layer4 timeout") aunque Docker lo diera por sano, hasta
# recrearlo. Con los 3 nodos asi, el servicio entero queda caido.
#
# La prueba levanta UN nodo propio (a9if-node, misma imagen, config y capacidades que el nodo 1; politica de reinicio
# unless-stopped), le conecta una red de lab ficticia (lab_net_a9if) y lo mata RESTARTS veces con kill -9 del PID
# real (NO docker stop/kill, que desactivan el reinicio). Tras cada reinicio mide:
#   I1  desde otro contenedor de app_network, el puerto 1194 del nodo responde (lo que hace HAProxy)
#   I2  la regla de entrada del 1194 y la de bloqueo hacia la plataforma usan la interfaz con ruta por defecto
# y cuenta en cuantos reinicios el orden de interfaces cambio (si no cambia ninguna vez, la prueba NO discrimina y lo dice).
# No toca el cluster, HAProxy ni la PKI real (el nodo monta solo el volumen de material del nodo 1, en solo lectura).
# Mutacion: MUTATE=1 monta el entrypoint.sh anterior (git show HEAD:openvpn-cluster/entrypoint.sh; con la rama sin
# commitear el cambio, el del arbol de trabajo anterior debe obtenerse con ENTRYPOINT_OLD=ruta); debe dar FAIL.
# El orden cambia de forma aleatoria (en las pruebas, entre un 10 y un 30 % de los reinicios), por eso se hacen al menos RESTARTS
# reinicios y se sigue hasta ver un cambio de orden (maximo MAX_RESTARTS): sin ningun cambio la prueba no demuestra nada.
# Uso: scripts/vpn-tests/vpn-iface-order-test.sh      Variables: RESTARTS (12), MAX_RESTARTS (40), WAIT_S (90), OUT, MUTATE, ENTRYPOINT_OLD
# Codigo de salida: 0 si no hay FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
RESTARTS="${RESTARTS:-12}"            # reinicios minimos
MAX_RESTARTS="${MAX_RESTARTS:-40}"    # tope: se sigue reiniciando hasta ver al menos un cambio de orden
# Espera maxima (s) a que el nodo vuelva a estar listo tras cada muerte. Docker retrasa cada reinicio automatico un poco mas que el
# anterior (100 ms, duplicandose, tope de 1 min): hacia el reinicio 10 seguido tarda ~53 s y despues ~62 s. Con 40 s la prueba daba un
# FALSO FAIL en el reinicio 10 (servidor de la FIS, 18/12/2026; con 90 s: 20 reinicios, 4 PASS y 0 FAIL). Se mide y se registra el tiempo real.
WAIT_S="${WAIT_S:-90}"
MUTATE="${MUTATE:-0}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-orden-interfaces.txt}"
[ "$MUTATE" = "1" ] && OUT="${OUT%.txt}-mutacion.txt"
IMAGE="openvpn-hardened:latest"; NET="ctf_app_network"; LABNET="lab_net_a9if"; NODE="a9if-node"; PROBE="a9if-probe"
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
NODE_VOL="${COMPOSE_PREFIX}_node1_pki"
CONF_W="$(cd "$REPO/openvpn-cluster/config" && pwd -W 2>/dev/null || pwd)/server-node1.conf"
WORK="$(mktemp -d)"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0; INFO=0
ok()   { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad()  { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
info() { INFO=$((INFO+1)); log "INFO  $1  $2"; }
T_START=$(date +%s)
cleanup() { docker rm -f "$NODE" "$PROBE" >/dev/null 2>&1; docker network rm "$LABNET" >/dev/null 2>&1; rm -rf "$WORK"; log "[$(now)] limpieza terminada"; }
trap cleanup EXIT

EXTRA=()
if [ "$MUTATE" = "1" ]; then
  if [ -n "${ENTRYPOINT_OLD:-}" ]; then cp "$ENTRYPOINT_OLD" "$WORK/entrypoint.old.sh"; else (cd "$REPO" && git show HEAD:openvpn-cluster/entrypoint.sh) > "$WORK/entrypoint.old.sh"; fi
  grep -q -- "-i eth0" "$WORK/entrypoint.old.sh" || { log "el entrypoint antiguo no usa eth0: la mutacion no sirve"; exit 2; }
  EXTRA=(-v "$(cd "$WORK" && pwd -W 2>/dev/null || pwd)/entrypoint.old.sh:/usr/local/bin/entrypoint.sh:ro")
  log "MUTACION: entrypoint.sh anterior (reglas por eth0)"
fi

log "=== vpn-iface-order-test.sh (RNF-03: nodo reiniciado con red de lab conectada)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | RESTARTS=$RESTARTS MUTATE=$MUTATE | imagen $IMAGE ($(docker image inspect -f '{{.Id}}' $IMAGE | cut -c8-19))"
docker network create --internal --subnet 172.20.251.0/24 "$LABNET" >/dev/null || { log "no se pudo crear la red de lab ficticia"; exit 1; }
docker run -d --name "$NODE" --restart unless-stopped --network "$NET" --memory 128m \
  --cap-drop ALL --cap-add NET_ADMIN --cap-add SETUID --cap-add SETGID --device /dev/net/tun \
  --read-only --tmpfs /run --tmpfs /var/log/openvpn --tmpfs /tmp --security-opt no-new-privileges:true \
  -v "$CONF_W":/etc/openvpn/openvpn.conf:ro -v "$NODE_VOL":/etc/openvpn/pki:ro "${EXTRA[@]}" \
  "$IMAGE" /etc/openvpn/openvpn.conf >/dev/null || { log "no se pudo arrancar el nodo de prueba"; exit 1; }
docker run -d --name "$PROBE" --network "$NET" --memory 32m alpine:latest sleep 3600 >/dev/null
wait_node() { local i; for i in $(seq 1 "$WAIT_S"); do [ "$(docker inspect -f '{{.State.Running}}' "$NODE" 2>/dev/null | tr -d '\r')" = true ] && docker exec "$NODE" sh -c 'ip link show tun0 >/dev/null 2>&1' && return 0; sleep 1; done; return 1; }
wait_node || { bad "I0" "el nodo de prueba no arranca (log: $(docker logs --tail 3 "$NODE" 2>&1 | tr '\n' '|' | cut -c1-200))"; exit 1; }
docker network connect "$LABNET" "$NODE"
ok "I0" "nodo de prueba arriba y con la red de lab conectada"

FLIPS=0; UNREACH=0; BADRULES=0
for k in $(seq 1 "$MAX_RESTARTS"); do
  [ "$k" -gt "$RESTARTS" ] && [ "$FLIPS" -ge 1 ] && { k=$((k-1)); break; }
  RC=$(docker inspect -f '{{.RestartCount}}' "$NODE" | tr -d '\r'); PID=$(docker inspect -f '{{.State.Pid}}' "$NODE" | tr -d '\r')
  docker run --rm --pid=host --privileged --user root --entrypoint sh "$IMAGE" -c "kill -9 $PID" >/dev/null
  TK=$(date +%s)
  for i in $(seq 1 40); do [ "$(docker inspect -f '{{.RestartCount}}' "$NODE" | tr -d '\r')" -gt "$RC" ] && break; sleep 1; done
  wait_node || { bad "I1" "reinicio $k: el nodo no volvio a arrancar en ${WAIT_S} s"; continue; }
  READY_S=$(( $(date +%s) - TK ))
  sleep 4   # margen para que el entrypoint termine de aplicar las reglas
  APPIP=$(docker inspect -f '{{(index .NetworkSettings.Networks "'$NET'").IPAddress}}' "$NODE" | tr -d '\r')
  APP_DEV=$(docker exec "$NODE" sh -c "ip -o -4 addr show | awk -v a=$APPIP '\$4 ~ a\"/\" {print \$2}'" | tr -d '\r')
  DEF_DEV=$(docker exec "$NODE" sh -c "ip -4 route show default | awk '{for(i=1;i<NF;i++) if(\$i==\"dev\"){print \$(i+1); exit}}'" | tr -d '\r')
  [ "$APP_DEV" != "eth0" ] && FLIPS=$((FLIPS+1))
  R=$(docker exec "$PROBE" sh -c "nc -zv -w 3 $APPIP 1194 2>&1 | tail -1" | tr -d '\r')
  REACH=1; echo "$R" | grep -q "open" && REACH=0
  INR=$(docker exec "$NODE" sh -c "iptables -S INPUT | grep -c -- \"-i $APP_DEV .*--dport 1194 -j ACCEPT\"" | tr -d '\r')
  FWR=$(docker exec "$NODE" sh -c "iptables -S FORWARD | grep -c -- \"-i tun+ -o $APP_DEV -j DROP\"" | tr -d '\r')
  log "reinicio $k: app_network=$APP_DEV (ruta por defecto: $DEF_DEV) | listo en ${READY_S} s | 1194: $([ $REACH = 0 ] && echo responde || echo SIN-RESPUESTA) | regla INPUT=$INR FORWARD-DROP=$FWR"
  [ "$REACH" = 0 ] || UNREACH=$((UNREACH+1))
  { [ "$INR" = 1 ] && [ "$FWR" = 1 ] && [ "$APP_DEV" = "$DEF_DEV" ]; } || BADRULES=$((BADRULES+1))
done

log ""
K=$k
if [ "$UNREACH" = 0 ]; then ok "I1" "en los $K reinicios el puerto 1194 del nodo respondio desde app_network"; else bad "I1" "el 1194 no respondio en $UNREACH de $K reinicios (el nodo quedaba inalcanzable para HAProxy)"; fi
if [ "$BADRULES" = 0 ]; then ok "I2" "en todos los reinicios las reglas usan la interfaz de app_network (la de la ruta por defecto)"; else bad "I2" "en $BADRULES de $K reinicios las reglas no coinciden con la interfaz de app_network"; fi
if [ "$FLIPS" -gt 0 ]; then ok "I3" "la prueba discrimina: el orden de interfaces cambio en $FLIPS de $K reinicios (app_network no fue eth0)"; else info "I3" "el orden de interfaces no cambio en ningun reinicio: esta ejecucion no demuestra nada; repetir con mas reinicios"; fi
log "=== Resumen: PASS=$PASS FAIL=$FAIL INFO=$INFO  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
