#!/bin/bash
# UI check of Phase 13A (quick access with Google / GitHub on /login and the mandatory nickname) in a real browser
# (headless Chromium, Playwright). The providers are stubbed at the network edge: the browser really leaves for
# them (the URL is checked) but nobody signs in to Google. Throw-away accounts: e2e_ui13a (an old account WITHOUT
# a nickname) and e2e_ui13b (has one). Everything it created is removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-13a.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-13a}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui13a-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui13a e2e_ui13b; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui13a@ops.range','e2e_ui13b@ops.range')"
  # tickets first: their answers and notes point at the admin account
  $PG -c "DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui13a / e2e_ui13b"
  for U in e2e_ui13a e2e_ui13b; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui13a e2e_ui13b; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
# 13a stays WITHOUT a nickname (an account from before they existed); 13b has one (to test "already taken")
$PG -c "UPDATE users SET nickname = NULL WHERE email = 'e2e_ui13a@ops.range';
        UPDATE users SET nickname = 'e2e_ui13b' WHERE email = 'e2e_ui13b@ops.range'" >/dev/null

run_ui() {  # $1 = phase
  MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" -e PHASE="$1" \
    -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
    sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_13a.py' 2>&1
}
RES=$(run_ui 1)
# e2e_ui13b was signed in (state.json) with a nickname; now it loses it while its session stays open
$PG -c "UPDATE users SET nickname = NULL WHERE email = 'e2e_ui13b@ops.range'" >/dev/null
RES2=$(run_ui 2)
rm -f "$OUT/state.json"   # holds session cookies of a throw-away account
RES="$RES
$RES2"
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "Google and GitHub are active links; SSO is disabled" has "buttons google=link github=link sso=disabled"
check "Google sends the browser to the provider with client_id, redirect_uri, state and PKCE, and no secret" has "google redirect=ok"
check "GitHub sends the browser to the provider with client_id, redirect_uri and state, and no secret" has "github redirect=ok"
check "a callback with a state this browser never got is refused, with no session" has "forged state: login error=yes session=no"
check "the user cancelling at the provider is explained" has "cancelled message=yes"
check "an old account without a nickname gets NO session at login and lands on the nickname step" has "legacy login: step=yes session=no"
check "the step validates: too short, reserved word, already taken" has "validation short=yes reserved=yes taken=yes"
check "a free nickname is accepted, opens the session and leaves the user in the app" has "nickname saved: app=yes session=yes nickname=yes"
check "an already open session of an old account is sent to the step by the backend (403 NICKNAME_REQUIRED)" has "open session: redirected=yes"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
