#!/bin/bash
# UI check of Phase 12G (the player's ticket history in /ajustes and the red "!" badges of the sidebar) in a real
# browser (headless Chromium, Playwright). Throw-away accounts: e2e_ui12k (player) and e2e_ui12l (admin in the
# database). Everything it created, tickets included, is removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12g.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12g}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12g-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui12k e2e_ui12l; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui12k@ops.range','e2e_ui12l@ops.range')"
  # tickets first: their answers and notes point at the admin account
  $PG -c "DELETE FROM tickets WHERE user_id IN ($US);
          DELETE FROM ticket_notes WHERE author_id IN ($US);
          DELETE FROM ticket_messages WHERE author_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui12k / e2e_ui12l"
  for U in e2e_ui12k e2e_ui12l; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui12k e2e_ui12l; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
$PG -c "UPDATE users SET nickname = 'e2e_ui12k' WHERE email = 'e2e_ui12k@ops.range';
        UPDATE users SET nickname = 'e2e_ui12l', role = 'admin' WHERE email = 'e2e_ui12l@ops.range'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12g.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "both logins" has "login player=200 admin=200"
check "AJUSTES has no badge and RECOMPENSAS has none either (no chests; points do not count)" has "badges start ajustes=0 recompensas=0"
check "the soporte card has 'Historial de Tickets' at its bottom-right corner" has "history button=yes corner=yes"
check "the empty history says so" has "empty=yes"
check "after an admin answers, AJUSTES shows the red '!' (and the history marks the ticket as new)" has "badge after reply ajustes=1 new-marker=yes"
check "opening the ticket shows the answer and its picture, never the internal note" has "answer=yes image=yes note-leak=no"
check "reading it clears the badge, also after a reload" has "badge cleared=yes reload=0"
check "RECOMPENSAS lights up with a chest to open and goes out when there is none" has "chest badge on=1 off=0"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
