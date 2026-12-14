#!/bin/bash
# UI check of Phase 10B (creating an event from the admin panel, with its banner, and seeing it on /eventos)
# in a real browser (headless Chromium, Playwright). It creates a throw-away player (e2e_ui10b, in Logto and
# Postgres), makes it an admin by SQL, signs in as it with the browser set to Tokyo time, and creates three
# events through the real "nuevo evento" form. The player and every event with the title prefix "[ui-10b]"
# are removed at the end, also on failure. It refuses to run if the platform already has events of its own.
# See scripts/infra-tests/ui/ui_10b.py for what it measures.
# Screenshots go to $OUT (default: a temporary directory), named <TAG>-<page>.png.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-10b.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-10b}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

[ "$($PG -c "SELECT count(*) FROM events WHERE title NOT LIKE '[ui-10b]%'")" = 0 ] || { echo "the platform has real events: not touching it"; exit 1; }

PW='E2e-ui10b-Pass-4821!'
U=e2e_ui10b; MAIL=e2e_ui10b@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  $PG -c "DELETE FROM events WHERE title LIKE '[ui-10b]%'" >/dev/null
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
$PG -c "UPDATE users SET role = 'admin' WHERE email = '$MAIL'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_10b.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login as the admin" has "login 200"
check "the browser is not on Quito time (Tokyo)" has "browserZone Asia/Tokyo"
check "the picker offers clasico, radar and bandera, the classic one chosen" has 'picker {"values": ["clasico", "radar", "bandera"], "checked": "clasico"}'
for i in 0 1 2; do check "event $i created (201)" has "create $i 201"; done
check "the picker goes back to the classic banner after creating" has "pickerAfterCreate clasico"
check "the admin's list shows the three dates in Quito time" has 'adminListQuito [true, true, true]'
check "stored: radar event, banner and Quito dates" has "stored '[ui-10b] Radar en curso' banner=radar expected=radar startOK=True endOK=True"
check "stored: flag event, banner and Quito dates" has "stored '[ui-10b] Bandera proxima' banner=bandera expected=bandera startOK=True endOK=True"
check "stored: classic event, banner and no end" has "stored '[ui-10b] Clasico sin fin' banner=clasico expected=clasico startOK=True endOK=True"
check "/eventos draws the three banners" has "calendar banners=3"
check "radar banner on the calendar, label in Quito time" sh -c "echo \"\$0\" | grep \"banner '\[ui-10b\] Radar en curso'\" | grep -q 'src=/eventos/banners/radar.svg labelOK=True'" "$RES"
check "flag banner on the calendar, label in Quito time, bloqueado" sh -c "echo \"\$0\" | grep \"banner '\[ui-10b\] Bandera proxima'\" | grep -q 'src=/eventos/banners/bandera.svg labelOK=True.*(bloqueado)'" "$RES"
check "classic banner on the calendar, label in Quito time" sh -c "echo \"\$0\" | grep \"banner '\[ui-10b\] Clasico sin fin'\" | grep -q 'src=/evento-banner-activo.png labelOK=True'" "$RES"
check "each banner sits in its days' columns" has "columnsOK=True"
check "columns reach the bottom, no overflow" sh -c "echo \"\$0\" | grep -E 'calendar gap=([0-9]|1[0-4]) tall=True overflow=False'" "$RES"
check "detail: hero with the radar banner and a real clock" sh -c "echo \"\$0\" | grep '^detail ' | grep -q 'radar.svg.*El evento terminará en:'" "$RES"
check "no page error" has "errors 0"
echo "     screenshots: $OUT"
summary
