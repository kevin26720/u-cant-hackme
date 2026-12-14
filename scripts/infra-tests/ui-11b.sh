#!/bin/bash
# UI check of Phase 11B (inventory defaults, unequip, neon outline, default avatar) in a real browser (headless Chromium,
# Playwright). It creates a throw-away player (e2e_ui11b, in Logto and Postgres), gives it chests straight in
# the database (no points involved), opens them from the real screen and checks the animation stages, the
# counters, the points and the reduced-motion path. Everything it created is removed at the end.
# See scripts/infra-tests/ui/ui_11b.py for what it measures. Screenshots go to $OUT.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-11b.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-11b}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui11b-Pass-4821!'
U=e2e_ui11b; MAIL=e2e_ui11b@ops.range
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
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_11b.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "a brand-new player has no banner, badge or avatar in the inventory" has "inventory banners=0 badges=0 avatars=0"
check "the only apodo a new player has is PANTERA" has "nicknames [PANTERA]"
check "nothing is equipped to start with" has "equipped-start 0"
check "clicking PANTERA equips it, with the neon-green outline and no check" has "nick-equipped pressed=true outline=1 checks=0"
check "the outline is a green glow around the card" has "outline-css rgb(155, 232, 1)"
check "clicking it again unequips it" has "nick-unequipped pressed=false outline=0"
check "the ranking shows the green circle with the initial of the name" has "ranking-avatar K"
check "the community shows green circles with the initial" has "community-avatars all-initial"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
