#!/bin/bash
# UI check of Phase 12E (report / support points) in a real browser (headless Chromium, Playwright).
# Throw-away player e2e_ui12h: opens the report link of a challenge, /eventos, /ranking, /recompensas and
# /ajustes, checks the form (validation, origin, counter), sends one and checks the stored ticket.
# Since Phase 12F the ticket is stored by the server; the cleanup removes it. Screenshots go to $OUT.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12e.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12e}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12e-Pass-4821!'
U=e2e_ui12h; MAIL=e2e_ui12h@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  $PG -c "DELETE FROM tickets WHERE user_id IN (select id from users where email = '$MAIL');
          DELETE FROM audit_logs WHERE user_id IN (select id from users where email = '$MAIL');
          DELETE FROM user_presence WHERE user_id IN (select id from users where email = '$MAIL');
          DELETE FROM users WHERE email = '$MAIL'" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
$PG -c "UPDATE users SET nickname = 'e2e_ui12h' WHERE email = '$MAIL'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12e.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "a challenge has its report link, apart from the VPN / Intentar actions" has "retos link=1"
check "the form shows the origin (area · challenge) and refuses an empty submit" has "retos form origin=yes empty-errors=2"
check "eventos, ranking and recompensas have exactly one general report link each" has "links eventos=1 ranking=1 recompensas=1"
check "ajustes has a 'soporte' section with its button" has "ajustes section=1 button=1"
check "the form is not shrunk by the zoomed screens (readable size)" has "modal-size ok"
check "a valid report is sent and the ticket is stored open, with its origin and a timestamp" has "sent code=yes stored status=open module=ranking"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
