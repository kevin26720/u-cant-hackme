#!/bin/bash
# UI check of Phase 12A (/comunidad without burned-in data) in a real browser (headless Chromium, Playwright).
# It creates two throw-away players (e2e_ui12a, a normal user, and e2e_ui12b, promoted to admin in the
# database) and checks: the empty state, the PUBLICAR button + counter, the image validations, publishing
# with a picture, the badge only when equipped, reactions, comments, USUARIOS DESTACADOS and
# MODERADORES ACTIVOS. Everything it created is removed at the end. Screenshots go to $OUT.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12a.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12a}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12a-Pass-4821!'
M=$(logto_m2m)
declare -A LIDS
for U in e2e_ui12a e2e_ui12b; do
  LIDS[$U]=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$U@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  [ -n "${LIDS[$U]}" ] || { echo "no se pudo crear $U en Logto"; exit 1; }
done
cleanup() {
  local US="select id from users where email in ('e2e_ui12a@ops.range','e2e_ui12b@ops.range')"
  $PG -c "DELETE FROM community_posts WHERE author_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US);
          DELETE FROM user_cosmetics WHERE user_id IN ($US);
          DELETE FROM user_equipped_cosmetics WHERE user_id IN ($US);
          DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui12a / e2e_ui12b"
  for U in e2e_ui12a e2e_ui12b; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/${LIDS[$U]}"; done
}
trap cleanup EXIT
for U in e2e_ui12a e2e_ui12b; do
  T=$(user_token username $U "$PW")
  curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
done
$PG -c "UPDATE users SET nickname = 'e2e_ui12a' WHERE email = 'e2e_ui12a@ops.range';
        UPDATE users SET nickname = 'e2e_ui12b', role = 'admin' WHERE email = 'e2e_ui12b@ops.range'" >/dev/null
UA=$($PG -c "select id from users where email = 'e2e_ui12a@ops.range'" | head -n1)

$PG -c "INSERT INTO user_cosmetics (user_id, cosmetic_id, source) VALUES ('$UA', 'bd-1', 'test')" >/dev/null
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -e UA="$UA" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12a.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "empty feed: empty state, no burned-in data, both sidebar titles kept" has "empty state=1 lorem=0 destacados=1 moderadores=1 sidebar-empty=2"
check "the PUBLICAR button and the character counter exist; textarea capped at 1000" has "box publish=1 counter=0/1000 maxlength=1000"
check "a GIF is refused with a clear message" has "bad-type alert=Formato no permitido"
check "an image over 2 MB is refused with a clear message" has "too-big alert=La imagen supera"
check "publishing with a valid picture shows the post, the picture loads and there is no share button" has "published posts=1 image-loaded=yes share=0"
check "without a badge equipped the avatar shows no badge (green initial circle)" has "no-badge badge=0 initial=E"
check "USUARIOS DESTACADOS shows the real count" has "destacados row=e2e_ui12a 1 post"
check "reactions persist after a reload" has "reaction laugh=1 after-reload=1"
check "a comment is saved and counted" has "comment count=1 after-reload=1"
check "the equipped badge shows on the post (and only then)" has "equipped badge=1"
check "no active admin until one is on the platform" has "moderadores before=none"
check "an admin on the platform appears in MODERADORES ACTIVOS (a normal user does not)" has "moderadores after=e2e_ui12b user-listed=0"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
