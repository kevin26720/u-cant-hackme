#!/bin/bash
# UI check of Phase 14 (post-challenge satisfaction survey + the admin "Satisfacción" tab) in a real browser
# (headless Chromium, Playwright). Throw-away accounts: e2e_ui17p (answers the survey), e2e_ui17s (skips it),
# e2e_ui17m (moderador) and e2e_ui17a (admin). Both players solve one challenge of the tree; the flag is read from
# challenges/tree/out/index.json and only passed to the browser (never printed). Everything created is removed.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-14.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-14}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
TITLE=${NODE_TITLE:-Cadena de custodia}
SLUG=${NODE_SLUG:-cadena-de-custodia}
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
FLAG=$(MSYS_NO_PATHCONV=1 docker run --rm -v "$ROOT/challenges/tree/out:/o:ro" -e SLUG="$SLUG" node:22-alpine node -e '
const c = require("/o/index.json").find((x) => x.slug === process.env.SLUG); process.stdout.write(c ? c.flag : "");')
[ -n "$FLAG" ] || { echo "no flag for $SLUG in challenges/tree/out/index.json (run challenges/tree/publish.sh)"; exit 1; }

PW='E2e-ui14-Pass-5821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui17p e2e_ui17s e2e_ui17m e2e_ui17a; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email like 'e2e_ui17%@ops.range'"
  $PG -c "DELETE FROM challenge_surveys WHERE user_id IN ($US); DELETE FROM user_flags WHERE user_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US); DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui17*"
  for U in e2e_ui17p e2e_ui17s e2e_ui17m e2e_ui17a; do [ -n "${LIDS[$U]}" ] && curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui17p e2e_ui17s e2e_ui17m e2e_ui17a; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me
done
$PG -c "UPDATE users SET nickname = 'e2e_ui17p' WHERE email = 'e2e_ui17p@ops.range';
        UPDATE users SET nickname = 'e2e_ui17s' WHERE email = 'e2e_ui17s@ops.range';
        UPDATE users SET nickname = 'e2e_ui17m', role = 'moderador' WHERE email = 'e2e_ui17m@ops.range';
        UPDATE users SET nickname = 'e2e_ui17a', role = 'admin' WHERE email = 'e2e_ui17a@ops.range'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -e NODE_TITLE="$TITLE" -e NODE_KEY="tree-$SLUG" -e FLAG="$FLAG" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_14.py' 2>&1)
RES=${RES//"$FLAG"/<flag>}
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "the intro banner shows once and stays closed" has "banner shown=yes closed=yes after-reload=no"
check "after the correct flag the celebration comes first; the survey never overlaps it" has "celebration=yes survey-during=no"
check "the survey opens only after every animation is over, with the 5 questions and a visible skip" has "survey after=yes questions=yes skip=yes"
check "answering needs the closed questions, then thanks" has "send-disabled=yes sent=yes"
check "the answer is stored once (and the player is not asked again on a replay)" has "api pending-after=false"
check "another player can skip: a skip is stored and not asked again" has "skip stored=yes pending-after=false"
check "moderador: no Satisfacción tab and the API says 403" has "moderador tab=no api=403"
check "admin: Satisfacción tab with KPIs and charts" has "admin tab=yes kpis=yes charts=yes answered-ok=yes"
check "admin: filter by challenge" has "admin filter=yes"
check "no page errors" has "errors 0"
a=$($PG -c "select count(*) from challenge_surveys s join users u on u.id = s.user_id where u.email = 'e2e_ui17p@ops.range' and not s.skipped and s.satisfaction = 4")
check "the survey row is in the database" test "$a" = 1
k=$($PG -c "select count(*) from challenge_surveys s join users u on u.id = s.user_id where u.email = 'e2e_ui17s@ops.range' and s.skipped")
check "the skip row is in the database" test "$k" = 1
echo "     screenshots: $OUT"
summary
