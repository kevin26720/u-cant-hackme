#!/bin/bash
# UI check of Phase 12F (support tickets: the report form now reaches the server, and the admin "soporte" tab with
# its table, the management modal and the internal notes) in a real browser (headless Chromium, Playwright).
# Throw-away accounts: e2e_ui12i (player) and e2e_ui12j (admin in the database). Everything it created, tickets
# included, is removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12f.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12f}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12f-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui12i e2e_ui12j; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui12i@ops.range','e2e_ui12j@ops.range')"
  # tickets first: their answers and notes point at the admin account
  $PG -c "DELETE FROM tickets WHERE user_id IN ($US);
          DELETE FROM ticket_notes WHERE author_id IN ($US);
          DELETE FROM ticket_messages WHERE author_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui12i / e2e_ui12j"
  for U in e2e_ui12i e2e_ui12j; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui12i e2e_ui12j; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
$PG -c "UPDATE users SET nickname = 'e2e_ui12i' WHERE email = 'e2e_ui12i@ops.range';
        UPDATE users SET nickname = 'e2e_ui12j', role = 'admin' WHERE email = 'e2e_ui12j@ops.range'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12f.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "both logins" has "login player=200 admin=200"
check "the report form sends the ticket to the server (it shows its number)" has "player sent number=yes mine=1"
check "the admin table lists it (code, requester, subject) with the 'Gestionar' button" has "table row=yes manage=yes"
check "the priority can be changed to Alta from the table and the server keeps it" has "priority api=alta"
check "the modal shows the number, the subject, the state and the user's message with their ticket count" has "modal header=yes subject=yes state=Pendiente message=yes counter=yes"
check "the ticket can be assigned to an admin" has "assigned=yes"
check "an internal note is saved and the yellow dot appears" has "note saved=yes dot=yes"
check "an answer with an image is saved and the image loads" has "reply saved=yes image=yes"
check "the ticket closes (and blocks replying) and reopens" has "closed=yes reply-disabled=yes reopened=yes"
check "the player sees the answer but never the internal note, and has no access to the desk" has "player replies=1 notes-leak=no admin-list=403 admin-note=403"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
