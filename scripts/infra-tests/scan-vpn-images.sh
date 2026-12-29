#!/usr/bin/env bash
# Escanea las imagenes del modulo VPN (nodos OpenVPN y HAProxy) con Trivy. Solo informa: termina con
# codigo 0 aunque haya vulnerabilidades, y con 1 solo si no se pudo escanear.
#
#   scripts/infra-tests/scan-vpn-images.sh            informe de altas y criticas (OUT_DIR, por defecto trivy-vpn/)
#   scripts/infra-tests/scan-vpn-images.sh --gate     compuerta: codigo 2 si hay criticas con correccion
#
# Trivy corre en un contenedor SIN el socket de Docker: recibe cada imagen como archivo (docker save).
# Analiza las imagenes que hay en el equipo (en el servidor, las desplegadas). Solo si falta la de los
# nodos la construye, con una etiqueta propia.
set -euo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1

# Trivy 0.76.2, fijado por digest.
TRIVY=${TRIVY_IMAGE:-aquasec/trivy@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb}
HAPROXY=haproxy-hardened:latest
OUT_DIR=${OUT_DIR:-trivy-vpn}
mkdir -p "$OUT_DIR"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
HOST_TMP=$(cygpath -m "$TMP" 2>/dev/null || echo "$TMP")

NODE=openvpn-hardened:latest
if ! docker image inspect "$NODE" >/dev/null 2>&1; then
  NODE=openvpn-hardened:scan
  docker build -q --pull --no-cache -t "$NODE" ./openvpn-cluster >/dev/null
fi
docker image inspect "$HAPROXY" >/dev/null 2>&1 || { HAPROXY=haproxy-hardened:scan; docker build -q -t "$HAPROXY" ./haproxy >/dev/null; }

OPTS=(--severity HIGH,CRITICAL)
[ "${1:-}" = "--gate" ] && OPTS=(--severity CRITICAL --ignore-unfixed --exit-code 2)
FOUND=0

scan() { # nombre imagen
  docker save "$2" -o "$HOST_TMP/$1.tar"
  local rc=0
  docker run --rm -v ctf-trivy-cache:/root/.cache -v "$HOST_TMP:/in:ro" "$TRIVY" image --quiet \
    --scanners vuln "${OPTS[@]}" --input "/in/$1.tar" >"$OUT_DIR/$1.txt" || rc=$?
  echo "== $1 ($2)"
  cat "$OUT_DIR/$1.txt"
  case $rc in 0) ;; 2) FOUND=2 ;; *) exit 1 ;; esac
}
scan openvpn "$NODE"
scan haproxy "$HAPROXY"
exit $FOUND
