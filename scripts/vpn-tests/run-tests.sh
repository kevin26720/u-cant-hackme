#!/bin/bash
# Ejecuta las pruebas del modulo VPN por tipo. Plataforma y cluster locales ya levantados.
# Uso: scripts/vpn-tests/run-tests.sh <unitarias|integracion|conexion|disponibilidad|seguridad|carga|todas>
# Salidas en OUT_DIR (por defecto resultados/<commit>). Ver README.md para variables y avisos.
cd "$(dirname "$0")/../.." || exit 1
integracion="isolation-revocation revoke-api disable-stops-lab lab-access multilab admin-sessions session-visibility crl-renewal"
conexion="reconnect alt-remote persistence internet splittunnel restrictive-network"
disponibilidad="availability components fault-isolation haproxy-hang iface-order"
seguridad="security secrets capture capture-lab node-pki"
carga="load load-100 load-fault lab-rtt origin-limit"
case "$1" in
  unitarias|integracion|conexion|disponibilidad|seguridad|carga) tipos=$1 ;;
  todas) tipos="unitarias integracion conexion disponibilidad seguridad carga" ;;
  *) sed -n '2,4p' "scripts/vpn-tests/run-tests.sh"; exit 2 ;;
esac
D=${OUT_DIR:-$PWD/scripts/vpn-tests/resultados/$(git rev-parse --short HEAD 2>/dev/null || echo sin-commit)}
mkdir -p "$D"; fallos=0
anotar() { echo "$1 rc=$2 $(date '+%d/%m/%Y %H:%M')" | tee -a "$D/resumen.txt"; [ "$2" = 0 ] || fallos=1; }
for t in $tipos; do
  if [ "$t" = unitarias ]; then
    bash scripts/infra-tests/go-test.sh ./internal/vpn/... ./internal/admin/... > "$D/unitarias.txt" 2>&1
    anotar unitarias $?; continue
  fi
  for s in ${!t}; do
    OUT="$D/$s.txt" bash "scripts/vpn-tests/vpn-$s-test.sh" > /dev/null 2>&1
    anotar "$s" $?
  done
done
exit $fallos
