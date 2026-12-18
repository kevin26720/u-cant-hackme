#!/bin/bash
# UI check of Phase 10A (the "eventos" screen: proportion, no example data, Quito time) in a real browser
# (headless Chromium, Playwright). The screen needs a session, so it creates a throw-away player
# (e2e_ui10a, in Logto and Postgres) and removes it at the end, together with three throw-away events
# (title prefix "[ui-10a]") placed around the current week; both go away also on failure. It refuses to run
# if the platform already has events of its own (it would not be "empty" and it would not touch them).
# See scripts/infra-tests/ui/ui_10a.py for what it measures.
# Screenshots go to $OUT (default: a temporary directory), named <TAG>-<state>-<size>-<page>.png.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] [SIZES=1920,1366,z50-1920] scripts/infra-tests/ui-10a.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-10a}
TAG=${TAG:-after}
SIZES=${SIZES:-1920,1366,z50-1920}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

[ "$($PG -c "SELECT count(*) FROM events WHERE title NOT LIKE '[ui-10a]%'")" = 0 ] || { echo "the platform has real events: not touching it"; exit 1; }

PW='E2e-ui10a-Pass-4821!'
U=e2e_ui10a; MAIL=e2e_ui10a@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  $PG -c "DELETE FROM events WHERE title LIKE '[ui-10a]%'" >/dev/null
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
  local US="select id from users where email = '$MAIL'"
  $PG -c "delete from audit_logs where user_id in ($US); delete from user_flags where user_id in ($US);
          delete from user_hint_reveals where user_id in ($US); delete from user_lab_unlocks where user_id in ($US);
          delete from lab_instances where user_id in ($US); delete from users where email = '$MAIL'" >/dev/null \
    || echo "AVISO: la limpieza falló; revisa $MAIL"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
$PG -c "UPDATE users SET nickname = '$U' WHERE email = '$MAIL'" >/dev/null   # sin apodo el login no abre la app

run() { # run <state>
  MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" -e SIZES="$SIZES" \
    -e STATE="$1" -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
    sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_10a.py' 2>&1
}

echo "== empty"
EMPTY=$(run empty); echo "$EMPTY" | sed 's/^/     /'

# Three events: live (started two days ago, ends in two days), upcoming (tomorrow) and live with no end.
$PG -c "INSERT INTO events (title, description, starts_at, ends_at, is_active) VALUES
  ('[ui-10a] Evento en curso',  'Evento temporal de la prueba de interfaz.', now() - interval '2 days',  now() + interval '2 days', true),
  ('[ui-10a] Evento proximo',   'Aun no empieza.',                           now() + interval '1 day',   now() + interval '3 days', true),
  ('[ui-10a] Evento sin fin',   NULL,                                        now() - interval '1 hour',  NULL,                      true)" >/dev/null
# The no-end event also carries the 3 tasks, to look at the detail with its task cards (screenshot only).
$PG -c "UPDATE events SET tasks = '[{\"kind\":\"solve_challenges\",\"category\":\"web\",\"source\":\"any\",\"required\":3,\"points\":100,\"reward\":\"mystery\"},{\"kind\":\"solve_challenges\",\"category\":\"forensics\",\"source\":\"official\",\"required\":2,\"points\":80,\"reward\":\"common\"},{\"kind\":\"solve_challenges\",\"category\":\"crypto\",\"source\":\"community\",\"required\":1,\"points\":50,\"reward\":\"special\"}]'::jsonb WHERE title = '[ui-10a] Evento sin fin'" >/dev/null
echo "== events"
EVENTS=$(run events); echo "$EVENTS" | sed 's/^/     /'

for s in $(echo "$SIZES" | tr ',' ' '); do
  check "login in the browser ($s)" sh -c "echo '$EMPTY' | grep -q '^login $s 200$'"
  for st in empty events; do
    R=$( [ "$st" = empty ] && echo "$EMPTY" || echo "$EVENTS" )
    L=$(echo "$R" | grep "^page $s $st ")
    check "columns reach the bottom: gap <= the main's padding (14 px) and columns tall ($s, $st)" sh -c "echo '$L' | grep -qE 'gapBelowColumns=([0-9]|1[0-4]) columnsTall=True'"
    check "no horizontal overflow ($s, $st)" sh -c "echo '$L' | grep -q 'pageOverflow=False mainOverflow=False'"
    check "no example text ($s, $st)" sh -c "echo '$L' | grep -q 'example=\[\]'"
    check "today is the Quito date ($s, $st)" sh -c "echo '$L' | grep -q 'todayOK=True'"
    check "no page error ($s, $st)" sh -c "echo '$L' | grep -q 'errors 0$'"
  done
  check "empty: no banners, only the calendar card ($s)" sh -c "echo '$EMPTY' | grep '^page $s empty ' | grep -q 'banners=0 cards=1 '"
  check "events: 3 banners and 4 cards ($s)" sh -c "echo '$EVENTS' | grep '^page $s events ' | grep -q 'banners=3 cards=4 '"
  check "detail opens with its title, a clock and no invented tasks ($s)" sh -c "echo '$EVENTS' | grep '^detail $s ' | grep -q \"noTasksMessage=True overflow=False\""
done
echo "     screenshots: $OUT"
summary
