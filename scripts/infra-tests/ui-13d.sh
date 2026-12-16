#!/bin/bash
# UI check of Phase 13D (moderador restrictions: no password change, no Google/GitHub, reserved @uchm.com) in a real
# browser (headless Chromium, Playwright). Throw-away accounts e2e_ui16u (user), e2e_ui16m (moderador) and
# e2e_ui16a (admin), removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-13d.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-13d}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui13d-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui16u e2e_ui16m e2e_ui16a; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui16u@ops.range','e2e_ui16m@ops.range','e2e_ui16a@ops.range')"
  $PG -c "DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui16*"
  for U in e2e_ui16u e2e_ui16m e2e_ui16a; do [ -n "${LIDS[$U]}" ] && curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui16u e2e_ui16m e2e_ui16a; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me
done
$PG -c "UPDATE users SET nickname = 'e2e_ui16u' WHERE email = 'e2e_ui16u@ops.range';
        UPDATE users SET nickname = 'e2e_ui16m', role = 'moderador' WHERE email = 'e2e_ui16m@ops.range';
        UPDATE users SET nickname = 'e2e_ui16a', role = 'admin' WHERE email = 'e2e_ui16a@ops.range'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_13d.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "register with @uchm.com is refused (any case) and no account appears" has "register uchm=400 UCHM=400"
n=$($PG -c "select count(*) from users where lower(email) = 'falso-e2e@uchm.com'")
check "no account was created for the reserved address" test "$n" = 0
check "moderador Settings: notices instead of password form and provider links; APIs say 403" has "moderador notices=yes form=0 links=0 password-api=403 link-api=403"
check "admin Settings keeps the password form and the provider links" has "admin notices=no form=1 links=2"
check "player Settings keeps the password form and the provider links" has "player notices=no form=1 links=2"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
