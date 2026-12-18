#!/bin/bash
# UI check of Phase 8E in a real browser (headless Chromium, Playwright), signed in as the admin.
#   - screenshots of /mapa: official tree, "comunidad" tab, a community challenge (detail + briefing),
#     the upload form, the admin "retos" tab;
#   - on a THROW-AWAY template (uploaded here through POST /admin/templates/upload-machine, never a real
#     one) it clicks "deshabilitar", "habilitar" and "eliminar" and checks the database after each step.
# Cleanup: the throw-away template row (and its audit rows), its files in MinIO and in the cache.
# Screenshots go to $OUT (default: a temporary directory; printed at the end).
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   scripts/infra-tests/ui-8e.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-8e}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
# Next listens on the container's own address (HOSTNAME), not on loopback.
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')

RND=$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n')
NAME=e2e-ui-$RND
PWA=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')
ADMIN_EMAIL=$(grep -m1 "^ADMIN_EMAIL=" .env | cut -d= -f2- | tr -d '\r'); ADMIN_EMAIL=${ADMIN_EMAIL:-adminErick@uchm.com}   # el mismo administrador que el backend
TA=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"identifier\":\"$ADMIN_EMAIL\",\"password\":\"$PWA\"}" | sed -nE 's/.*"access_token":"([^"]+)".*/\1/p')
[ -n "$TA" ] || { echo "admin login failed"; exit 1; }
mkdir -p "$E2E_TMP/up"
printf 'FROM python:3.12-slim-bookworm\nCMD ["python","-m","http.server","8080"]\n' > "$E2E_TMP/up/Dockerfile"
R=$(curl -s -X POST $API/admin/templates/upload-machine -H "Authorization: Bearer $TA" -F "name=$NAME" \
  -F "context_slug=$NAME" -F difficulty=easy -F "dockerfile=@$E2E_TMP/up/Dockerfile")
TID=$(echo "$R" | sed -nE 's/.*"template":\{"id":"([^"]+)".*/\1/p')
cleanup() {
  [ -n "${TID:-}" ] && $PG -c "delete from audit_logs where metadata->>'template_id'='$TID';
    delete from flags where template_id='$TID'; delete from lab_templates where id='$TID'" >/dev/null
  MSYS_NO_PATHCONV=1 docker compose exec -T minio sh -c \
    'export MC_HOST_e2e="http://$MINIO_ROOT_USER:$MINIO_ROOT_PASSWORD@localhost:9000"; mc --config-dir /tmp/.mc rm -r --force "e2e/'"$MINIO_BUCKET"'/labs/'"$NAME"'/"' >/dev/null 2>&1
  MSYS_NO_PATHCONV=1 docker compose exec -T backend rm -rf "/labs/$NAME" >/dev/null 2>&1
}
trap cleanup EXIT
check "throw-away template uploaded ($NAME)" test -n "$TID"
[ -n "$TID" ] || { echo "     $R"; summary; exit 1; }

LIVE=$($PG -c "select count(*) from lab_templates where deleted_at is null")   # before the UI deletes the throw-away one
NOFLAG=$($PG -c "select count(*) from lab_templates t where deleted_at is null and not exists (select 1 from flags f where f.template_id = t.id)")
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e ADMIN_PASSWORD="$PWA" -e ADMIN_EMAIL="$ADMIN_EMAIL" \
  -e TMP_NAME="$NAME" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" sh -c \
  'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_8e.py' 2>&1)
echo "$RES" | sed 's/^/     /'
val() { echo "$RES" | sed -nE "s/^$1 (.*)$/\1/p"; }
check "login in the browser" test "$(val login)" = 200
check "community tab lists cards with an author" test "$(val community-cards)" -ge 1
check "no email on the community tab" test "$(val community-email-shown)" = 0
check "detail panel shows the author" test "$(val detail-author)" = ok
check "briefing card opens the real lab" test "$(val briefing-real-lab)" = ok
check "upload form open, admin eligible" test "$(val upload-form)" = ok
check "admin retos tab: one delete button per template" test "$(val admin-delete-buttons)" = "$LIVE"
check "\"+ flag\" only on templates without a flag" test "$(val add-flag-buttons)" = "$NOFLAG"
check "throw-away template (no flag) offers \"+ flag\"" test "$(val tmp-has-add-flag)" = ok
check "click compartir / hacer dedicado" test "$(val ui-share)/$(val ui-unshare)" = ok/ok
check "click deshabilitar: row marked" test "$(val ui-disable)" = ok
check "click habilitar: mark gone" test "$(val ui-enable)" = ok
check "click eliminar: confirmation says it cannot be undone" test "$(val ui-delete-confirm)" = ok
check "click eliminar: row gone, notice shown" test "$(val ui-delete-row-gone)/$(val ui-delete-notice)" = ok/ok
check "no page error" sh -c "echo '$(val page-errors)' | grep -q '^0 '"
check "database: audit disable, enable, delete for the throw-away template" test \
  "$($PG -c "select string_agg(action, ',' order by timestamp) from audit_logs where metadata->>'template_id'='$TID'")" = \
  "template.disable,template.enable,template.delete"
check "database: deleted, inactive" test "$($PG -c "select deleted_at is not null and not is_active from lab_templates where id='$TID'")" = t
check "database: left dedicated after the toggles" test "$($PG -c "select shared from lab_templates where id='$TID'")" = f
echo "screenshots: $OUT"
summary
