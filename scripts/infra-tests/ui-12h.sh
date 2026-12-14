#!/bin/bash
# UI check of Phase 12H (sidebar typography identical on every route, plus a read-only typography audit of the
# content) in a real browser (headless Chromium, Playwright). Throw-away admin account e2e_ui12m, removed at the end.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12h.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12h}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12h-Pass-4821!'
U=e2e_ui12m; MAIL=e2e_ui12m@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  $PG -c "DELETE FROM audit_logs WHERE user_id IN (select id from users where email = '$MAIL');
          DELETE FROM user_presence WHERE user_id IN (select id from users where email = '$MAIL');
          DELETE FROM users WHERE email = '$MAIL'" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
$PG -c "UPDATE users SET nickname = 'e2e_ui12m', role = 'admin' WHERE email = '$MAIL'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12h.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "every sidebar label has one single typography on all routes (eventos, ranking, comunidad, recompensas, ajustes, mapa, admin tabs)" has "variants=0"
check "that typography is JetBrains Mono, the one of /mapa" has "family=JetBrains Mono"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
