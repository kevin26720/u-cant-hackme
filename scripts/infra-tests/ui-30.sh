#!/bin/bash
# UI check of Phase 30 (Términos, Privacidad y Ayuda -> /documentation sections) in a real browser
# (headless Chromium, Playwright). Anonymous visitor, nothing is created. See scripts/infra-tests/ui/ui_30.py.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] [SIZES=1366x768,1920x1080] scripts/infra-tests/ui-30.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-30}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e SIZES="${SIZES:-1366x768,1920x1080,2560x1440,3840x2160}" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_30.py' 2>&1)
echo "$RES" | sed 's/^/     /'
has() { echo "$RES" | grep -qF -- "$1"; }
for pg in login register; do
  for sec in terminos privacidad ayuda; do
    check "/$pg: the $sec link opens /documentation#$sec with the section in view and the page does not warn 'no conectado'" has "$pg $sec: ok=True"
  done
  check "/$pg: Volver returns to the form" has "$pg back: ok=True"
done
check "the three sections have content and are in the index" has "docs: ok=True"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
