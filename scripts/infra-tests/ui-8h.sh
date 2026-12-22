#!/bin/bash
# UI check of Phase 8H (frontend) in a real browser (headless Chromium, Playwright), signed in as a
# player. Read-only (changes nothing). See scripts/infra-tests/ui/ui_8h.py for what it checks.
# Screenshots go to $OUT (default: a temporary directory; printed at the end).
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   PLAYER=jugador2@ops.range PLAYER_PASSWORD=... scripts/infra-tests/ui-8h.sh
# Expected values come from the player's own GET /labs/templates/unlocks (open nodes, solved per branch).
# "Metadatos de un documento" must still be locked for that player (it opens after "Hash de verificación").
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
: "${PLAYER:?set PLAYER (a player account, not an admin)}" "${PLAYER_PASSWORD:?set PLAYER_PASSWORD}"
OUT=${OUT:-$E2E_TMP/ui-8h}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
# Next listens on the container's own address (HOSTNAME), not on loopback.
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e PLAYER="$PLAYER" \
  -e PW="$PLAYER_PASSWORD" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$ROOT/backend/internal/labs/skilltree.json:/tree.json:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" sh -c \
  'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_8h.py' 2>&1)
echo "$RES" | sed 's/^/     /'
val() { echo "$RES" | sed -nE "s/^$1 (.*)$/\1/p"; }
check "login in the browser" test "$(val login)" = 200
check "map draws the 52 nodes" sh -c "echo '$(val nodes)' | grep -q '^52 '"
check "open nodes on the map = unlocked tree labs in the API ($(val api-open))" sh -c "echo '$(val nodes)' | grep -q \"open $(val api-open) \""
check "no hand-written progress counters" test "$(val progress-chips)" = 0
check "branch cards = solved/total from the API ($(val api-branches))" test "$(val branch-cards)" = "$(val api-branches)"
check "a locked node explains how to open it" sh -c "echo '$(val locked-panel-text)' | grep -q 'o abre un cofre'"
check "selector and search bar keep their position between tabs" sh -c "echo '$(val header-pos)' | grep -q ' same$'"
check "community filter: category and difficulty, no status" test "$(val community-filter-groups)" = "['categoría', 'dificultad']"
check "user menu clickable on /mapa" test "$(val avatar-menu-on-mapa)" = ok
check "no page error" sh -c "echo '$(val errors)' | grep -q '^0 '"
echo "     screenshots: $OUT"
summary
