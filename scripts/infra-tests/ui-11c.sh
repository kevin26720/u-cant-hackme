#!/bin/bash
# UI check of Phase 11C (equipped cosmetics are saved by the backend) in a real browser (headless Chromium,
# Playwright). It creates a throw-away player (e2e_ui11c, in Logto and Postgres), gives it chests straight in
# the database (no points involved), opens them from the real screen and checks the animation stages, the
# counters, the points and the reduced-motion path. Everything it created is removed at the end.
# See scripts/infra-tests/ui/ui_11c.py for what it measures. Screenshots go to $OUT.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-11c.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-11c}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui11c-Pass-4821!'
U=e2e_ui11c; MAIL=e2e_ui11c@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  local US="select id from users where email = '$MAIL'"
  $PG -c "DELETE FROM user_chests WHERE user_id IN ($US);
          DELETE FROM user_equipped_cosmetics WHERE user_id IN ($US);
          DELETE FROM user_cosmetics WHERE user_id IN ($US);
          DELETE FROM user_lab_unlocks WHERE user_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM users WHERE email = '$MAIL'" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
# Two cosmetics the player "obtained" (what a chest will do later): the estandarte and the avatar.
for c in bn-1 av-1; do
  $PG -c "INSERT INTO user_cosmetics (user_id, cosmetic_id, source) SELECT id, '$c', 'test' FROM users WHERE email = '$MAIL'" >/dev/null
done

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_11c.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "a new account owns Pantera plus what it obtained, wears nothing" has "start owned=av-1,bn-1,nk-pantera equipped={}"
check "the inventory shows the two obtained cosmetics" has "inventory banners=1 avatars=1"
check "equip apodo + avatar + estandarte: 3 outlined, 3 saved by the server" has "equipped-ui 3 server=avatar,banner,nickname"
check "after a reload the 3 are still worn (saved)" has "after-reload pressed=3 outline=3"
check "a brand-new browser session of the same user sees them too" has "new-session server=avatar,banner,nickname"
check "clicking the equipped avatar unequips it, and the server forgets it" has "unequip-avatar ui=2 server=banner,nickname"
check "after a reload the avatar stays off" has "after-reload2 pressed=2"
check "wearing a cosmetic the player does not own is refused" has "not-owned 403"
check "an unknown cosmetic and a wrong category are refused" has "bad-id 400 bad-category 400"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
