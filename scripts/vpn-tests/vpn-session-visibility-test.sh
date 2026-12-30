#!/usr/bin/env bash
# =============================================================================
# vpn-session-visibility-test.sh - RNF-10 criterio 1: una sesion nueva aparece
# con usuario (CN), direccion en la VPN y trafico, con un retraso maximo de 10 s.
# Cluster (3 nodos + HAProxy) ya levantado.
#
# Mide la FUENTE DE DATOS de la vista de sesiones del administrador
# (vpn.SessionDetails): el `status 3` en vivo de la interfaz de gestion de cada
# nodo, con /run/openvpn-status.log como respaldo si la respuesta no llega
# completa, con la misma orden que internal/vpn/vpn.go. NO llama a la API HTTP del
# backend ni a ninguna vista de administrador (requieren la plataforma y un token).
# La interfaz atiende un cliente a la vez: si el backend la tiene ocupada, la
# lectura cae al archivo.
#
# Por repeticion (REPS, 5): cliente nuevo con certificado propio.
#   V1 : segundos desde que el cliente ve su IP de tunel hasta que el CN aparece
#        en el estado de algun nodo con la misma IP (usuario + direccion).
#   V2 : segundos desde que el cliente empieza a enviar trafico hasta que los bytes
#        del CN en el estado superan los iniciales (trafico cursado).
# Umbral: <= THRESHOLD_S (10). PASS/FAIL por repeticion. En vivo el retraso es el
# de la lectura (~0,5 s por nodo); por el respaldo, el del archivo, que los nodos
# reescriben cada 5-10 s.
#
# No toca la PKI original (volumen temporal que borra al terminar).
# Uso: scripts/vpn-tests/vpn-session-visibility-test.sh [REPS]
# Variables: REPS (5), THRESHOLD_S (10), HAP, OUT
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

REPS="${1:-${REPS:-5}}"
THRESHOLD_S="${THRESHOLD_S:-10}"
HAP="${HAP:-cibersistema-haproxy-lb}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-visibilidad-sesiones.txt}"

IMAGE="openvpn-hardened:latest"
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
SRC_VOL="${COMPOSE_PREFIX}_shared_pki"
TMP_VOL="a1vis_pki"
NET="ctf_vpn_edge"
NODES=(cibersistema-openvpn-node1 cibersistema-openvpn-node2 cibersistema-openvpn-node3)
STATUS_FILE="/run/openvpn-status.log"
# Copia de liveStatusCmd (internal/vpn/vpn.go): las pausas evitan que se pierda la respuesta.
LIVE_STATUS_CMD='(sleep 0.1; echo "status 3"; sleep 0.4; echo quit) | nc -w 3 127.0.0.1 7505'

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)

cleanup() {
  local i
  for i in $(seq 1 "$REPS"); do docker rm -f "a1vis-c$i" >/dev/null 2>&1; done
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedores a1vis-* y volumen de prueba eliminados)"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

el() { awk -v a="$1" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'; }

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}

# Lista de clientes del nodo, como nodeStatus: en vivo, o el archivo si falta la linea END.
node_status() {
  local out
  if out=$(docker exec "$1" sh -c "$LIVE_STATUS_CMD" 2>/dev/null | tr -d '\r') && grep -qx END <<<"$out"; then
    printf '%s\n' "$out"
  else
    docker exec "$1" cat "$STATUS_FILE" 2>/dev/null | tr -d '\r'
  fi
}

# Fila CLIENT_LIST del CN en cualquier nodo: imprime "nodo<TAB>IP virtual<TAB>rx<TAB>tx" o nada.
find_row() {
  local n
  for n in "${NODES[@]}"; do
    node_status "$n" \
      | awk -F'\t' -v cn="$1" -v node="$n" '$1=="CLIENT_LIST" && $2==cn {print node "\t" $4 "\t" $6 "\t" $7; exit}'
  done | head -n 1
}

log "=== vpn-session-visibility-test.sh (RNF-10.1)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
log "REPS=$REPS umbral=${THRESHOLD_S}s  lectura en vivo (status 3); cadencia del archivo de respaldo: $(docker exec "${NODES[0]}" sh -c 'grep -h "^status " /etc/openvpn/server.conf /etc/openvpn/*.conf 2>/dev/null | head -n1' | tr -d '\r')"
[ "$(docker inspect -f '{{.State.Running}}' "$HAP" 2>/dev/null | tr -d '\r')" = "true" ] || { log "$HAP no esta Running"; exit 1; }

docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
for i in $(seq 1 "$REPS"); do
  docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "a1vis-u$i" nopass >/dev/null 2>&1
  docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/u$i.ovpn <<EOF
client
dev tun
proto tcp
remote $HAP 1194
connect-retry 1 5
connect-timeout 10
hand-window 15
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
verb 3
ca /pki/ca.crt
cert /pki/issued/a1vis-u$i.crt
key /pki/private/a1vis-u$i.key
tls-crypt /pki/tls-crypt.key
EOF"
done
log "PKI temporal y $REPS perfiles listos"

V1S=(); V2S=()
for i in $(seq 1 "$REPS"); do
  C="a1vis-c$i"; CN="a1vis-u$i"
  docker run -d --name "$C" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c "openvpn --config /pki/u$i.ovpn --log /tmp/ovpn.log & sleep 300" >/dev/null
  IP=""; T_UP=""
  for k in $(seq 1 300); do
    IP=$(docker exec "$C" sh -c "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1" | tr -d '\r')
    [ -n "$IP" ] && { T_UP=$(date +%s.%N); break; }; sleep 0.3
  done
  if [ -z "$IP" ]; then check "V1-$i" "el cliente $CN establece el tunel" 1; continue; fi
  # V1: espera a que el CN aparezca en el estado de algun nodo
  ROW=""
  for k in $(seq 1 200); do ROW=$(find_row "$CN"); [ -n "$ROW" ] && break; sleep 0.2; done
  V1=$(el "$T_UP"); NODE=$(echo "$ROW" | cut -f1); VIP=$(echo "$ROW" | cut -f2)
  RX0=$(echo "$ROW" | cut -f3); TX0=$(echo "$ROW" | cut -f4)
  OKV1=1; [ -n "$ROW" ] && [ "$VIP" = "$IP" ] && awk -v v="$V1" -v t="$THRESHOLD_S" 'BEGIN{exit !(v<=t)}' && OKV1=0
  check "V1-$i" "sesion de $CN visible con usuario y direccion en ${V1} s (umbral ${THRESHOLD_S} s)" "$OKV1" "nodo=${NODE#cibersistema-}  IP del cliente=$IP  IP en el estado=${VIP:-?}"
  V1S+=("$V1")
  # V2: trafico cursado
  GW="${IP%.*}.1"; T_TR=$(date +%s.%N)
  docker exec -d "$C" sh -c "ping -c 40 -s 1000 -i 0.2 $GW >/dev/null 2>&1"
  SEEN=""
  for k in $(seq 1 200); do
    R=$(find_row "$CN"); RX=$(echo "$R" | cut -f3); TX=$(echo "$R" | cut -f4)
    if [ -n "$R" ] && { [ "${RX:-0}" -gt "${RX0:-0}" ] || [ "${TX:-0}" -gt "${TX0:-0}" ]; }; then SEEN=1; break; fi
    sleep 0.2
  done
  V2=$(el "$T_TR")
  OKV2=1; [ -n "$SEEN" ] && awk -v v="$V2" -v t="$THRESHOLD_S" 'BEGIN{exit !(v<=t)}' && OKV2=0
  check "V2-$i" "trafico de $CN visible en el estado en ${V2} s (rx ${RX0:-0}->${RX:-?}, tx ${TX0:-0}->${TX:-?})" "$OKV2"
  V2S+=("$V2")
  docker rm -f "$C" >/dev/null 2>&1
done
log "V1 (s): ${V1S[*]}"
log "V2 (s): ${V2S[*]}"
log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
