#!/usr/bin/env bash
# =============================================================================
# vpn-restrictive-network-test.sh - Cliente en una red que solo permite salir a la web (RNF-11 criterio 1).
# Un cortafuegos DENTRO del contenedor cliente descarta toda salida salvo TCP 80 y 443 (y la resolucion de
# nombres de Docker). El perfil es el normal de dos remote (primero 1194, despues 443): el cliente debe
# acabar con tunel por el 443. No cubre proxies HTTP ni inspeccion TLS.
# Requiere el cluster levantado. No modifica la PKI real (copia en un volumen temporal).
# Uso: scripts/vpn-tests/vpn-restrictive-network-test.sh      Variables: OUT, CLIENT_EXTRA
# Codigo de salida: 0 si todo PASS.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$HERE/resultados"
OUT="${OUT:-$HERE/resultados/salida-cruda-red-restrictiva.txt}"
. "$HERE/lib-proyecto.sh"
IMAGE="openvpn-hardened:latest"; TMP_VOL="rnf11_pki"; CL="rnf11-client"; NET="ctf_app_network"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
trap 'docker rm -f "$CL" >/dev/null 2>&1; docker volume rm -f "$TMP_VOL" >/dev/null 2>&1' EXIT

log "=== vpn-restrictive-network-test.sh  $(date '+%Y-%m-%d %H:%M:%S') ==="
docker volume create "$TMP_VOL" >/dev/null
docker run --rm -v "${COMPOSE_PREFIX}_shared_pki":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || exit 1
docker run --rm -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki \
  --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CL" nopass >/dev/null 2>&1 || exit 1
docker run --rm -v "$TMP_VOL":/pki -e EXTRA="${CLIENT_EXTRA:-}" -e CN="$CL" --entrypoint sh "$IMAGE" -c 'cat > /pki/c.ovpn <<EOF
client
dev tun
proto tcp
remote host.docker.internal 1194
remote host.docker.internal 443
resolv-retry infinite
connect-retry 1 5
connect-timeout 10
hand-window 15
$EXTRA
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
verb 3
ca /pki/ca.crt
cert /pki/issued/$CN.crt
key /pki/private/$CN.key
tls-crypt /pki/tls-crypt.key
EOF'
docker run -d --name "$CL" --network "$NET" --cap-add NET_ADMIN --device /dev/net/tun \
  --add-host host.docker.internal:host-gateway -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  iptables -P OUTPUT DROP &&
  iptables -A OUTPUT -o lo -j ACCEPT &&
  iptables -A OUTPUT -o tun0 -j ACCEPT &&
  iptables -A OUTPUT -d 127.0.0.11 -j ACCEPT &&
  iptables -A OUTPUT -p tcp -m multiport --dports 80,443 -j ACCEPT &&
  exec openvpn --config /pki/c.ovpn --log /tmp/ovpn.log' >/dev/null || exit 1

t0=$(date +%s); ok=1
while [ $(( $(date +%s) - t0 )) -lt 180 ]; do
  docker exec "$CL" grep -q "Initialization Sequence Completed" /tmp/ovpn.log 2>/dev/null && { ok=0; break; }
  sleep 1
done
t=$(( $(date +%s) - t0 ))

fail=0
check() { if [ "$2" = 0 ]; then log "PASS  $1"; else log "FAIL  $1"; fail=1; fi; }
docker exec "$CL" iptables -S OUTPUT | tee -a "$OUT"
docker exec "$CL" nc -z -w 3 host.docker.internal 1194 >/dev/null 2>&1; [ $? -ne 0 ]; check "el 1194 esta bloqueado por el cortafuegos del cliente" $?
check "el tunel se establece (en $t s)" $ok
docker exec "$CL" grep -E "Peer Connection Initiated|link remote" /tmp/ovpn.log 2>/dev/null | tail -n 2 | tee -a "$OUT"
docker exec "$CL" grep -q "Peer Connection Initiated with .*:443" /tmp/ovpn.log; check "la conexion entro por el puerto 443" $?
[ "$fail" = 0 ] || docker exec "$CL" tail -n 20 /tmp/ovpn.log | tee -a "$OUT"
exit $fail
