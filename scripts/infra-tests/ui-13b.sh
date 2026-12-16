#!/bin/bash
# UI check of Phase 13B (password recovery WITHOUT e-mail, change password and link providers from Settings,
# login-problem reports and their private admin module, user deletion) in a real browser (headless Chromium,
# Playwright). Throw-away accounts: e2e_ui14r (registers through the UI), e2e_ui14a (admin in the database) and
# e2e_ui14v (the one the admin deletes). Everything it created is removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-13b.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-13b}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui13b-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui14a e2e_ui14v; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  # the account the test registered through the UI: its Logto id is in the local row
  local RL; RL=$($PG -c "select logto_id from users where email = 'e2e_ui14r@ops.range'")
  local US="select id from users where email in ('e2e_ui14r@ops.range','e2e_ui14a@ops.range','e2e_ui14v@ops.range')"
  $PG -c "DELETE FROM access_reports WHERE affected_email = 'victima-e2e@ops.range';
          DELETE FROM audit_logs WHERE user_id IN ($US) OR metadata->>'deleted_email' = 'e2e_ui14v@ops.range';
          DELETE FROM account_security WHERE logto_id = '$RL' OR logto_id = '${LIDS[e2e_ui14a]}';
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui14r / e2e_ui14a / e2e_ui14v"
  for L in "$RL" "${LIDS[e2e_ui14a]}" "${LIDS[e2e_ui14v]}"; do [ -n "$L" ] && curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$L"; done
}
trap cleanup EXIT
for U in e2e_ui14a e2e_ui14v; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
$PG -c "UPDATE users SET nickname = 'e2e_ui14a', role = 'admin' WHERE email = 'e2e_ui14a@ops.range';
        UPDATE users SET nickname = 'e2e_ui14v' WHERE email = 'e2e_ui14v@ops.range'" >/dev/null
VICTIM_ID=$($PG -c "select id from users where email = 'e2e_ui14v@ops.range'")
# something the victim "did", to see it disappear with the account
$PG -c "INSERT INTO audit_logs (user_id, action, module, status) VALUES ('$VICTIM_ID', 'retos.start', 'retos', 200)" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_13b.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "registering shows the recovery code first; it cannot be dismissed until the box is ticked" has "register code=yes gated=yes continued=yes"
check "forgot-password: wrong code and unknown e-mail get the SAME message" has "forgot failures same=yes"
check "forgot-password with the real code sets the new password and shows a NEW code" has "reset new-code=yes login-new=200 login-old=401"
check "the used code no longer works" has "old code refused=yes"
check "Settings: change password (needs the current one) and regenerate the code" has "settings change=yes wrong-current=yes regenerate=yes"
check "Settings: Google/GitHub appear as link-mode links" has "settings link-mode=yes"
check "the 'account already exists' notice offers support and the modal sends a typed report" has "notice=yes modal=yes sent=yes"
check "a regular user is sent away from /admin/accesos and the API says 403" has "player redirected=yes api=403"
check "the admin sees the link, the report with all its data, and marks it resolved" has "admin link=yes report=yes data=yes resolved=yes"
check "the admin deletes a user from the users tab" has "delete row-gone=yes"
check "no page errors" has "errors 0"
# the database side
n=$($PG -c "select count(*) from users where id = '$VICTIM_ID'")
check "the deleted user and their activity are gone from the database" test "$n" = 0
a=$($PG -c "select count(*) from audit_logs where action = 'admin.user_delete' and metadata->>'deleted_email' = 'e2e_ui14v@ops.range' and actor_role = 'admin'")
check "the deletion is in the audit trail, done by an admin" test "$a" = 1
r=$($PG -c "select count(*) from audit_logs where action = 'retos.start' and user_id is null and module = 'retos'")
check "the victim's old audit rows stay, anonymised" test "$r" -ge 1
lg=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[e2e_ui14v]}")
check "the Logto identity of the deleted user is gone too" test "$lg" = 404
echo "     screenshots: $OUT"
summary
