#!/bin/bash
# UI check of Phase 12B (admin panel: new "instancias" and "auditoría" tabs; legacy /users, /instances, /audit gone)
# in a real browser (headless Chromium, Playwright). It creates a throw-away admin (e2e_ui12c, Logto + Postgres),
# a fake running instance and an audit row, and removes everything at the end. Never destroys a real lab.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-12b.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-12b}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

PW='E2e-ui12b-Pass-4821!'
U=e2e_ui12c; MAIL=e2e_ui12c@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  $PG -c "DELETE FROM lab_instances WHERE template_id IN (select id from lab_templates where name like '[ui-12b]%');
          DELETE FROM lab_templates WHERE name like '[ui-12b]%';
          DELETE FROM audit_logs WHERE action = 'ui12b.test' OR user_id IN (select id from users where email = '$MAIL');
          DELETE FROM users WHERE email = '$MAIL'" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
$PG -c "UPDATE users SET nickname = 'e2e_ui12c', role = 'admin' WHERE email = '$MAIL'" >/dev/null
TPL=$($PG -c "INSERT INTO lab_templates (name, docker_image, category, difficulty) VALUES ('[ui-12b] reto', 'ui12b/reto', 'web', 'easy') RETURNING id" | head -n1)
$PG -c "INSERT INTO lab_instances (user_id, template_id, vpn_ip, expires_at, status) SELECT id, '$TPL', '172.20.99.9', now() + interval '1 hour', 'running' FROM users WHERE email = '$MAIL'" >/dev/null
$PG -c "INSERT INTO audit_logs (user_id, action, metadata) SELECT id, 'ui12b.test', '{\"nota\":\"fila de prueba\"}' FROM users WHERE email = '$MAIL'" >/dev/null

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_12b.py' 2>&1)
echo "$RES" | sed 's/^/     /'

has() { echo "$RES" | grep -qF -- "$1"; }
check "login" has "login 200"
check "the admin panel starts on instancias and the tab order is instancias, auditoría, usuarios, eventos, retos, subir reto" has "tabs instancias,auditoría,usuarios,eventos,retos,subir reto"
check "instancias lists the running lab with its player and IP" has "instances row=1 ip=yes"
check "auditoría lists the action with its details" has "audit row=1 meta=yes"
check "usuarios, eventos and retos still open" has "other-tabs ok"
check "the legacy pages /users, /instances and /audit no longer exist (404)" has "legacy 404 404 404"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
