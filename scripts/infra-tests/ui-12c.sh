#!/bin/bash
# UI/API check of Phase 12C (audit trail of everything users and admins do) in a real browser (headless Chromium,
# Playwright). Two throw-away players: e2e_ui12d (user) and e2e_ui12e (admin in the database). The user posts,
# likes, changes a setting, submits a flag and tries an admin route (403); the admin creates and deletes an
# event; then the admin opens the "auditoría" tab and checks rows, the admin badge, the denied row and the
# filters. Everything it created is removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12c.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12c}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12c-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui12d e2e_ui12e; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui12d@ops.range','e2e_ui12e@ops.range')"
  $PG -c "DELETE FROM events WHERE title = '[ui-12c] evento';
          DELETE FROM community_posts WHERE author_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui12d / e2e_ui12e"
  for U in e2e_ui12d e2e_ui12e; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui12d e2e_ui12e; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
$PG -c "UPDATE users SET nickname = 'e2e_ui12d' WHERE email = 'e2e_ui12d@ops.range';
        UPDATE users SET nickname = 'e2e_ui12e', role = 'admin' WHERE email = 'e2e_ui12e@ops.range'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12c.py' 2>&1)
echo "$RES" | sed 's/^/     /'
SECRET=$($PG -c "SELECT count(*) FROM audit_logs WHERE metadata::text LIKE '%ui12c-flag-secret%'")

has() { echo "$RES" | grep -qF -- "$1"; }
check "login of both" has "login 200 200"
check "the actions of the player appear with their module (retos, comunidad, ajustes)" has "user rows retos=1 comunidad=2 ajustes=1"
check "the admin's event creation and deletion appear with the admin badge" has "admin rows=2 badge=yes"
check "a refused attempt on an admin route is recorded as denied" has "denied=1"
check "the filter 'solo admins' leaves only admin rows" has "only-admins all-admin=yes"
check "the module filter 'comunidad' leaves only community rows" has "module-filter only-comunidad=yes"
check "the submitted flag is never stored" test "$SECRET" = "0"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
