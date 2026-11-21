#!/bin/bash
# UI check of Phase 9C (scale of the screens outside "retos") in a real browser (headless Chromium,
# Playwright). Read-only. See scripts/infra-tests/ui/ui_9c.py for what it measures.
# Screenshots go to $OUT (default: a temporary directory), named <TAG>-<size>-<page>.png.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   PLAYER=jugador2@ops.range PLAYER_PASSWORD=... [TAG=after] [SIZES=1920,1366] scripts/infra-tests/ui-9c.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
: "${PLAYER:?set PLAYER (a player account)}" "${PLAYER_PASSWORD:?set PLAYER_PASSWORD}"
OUT=${OUT:-$E2E_TMP/ui-9c}
TAG=${TAG:-after}
SIZES=${SIZES:-1920,1366,z50-1920,z50-1366}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e PLAYER="$PLAYER" \
  -e PW="$PLAYER_PASSWORD" -e TAG="$TAG" -e SIZES="$SIZES" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" \
  "$PLAYWRIGHT_IMAGE" sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_9c.py' 2>&1)
echo "$RES" | sed 's/^/     /'
for s in $(echo "$SIZES" | tr ',' ' '); do
  check "login in the browser ($s)" sh -c "echo '$RES' | grep -q '^login $s 200$'"
  check "no horizontal overflow ($s)" sh -c "! echo \"\$0\" | grep \"^page $s \" | grep -q \"Overflow': True\"" "$RES"
  check "no page error ($s)" sh -c "! echo \"\$0\" | grep \"^page $s \" | grep -qv 'errors 0$'" "$RES"
  check "header and sidebar the same size on every signed-in screen ($s)" \
    test "$(echo "$RES" | grep "^page $s " | grep -v "login\|register" | sed -nE "s/.*'header': '([^']*)', 'sidebar': '([^']*)'.*/\1 \2/p" | sort -u | wc -l)" = 1
done
echo "     screenshots: $OUT"
summary
