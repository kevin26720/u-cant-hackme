#!/bin/bash
# UI check of Phase 10C (event tasks) in a real browser (headless Chromium, Playwright). It creates a
# throw-away admin (e2e_ui10c, in Logto and Postgres), six throw-away challenges "[ui-10c] ..." (static flags;
# one of them a community one by a throw-away author) and, through the real "nuevo evento" form, one event with
# three configured tasks. The player solves the challenges through the API, and the check follows the progress,
# the claims, "RECOGER TODO", the final chest animation, the points (balance and ranking) and what happens
# when the event ends (temporary progress cleared, claims kept, claiming refused). Everything it created is
# removed at the end, also on failure. Events that already exist are not touched.
# See scripts/infra-tests/ui/ui_10c.py for what it measures.
# Screenshots go to $OUT (default: a temporary directory), named <TAG>-<page>.png.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   [TAG=after] scripts/infra-tests/ui-10c.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-10c}
TAG=${TAG:-after}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })

# Real events of the platform are left alone: the check only creates, opens and deletes its own "[ui-10c]" one.

PW='E2e-ui10c-Pass-4821!'
U=e2e_ui10c; MAIL=e2e_ui10c@ops.range; AUTHOR=ui10c-author@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PW\",\"primaryEmail\":\"$MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear el usuario de prueba en Logto"; exit 1; }
cleanup() {
  local US="select id from users where email in ('$MAIL','$AUTHOR')" TP="select id from lab_templates where name like '[ui-10c]%'"
  $PG -c "DELETE FROM events WHERE title LIKE '[ui-10c]%';
          DELETE FROM event_task_claims WHERE user_id IN ($US);
          DELETE FROM user_chests WHERE user_id IN ($US);
          DELETE FROM user_flags WHERE user_id IN ($US) OR flag_id IN (SELECT id FROM flags WHERE template_id IN ($TP));
          DELETE FROM flags WHERE template_id IN ($TP);
          DELETE FROM audit_logs WHERE user_id IN ($US); DELETE FROM bitacora_entries WHERE user_id IN ($US);
          DELETE FROM user_hint_reveals WHERE user_id IN ($US); DELETE FROM user_lab_unlocks WHERE user_id IN ($US);
          DELETE FROM lab_instances WHERE user_id IN ($US);
          DELETE FROM lab_templates WHERE name LIKE '[ui-10c]%';
          DELETE FROM users WHERE email IN ('$MAIL','$AUTHOR')" >/dev/null || echo "AVISO: la limpieza falló; revisa $MAIL y las plantillas '[ui-10c]%'"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username $U "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me   # provisiona en la BD local
$PG -c "UPDATE users SET role = 'admin' WHERE email = '$MAIL';
        INSERT INTO users (email, logto_id, role, nickname) VALUES ('$AUTHOR', 'ui10c-author', 'user', 'ui10c_author')" >/dev/null

# Six challenges with a static flag worth 100 points: F (web, solved BEFORE the event), A (web), B (forensics,
# community), C (forensics), D (crypto), E (a second web one).
mk() { # mk <key> <category> <community 0|1>
  local flag="CTF{ui10c_$1}" id author=NULL
  [ "$3" = 1 ] && author="(select id from users where email = '$AUTHOR')"
  id=$($PG -c "INSERT INTO lab_templates (name, docker_image, category, difficulty, author_id)
               VALUES ('[ui-10c] $1', 'ui10c/$1', '$2', 'easy', $author) RETURNING id" | head -n1)
  $PG -c "INSERT INTO flags (template_id, flag_hash, points) VALUES ('$id', '$(printf %s "$flag" | sha256sum | cut -d' ' -f1)', 100)" >/dev/null
  printf '"%s":["%s","%s"]' "$1" "$id" "$flag"
}
FLAGS="{$(mk F web 0),$(mk A web 0),$(mk B forensics 1),$(mk C forensics 0),$(mk D crypto 0),$(mk E web 0)}"

RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e TAG="$TAG" \
  -e USER_ID="$U" -e PW="$PW" -e FLAGS="$FLAGS" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_10c.py' 2>&1)
echo "$RES" | sed 's/^/     /'

EID=$(echo "$RES" | sed -nE 's/^eventId (.*)$/\1/p')
US="select id from users where email = '$MAIL'"
db() { $PG -c "$1"; }
progress_rows=$(db "SELECT count(*) FROM event_task_progress WHERE event_id::text = '$EID'")
claims=$(db "SELECT count(*) || '/' || COALESCE(sum(points),0) FROM event_task_claims WHERE event_id::text = '$EID' AND user_id IN ($US)")
event_chests=$(db "SELECT count(*) FROM user_chests WHERE user_id IN ($US) AND source = 'event' AND cost = 0")
# The event ends: its temporary progress is cleared, the claims stay and nothing more can be claimed.
db "UPDATE events SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 minute' WHERE id::text = '$EID'" >/dev/null
after_end=$(curl -s -o /dev/null -w '%{http_code}' -X POST $API/events/$EID/claim-all -H "Authorization: Bearer $T")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/events/$EID/progress
progress_after=$(db "SELECT count(*) FROM event_task_progress WHERE event_id::text = '$EID'")
claims_after=$(db "SELECT count(*) FROM event_task_claims WHERE event_id::text = '$EID'")
echo "     dbSide progressRows=$progress_rows claims=$claims eventChests=$event_chests afterEndClaim=$after_end progressAfterEnd=$progress_after claimsAfterEnd=$claims_after"

has() { echo "$RES" | grep -qF -- "$1"; }
check "login as the admin" has "login 200"
check "the map and flags work with no event (a solve before it)" has "solve-before-event 201"
check "the form offers the 3 tasks: web, forense, cripto, 1 challenge, 100 points, any origin, mystery chest" has 'formDefaults [["web", "1", "100", "any", "mystery"], ["forensics", "1", "100", "any", "mystery"], ["crypto", "1", "100", "any", "mystery"]]'
check "the event is created through the form" has "create 201"
check "the 3 configured tasks are stored" has 'storedTasks [["web", "any", 1, 100, "mystery"], ["forensics", "official", 1, 150, "common"], ["crypto", "any", 1, 200, "special"]]'
check "3 cards in progress, bar 0% (the earlier solve did not count)" has 'cards0 ["Tarea 1: en progreso", "Tarea 2: en progreso", "Tarea 3: en progreso"] bar=0'
check "task 1 completed with the green check; the community forensics challenge did not count; bar 33%" has 'cards1 ["Tarea 1: completada", "Tarea 2: en progreso", "Tarea 3: en progreso"] bar=33 check1 1 check2 0'
check "RECOGER TODO counts what is pending" has "recogerTodo RECOGER TODO (1)"
check "task 2 completes with the official forensics challenge; bar 67%" has 'cards2 ["Tarea 1: completada", "Tarea 2: completada", "Tarea 3: en progreso"] bar=67'
check "clicking the reward claims it (card shows reclamada), no animation yet" has 'afterClaim1 ["Tarea 1: reclamada", "Tarea 2: completada", "Tarea 3: en progreso"] dialog 0'
check "claiming raised the redeemable balance by exactly 100" has "pointsDelta1 100"
check "a double claim is refused" has "doubleClaim 400"
check "after the 3rd solve RECOGER TODO has the two pending" has 'bar=100 btn RECOGER TODO (2)'
check "the final animation opens with the terminal" has "finale terminal"
check "then the 3 chests the server rolled, one after the other" sh -c 'echo "$0" | grep -c "^finale chest [123] " | grep -q 3' "$RES"
check "the special chest of task 3 is the last one" has "finale chest 3 Caja misteriosa especial"
check "the animation closes by itself at the end, bar 100%" has "finale chests 3 dialogsLeft 0 bar=100"
check "the 3 cards end as reclamada" has 'afterAll ["Tarea 1: reclamada", "Tarea 2: reclamada", "Tarea 3: reclamada"]'
check "balance = 6 challenges (600) + 450 of rewards, and the ranking has the same" has "balance 1050 ranking 1050"
check "redeeming a chest lowers the balance (1000) but not the ranking" has "redeem 201 balance 50 ranking 1050"
check "the progress kept per task is bounded: 3 rows (A, C, D), not the extra web solve" test "$progress_rows" = 3
check "3 claims worth 450 in total" test "$claims" = "3/450"
check "3 event chests, which cost no points" test "$event_chests" = 3
check "claiming after the event ended is refused" test "$after_end" = 400
check "the temporary progress is cleared when the event ends" test "$progress_after" = 0
check "the claims (points) stay after the event ends" test "$claims_after" = 3
check "the map still loads, no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
