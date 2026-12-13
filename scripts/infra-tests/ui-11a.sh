#!/bin/bash
# UI check of Phase 11A (chest opening animations in /recompensas) in a real browser (headless Chromium,
# Playwright). It creates a throw-away player (e2e_ui11a, in Logto and Postgres), gives it chests straight in
# the database (no points involved), opens them from the real screen and checks the animation stages, the
# counters, the points and the reduced-motion path. Everything it created is removed at the end.
# See scripts/infra-tests/ui/ui_11a.py for what it measures. Screenshots go to $OUT.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-11a.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-11a}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui11a-Pass-4821!'
U=e2e_ui11a; MAIL=e2e_ui11a@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  local US="select id from users where email = '$MAIL'"
  $PG -c "DELETE FROM user_chests WHERE user_id IN ($US);
          DELETE FROM user_lab_unlocks WHERE user_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM users WHERE email = '$MAIL'" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
# 3 common + 3 special chests, earned "by event" (they cost nothing and do not depend on any challenge).
for k in common common common special special special; do
  $PG -c "INSERT INTO user_chests (user_id, kind, source, cost) SELECT id, '$k', 'event', 0 FROM users WHERE email = '$MAIL'" >/dev/null
done

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_11a.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "the screen starts with 3 common and 3 special chests" has "counts0 common=3 special=3"
check "common: the opening dialog appears while the chest charges" has "common-charge dialog=abriendo caja line=1"
check "common: the reward is revealed after the charge" has "common-reveal yes rays=0"
check "common: the counter dropped by one and the dialog closes" has "common-closed counts common=2 special=3 dialogs=0"
check "special: charges with rings, longer than the common one" has "special-charge dialog=abriendo caja rings=3"
check "special: reveal with the crown of rays and the bigger burst" has "special-reveal yes rays=1"
check "special: counter dropped by one" has "special-closed counts common=2 special=2 dialogs=0"
check "a click skips the charge" has "skip-click revealed=yes"
check "open all plays the queue (2 of 2 common chests)" has "open-all queue=2 first=CAJA 1 DE 2"
check "after open all the common counter is 0" has "open-all-closed common=0"
check "reduced motion: no charge stage, straight to the reward" has "reduced dialog-revealed=yes charge=0 animations=0"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
