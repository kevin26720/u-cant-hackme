#!/bin/bash
# UI check of Phase 8G (hints and writeup) in a real browser (headless Chromium, Playwright).
# Creates a throw-away player (e2e_ui8g, role user) in Logto, opens one download challenge of the tree
# on /mapa, reveals 1 hint, solves it and opens the writeup; then deletes the player and everything it
# created (submission, hint reveal, bitácora entry). See scripts/infra-tests/ui/ui_8g.py.
# The challenge's flag is read from challenges/tree/out/index.json (built by challenges/tree/publish.sh)
# and only passed to the browser: it is never printed.
# Screenshots go to $OUT (default: a temporary directory; printed at the end).
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   scripts/infra-tests/ui-8g.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-8g}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
TITLE=${NODE_TITLE:-Cadena de custodia}
SLUG=${NODE_SLUG:-cadena-de-custodia}
ROOT=$(pwd -W 2>/dev/null || pwd)
FLAG=$(MSYS_NO_PATHCONV=1 docker run --rm -v "$ROOT/challenges/tree/out:/o:ro" -e SLUG="$SLUG" node:22-alpine node -e '
const c = require("/o/index.json").find((x) => x.slug === process.env.SLUG); process.stdout.write(c ? c.flag : "");')
[ -n "$FLAG" ] || { echo "no flag for $SLUG in challenges/tree/out/index.json (run challenges/tree/publish.sh)"; exit 1; }

PW='E2e-ui8g-Pass-5821!'; U=e2e_ui8g; MAIL=e2e_ui8g@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "could not create the test user in Logto"; exit 1; }
cleanup() {
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
  local Q="select id from users where email = '$MAIL'"
  # user_hint_reveals and bitacora_entries cascade with the user.
  $PG -c "delete from user_flags where user_id in ($Q); delete from audit_logs where user_id in ($Q);
          delete from users where email = '$MAIL'" >/dev/null || echo "WARNING: database cleanup failed; check user $MAIL"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" "$API/auth/me"   # provisions the local user (role user)

OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" \
  -e PLAYER="$MAIL" -e PLAYER_PASSWORD="$PW" -e NODE_TITLE="$TITLE" -e NODE_KEY="tree-$SLUG" -e FLAG="$FLAG" \
  -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" sh -c \
  'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_8g.py' 2>&1)
RES=${RES//"$FLAG"/<flag>}
echo "$RES" | sed 's/^/     /'
val() { echo "$RES" | sed -nE "s/^$1 (.*)$/\1/p"; }
want_eq() { local v; v=$(val "$1"); [ "${v% want *}" = "${v#* want }" ]; }
no_overflow() { val "$1" | grep -qE '"view": ?true' && val "$1" | grep -qE '"cut": ?\[\]' &&
  [ "$(val "$1" | sed -nE 's/.*"scroll": ?([0-9]+).*/\1/p')" -le "$(val "$1" | sed -nE 's/.*"client": ?([0-9]+).*/\1/p')" ]; }
check "login in the browser (player)" test "$(val login)" = 200
check "the public template carries no hints nor writeup" test "$(val public-template-has-hints)" = 0
check "the challenge has hints" test "$(val hints-total)" -ge 1
check "side panel shows the current points" want_eq panel-reward
check "\"Pistas (0/N)\" under the flag field" test "$(val hints-heading)" = 1
check "button with the cost of hint 1" test "$(val first-button)" = 1
check "writeup locked: \"Resuelve el reto para ver la guía\"" test "$(val solution-locked)" = 1
check "confirmation states the points that would be left" test "$(val confirm-says-points)" = 1
check "after confirming: \"Pistas (1/N)\"" test "$(val hints-heading-after)" = 1
check "the revealed hint is on screen" test "$(val hint-visible)" = 1
check "reward card shows the penalised points" want_eq reward-card
check "no horizontal overflow, nothing cut off (hint)" no_overflow overflow-after-hint
check "the right flag credits the penalised points" want_eq credited
check "writeup unlocked after solving, rendered as Markdown" test "$(val solution-shown)" = 1
check "writeup renders no raw HTML element" test "$(val solution-raw-html)" = 0
check "no horizontal overflow, nothing cut off (writeup)" no_overflow overflow-after-solution
check "no page error" test "$(val page-errors)" = 0
echo "screenshots: $OUT"
summary
