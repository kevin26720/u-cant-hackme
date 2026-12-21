#!/bin/bash
# UI check of Phase 28 (/documentation: the user guide and its accesses) in a real
# browser (headless Chromium, Playwright). Throw-away player e2e_ui28p, removed at the end. See
# scripts/infra-tests/ui/ui_28.py for what it measures.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] [SIZES=1920x1080,1366x768] scripts/infra-tests/ui-28.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-28}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
PW='E2e-ui16-Pass-5821!'
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"e2e_ui28p\",\"password\":\"$PW\",\"primaryEmail\":\"e2e_ui28p@ops.range\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear e2e_ui28p en Logto"; exit 1; }
cleanup() {
  local US="select id from users where email = 'e2e_ui28p@ops.range'"
  $PG -c "DELETE FROM user_flags WHERE user_id IN ($US); DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US); DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui28p"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username e2e_ui28p "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me
$PG -c "UPDATE users SET nickname = 'e2e_ui28p' WHERE email = 'e2e_ui28p@ops.range'" >/dev/null
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" -e PLAYER=e2e_ui28p \
  -e PW="$PW" "${ENVSZ[@]}" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_28.py' 2>&1)
echo "$RES" | sed 's/^/     /'
has() { echo "$RES" | grep -qF -- "$1"; }
for s in $(echo "${SIZES:-1366x768,1920x1080,2560x1440}" | tr ',' ' '); do
  check "the guide shows its title, all sections, no horizontal overflow and every image loaded ($s)" has "doc $s: ok=True"
  check "every index link lands on its section ($s)" has "anchors $s: ok=True"
done
check "the landing nav leads to the guide" has "landing: ok=True"
check "Ajustes leads to the guide and Volver returns to Ajustes" has "ajustes: ok=True"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
