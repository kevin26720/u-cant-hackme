#!/bin/bash
# Browser check of Phase 35 (landing: inaugural post in "Resumen de amenazas"). No account needed: the landing is public.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV): scripts/infra-tests/ui-35.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-35}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_35.py' 2>&1)
echo "$RES" | sed 's/^/     /'
has() { echo "$RES" | grep -qF -- "$1"; }
check "tarjeta inaugural visible dentro de Resumen de amenazas, sin desbordar" has "card: ok=True"
check "arranca en negro, el haz recorre 5 nodos, la pantera lo devora y vuelve a negro" has "walk: ok=True"
check "el ciclo se repite cada 20 s" has "loop: ok=True"
check "con prefers-reduced-motion queda estática" has "reduced: ok=True"
check "sin errores de página" has "errors 0"
echo "     screenshots: $OUT"
summary
