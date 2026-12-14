#!/bin/bash
# UI check of Phase 11E (the ranking shows the real monthly points and what each player wears) in a real browser (headless Chromium,
# Playwright). It creates a throw-away player (e2e_ui11e, in Logto and Postgres), gives it chests straight in
# the database (no points involved), opens them from the real screen and checks the animation stages, the
# counters, the points and the reduced-motion path. Everything it created is removed at the end.
# See scripts/infra-tests/ui/ui_11e.py for what it measures. Screenshots go to $OUT.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-11e.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-11e}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui11e-Pass-4821!'
U=e2e_ui11e; MAIL=e2e_ui11e@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  local US="select id from users where email = '$MAIL'"
  $PG -c "DELETE FROM user_flags WHERE user_id IN ($US);
          DELETE FROM flags WHERE template_id IN (select id from lab_templates where name like '[ui-11e]%');
          DELETE FROM lab_templates WHERE name like '[ui-11e]%';
          DELETE FROM user_chests WHERE user_id IN ($US);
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
$PG -c "UPDATE users SET nickname = 'e2e_ui11e' WHERE email = '$MAIL'" >/dev/null
# Two cosmetics the player "obtained" and one solved challenge worth 100 points, this month.
for c in bn-1 av-1; do
  $PG -c "INSERT INTO user_cosmetics (user_id, cosmetic_id, source) SELECT id, '$c', 'test' FROM users WHERE email = '$MAIL'" >/dev/null
done
TPL=$($PG -c "INSERT INTO lab_templates (name, docker_image, category, difficulty) VALUES ('[ui-11e] reto', 'ui11e/reto', 'web', 'easy') RETURNING id" | head -n1)
FL=$($PG -c "INSERT INTO flags (template_id, flag_hash, points) VALUES ('$TPL', 'x', 100) RETURNING id" | head -n1)
$PG -c "INSERT INTO user_flags (user_id, flag_id, points_awarded) SELECT id, '$FL', 100 FROM users WHERE email = '$MAIL'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_11e.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "nothing worn: the row has the green circle with the initial, no apodo, no estandarte, 100 real points" has "clean row=E2E_UI11E points=100 initial=E apodo=0 banner=0"
check "equipping in /recompensas and going to /ranking (no reload) shows the apodo, the estandarte and the avatar" has "equipped row apodo=1 banner=1 avatar=1"
check "the board is ordered by points, highest first" has "ordered yes"
check "the podium shows the player with their medal and the empty places wait" has "podium filled=1 empties-ok yes"
check "the 'TOP X MENSUAL' line follows the real position" has "top-line yes"
check "after a reload on /ranking it is still dressed (saved by the server)" has "after-reload apodo=1 banner=1 avatar=1"
check "unequipping in /recompensas leaves the row clean again" has "unequipped row apodo=0 banner=0 initial=E"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
