#!/bin/bash
# UI check of Phase 9B ("mis retos", the upload form at 5/5, /ajustes and "menos animaciones") in a real
# browser (headless Chromium, Playwright). See scripts/infra-tests/ui/ui_9b.py for what it does.
# Creates a throw-away player (e2e_ui9b) with, by SQL: the upload requirement (a 300-point solve of an
# inactive test template), the forensics root solved (lit branches on the map), 5 community challenges of
# their own without files (one disabled by an admin), one rejected and one failed review. Everything is
# removed at the end (Logto and Postgres), so check-orphans stays at 0. No AI review is called.
# Screenshots go to $OUT (default: a temporary directory; printed at the end).
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   scripts/infra-tests/ui-9b.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-9b}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}

PW='E2e-ui9b-Pass-4821!'
U=e2e_ui9b; MAIL=e2e_ui9b@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
  local US="select id from users where email = '$MAIL'"
  local T="select id from lab_templates where author_id in ($US) or name like 'e2e-ui9b-%'"
  $PG -c "delete from user_flags where user_id in ($US) or flag_id in (select id from flags where template_id in ($T));
          delete from audit_logs where user_id in ($US);
          delete from flags where template_id in ($T); delete from lab_templates where id in ($T);
          delete from template_reviews where submitted_by in ($US); delete from user_hint_reveals where user_id in ($US);
          delete from user_lab_unlocks where user_id in ($US); delete from lab_instances where user_id in ($US);
          delete from users where email = '$MAIL'" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL"
  rm -rf "${E2E_TMP:?}/jar-"* 2>/dev/null
}
trap cleanup EXIT

T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
UID1=$($PG -c "select id from users where email='$MAIL'")
[ -n "$UID1" ] || { echo "el usuario no se provisionó"; exit 1; }
# Requirement (300 points) and the forensics root solved.
REQ=$($PG -c "insert into lab_templates (name, docker_image, is_active) values ('e2e-ui9b-req', 'static-artifact', false) returning id" | head -1)
$PG -c "with f as (insert into flags (template_id, flag_hash, points) values ('$REQ', 'x', 300) returning id)
        insert into user_flags (user_id, flag_id) select '$UID1', id from f" >/dev/null
$PG -c "insert into user_flags (user_id, flag_id) select '$UID1', f.id from flags f join lab_templates t on t.id = f.template_id
        where t.deleted_at is null and t.artifact_prefix like 'challenges/tree-cadena-de-custodia%' limit 1" >/dev/null
for i in 1 2 3 4 5; do
  $PG -c "with t as (insert into lab_templates (name, docker_image, difficulty, max_time_minutes, generated_by, author_id, delivery_mode, category)
          values ('e2e-ui9b-reto-$i', 'static-artifact', 'easy', 30, 'review', '$UID1', 'download', 'web') returning id)
          insert into flags (template_id, flag_hash, points) select id, 'x', 100 from t" >/dev/null
done
$PG -c "update lab_templates set admin_disabled = true, is_active = false where name = 'e2e-ui9b-reto-5'" >/dev/null
for st in completed failed; do
  $PG -c "insert into template_reviews (job_id, filename, status, stage, progress, submitted_by, request, reviewed_at, updated_at, message)
          values (gen_random_uuid()::text, 'x.bundle.json', '$st', '$st', 100, '$UID1', '{\"name\":\"e2e-ui9b-rev-$st\"}',
                  now() - interval '2 days', now() - interval '2 days', 'El reto no fue publicado')" >/dev/null
done

FRONT=$(docker compose ps -q frontend)
# Next listens on the container's own address (HOSTNAME), not on loopback.
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e PLAYER="$MAIL" \
  -e PW="$PW" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" sh -c \
  'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_9b.py' 2>&1)
echo "$RES" | sed 's/^/     /'
val() { echo "$RES" | sed -nE "s/^$1 (.*)$/\1/p"; }
check "login in the browser" test "$(val login)" = 200
check "\"mis retos\" sits to the right of \"subir reto\"" test "$(val mine-button-right-of-upload)" = ok
check "mis retos: quota 5/5" test "$(val quota)" = "5/5 subidos"
check "mis retos: every state listed (4 published, 1 disabled, 1 rejected, 1 failed)" \
  test "$(val states)" = "deshabilitado,fallido,publicado,publicado,publicado,publicado,rechazado"
check "the disabled one says \"reto deshabilitado por un admin\"" test "$(val disabled-notice)" = 1
check "\"borrar\" only on the 5 published/disabled" test "$(val delete-buttons)" = 5
check "upload form at 5/5: the reason, fields disabled" test "$(val upload-5of5-reason)/$(val upload-fields-disabled)" = 1/True
check "\"ver mis retos\" from the form opens the list" test "$(val link-opens-mine)" = 1
check "delete the disabled one -> 4/5, 6 rows" test "$(val after-delete-quota)/$(val after-delete-rows)" = "4/5 subidos/6"
check "the delete reached the database (deleted_at)" \
  test "$($PG -c "select deleted_at is not null from lab_templates where name = 'e2e-ui9b-reto-5'")" = t
check "/mapa, setting off: lights on the branches and a blinking cursor" \
  sh -c "echo \"$(val motion-off)\" | grep -qE \"'lights': [1-9][0-9]*, 'cursors': [1-9][0-9]*, 'attr': False\""
check "/mapa, setting off: decorative CSS animations running ($(val animations-off))" \
  sh -c "echo '$(val animations-off)' | grep -q 'cursor-blink' && ! echo '$(val animations-off)' | grep -qx none"
check "/mapa, setting off: the splash keeps its 2.5 s floor ($(val splash-off) s)" \
  awk -v t="$(val splash-off)" 'BEGIN { exit !(t >= 2.5) }'
check "detail panel: points bar towards each crate ($(val crate-goals))" \
  test "$(val crate-goals)" = "bronce listo para abrir | plata a 500 pts | élite a 900 pts"
check "/ajustes from the sidebar: switch off, then on" test "$(val ajustes-switch-before)/$(val ajustes-switch-after)" = false/true
check "the switch sets <html data-reduce-motion> and the account (GET /auth/me)" test "$(val ajustes-attr)/$(val api-me-reduce-motion)" = True/True
check "/mapa, setting on: no lights, no cursor" sh -c "echo \"$(val motion-on)\" | grep -q \"'lights': 0, 'cursors': 0, 'attr': True\""
check "/mapa, setting on: no CSS animation running ($(val animations-on))" test "$(val animations-on)" = none
check "/mapa, setting on: no 2.5 s splash floor ($(val splash-on) s)" \
  awk -v t="$(val splash-on)" 'BEGIN { exit !(t < 2.5) }'
check "switched back off" test "$(val api-me-reduce-motion-reset)" = False
check "no page error" sh -c "echo '$(val errors)' | grep -q '^0 '"
echo "     screenshots: $OUT"
summary
