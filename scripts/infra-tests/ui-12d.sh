#!/bin/bash
# UI check of Phase 12D (admin "usuarios" tab: nickname, no self-switch-off, confirmation for admins, errors)
# in a real browser (headless Chromium, Playwright). Throw-away accounts: e2e_ui12f (admin in the database) and
# e2e_ui12g (user, nickname e2e_ui12g). Everything it created is removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12d.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12d}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12d-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui12f e2e_ui12g; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui12f@ops.range','e2e_ui12g@ops.range')"
  $PG -c "DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui12f / e2e_ui12g"
  for U in e2e_ui12f e2e_ui12g; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui12f e2e_ui12g; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
$PG -c "UPDATE users SET nickname = 'e2e_ui12f', role = 'admin' WHERE email = 'e2e_ui12f@ops.range';
        UPDATE users SET nickname = 'e2e_ui12g' WHERE email = 'e2e_ui12g@ops.range'" >/dev/null
MYID=$($PG -c "select id from users where email = 'e2e_ui12f@ops.range'" | head -n1)

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -e MYID="$MYID" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12d.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "the list shows the nickname with the email below, and marks the own row" has "nickname-row=yes self-marker=yes"
check "the own row has no switch" has "self-switch=0"
check "switching another account off works and shows 'desactivado'" has "toggled off=yes"
check "switching it back on works" has "toggled on=yes"
check "the server refuses a self switch-off (400) and keeps the account active" has "self api=400 active=yes"
check "a load failure shows the error and a retry brings the list back" has "load-error=yes retry=yes"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
