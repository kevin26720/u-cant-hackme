#!/bin/bash
# E2E de la Fase 9A, SIN IA (no llama a DeepSeek): cofres a 0 para un jugador nuevo (F7), ajuste
# "menos animaciones" en la cuenta, cupo de 5 retos de la comunidad, GET /labs/community/mine y
# DELETE /labs/community/{id} solo para el autor.
# Los 5 retos del autor se insertan por SQL sin docker_context ni artifact_prefix (borrarlos no toca
# MinIO). Usa dos usuarios desechables (e2e_quota, e2e_quota2) y lo borra todo al terminar (también las
# plantillas, para que check-orphans siga en 0).
# Uso (raíz del repo, stack levantado, desde Git Bash SIN exportar MSYS_NO_PATHCONV):
#   challenges/e2e/community-quota.sh
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

PW='E2e-quota-Pass-7342!'
M=$(logto_m2m)
U1=e2e_quota; M1=e2e_quota@ops.range
U2=e2e_quota2; M2=e2e_quota2@ops.range
mk() {
  curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$PW\",\"primaryEmail\":\"$2\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'
}
LID1=$(mk $U1 $M1); LID2=$(mk $U2 $M2)
[ -n "$LID1" ] && [ -n "$LID2" ] || { echo "no se pudieron crear los usuarios de prueba en Logto"; exit 1; }
cleanup() {
  for id in $LID1 $LID2; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$id"; done
  local U="select id from users where email in ('$M1','$M2')"
  local T="select id from lab_templates where author_id in ($U) or name like 'e2e-quota-%'"
  $PG -c "delete from user_flags where user_id in ($U) or flag_id in (select id from flags where template_id in ($T));
          delete from audit_logs where user_id in ($U);
          delete from flags where template_id in ($T); delete from lab_templates where id in ($T);
          delete from template_reviews where submitted_by in ($U);
          delete from user_lab_unlocks where user_id in ($U); delete from lab_instances where user_id in ($U);
          delete from users where email in ('$M1','$M2')" >/dev/null ||
    echo "AVISO: la limpieza de la base de datos falló; revisa $M1 y $M2"
  rm -rf "${E2E_TMP:?}"
}
trap cleanup EXIT

T1=$(user_token username $U1 "$PW"); H1="Authorization: Bearer $T1"
T2=$(user_token username $U2 "$PW"); H2="Authorization: Bearer $T2"
curl -s -o /dev/null -H "$H1" $API/auth/me; curl -s -o /dev/null -H "$H2" $API/auth/me   # provisiona
UID1=$($PG -c "select id from users where email='$M1'"); UID2=$($PG -c "select id from users where email='$M2'")
check "los dos usuarios de prueba existen como jugadores" test "$($PG -c "select count(*) from users where email in ('$M1','$M2') and role='user'")" = 2

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
node_js() { docker run --rm -i node:22-alpine node -e "$1"; }
num() { sed -nE "s/.*\"$1\":([0-9]+).*/\1/p"; }

echo "== 1. jugador nuevo: 0 cofres y solo las 3 raíces (F7)"
check "box_credits = 0 en la base de datos" test "$($PG -c "select box_credits from users where id='$UID1'")" = 0
CR=$(curl -s $API/labs/crates/status -H "$H1")
check "GET /labs/crates/status: earnedBoxes 0, availableBoxes 0" test "$(echo "$CR" | num earnedBoxes)/$(echo "$CR" | num availableBoxes)" = 0/0
check "abrir un cofre bronze sin cofres -> 400" test "$(code -X POST $API/labs/crates/open -H "$H1" -H 'Content-Type: application/json' -d '{"type":"bronze"}')" = 400
node_js 'let s=""; process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{for (const ns of Object.values(JSON.parse(s).branches)) for (const n of ns) console.log(n.key)})' \
  < backend/internal/labs/skilltree.json > "$E2E_TMP/tree.txt"
curl -s $API/labs/templates/unlocks -H "$H1" | node_js '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  for (const t of JSON.parse(s)) console.log(t.key, t.unlock_source);
});' > "$E2E_TMP/unlocks.txt"
OPEN_TREE=$(awk 'NR == FNR { tree[$1] = 1; next } tree[$1] && $2 != "locked" { print $1 "=" $2 }' "$E2E_TMP/tree.txt" "$E2E_TMP/unlocks.txt" | sort | tr '\n' ' ')
check "abiertos del árbol = las 3 raíces ($OPEN_TREE)" test "$OPEN_TREE" = "basic-web=root tree-cadena-de-custodia=root tree-fundamentos-de-cifrado=root "

echo "== 2. ajuste \"menos animaciones\" en la cuenta"
check "GET /auth/me trae reduce_motion=false" sh -c "curl -s $API/auth/me -H '$H1' | grep -q '\"reduce_motion\":false'"
patch() { curl -s -o /dev/null -w '%{http_code}' -X PATCH $API/auth/me/settings -H "$1" -H 'Content-Type: application/json' -d "$2"; }
check "PATCH sin token -> 401" test "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH $API/auth/me/settings -H 'Content-Type: application/json' -d '{"reduce_motion":true}')" = 401
check "PATCH {} -> 400" test "$(patch "$H1" '{}')" = 400
check "PATCH con un campo extra (role) -> 400" test "$(patch "$H1" '{"reduce_motion":true,"role":"admin"}')" = 400
check "PATCH {reduce_motion:true} -> 200" test "$(patch "$H1" '{"reduce_motion":true}')" = 200
check "GET /auth/me trae reduce_motion=true" sh -c "curl -s $API/auth/me -H '$H1' | grep -q '\"reduce_motion\":true'"
check "el otro usuario sigue con reduce_motion=false" test "$($PG -c "select reduce_motion from users where id='$UID2'")" = f
check "el rol no cambió" test "$($PG -c "select role from users where id='$UID1'")" = user

echo "== 3. cupo de 5 retos de la comunidad"
# Requisito (300 puntos): una plantilla de prueba inactiva con una flag de 300 puntos, ya resuelta.
REQ=$($PG -c "insert into lab_templates (name, docker_image, is_active) values ('e2e-quota-req', 'static-artifact', false) returning id" | head -1)
$PG -c "with f as (insert into flags (template_id, flag_hash, points) values ('$REQ', 'x', 300) returning id) insert into user_flags (user_id, flag_id) select '$UID1', id from f" >/dev/null
E=$(curl -s $API/labs/community/eligibility -H "$H1")
check "con 300 puntos y 0 retos: allowed, uploaded 0, max_uploaded 5" sh -c "echo '$E' | grep -q '\"allowed\":true' && echo '$E' | grep -q '\"uploaded\":0' && echo '$E' | grep -q '\"max_uploaded\":5'"
for i in 1 2 3 4 5; do
  $PG -c "with t as (insert into lab_templates (name, docker_image, difficulty, max_time_minutes, generated_by, author_id, delivery_mode)
          values ('e2e-quota-$i', 'static-artifact', 'easy', 30, 'review', '$UID1', 'download') returning id)
          insert into flags (template_id, flag_hash, points) select id, 'x', 100 from t" >/dev/null
done
OTHER=$($PG -c "insert into lab_templates (name, docker_image, generated_by, author_id, delivery_mode) values ('e2e-quota-ajeno', 'static-artifact', 'review', '$UID2', 'download') returning id" | head -1)
DIS=$($PG -c "select id from lab_templates where name = 'e2e-quota-5'")
$PG -c "update lab_templates set admin_disabled = true, is_active = false where id = '$DIS'" >/dev/null
E=$(curl -s $API/labs/community/eligibility -H "$H1")
check "con 5 retos (uno deshabilitado): allowed=false, uploaded 5" sh -c "echo '$E' | grep -q '\"allowed\":false' && echo '$E' | grep -q '\"uploaded\":5'"
check "el motivo dice 5/5 y pide borrar uno" sh -c "echo '$E' | grep -q '5/5 retos subidos: borra uno de los tuyos'"
printf 'FROM alpine:3.22\n' > "$E2E_TMP/Dockerfile"
R0=$($PG -c "select count(*) from template_reviews where submitted_by='$UID1'")
check "POST /labs/community/review con 5/5 -> 403 en la puerta" test "$(code -X POST $API/labs/community/review -H "$H1" -F name=x -F difficulty=easy -F "files=@$E2E_TMP/Dockerfile")" = 403
check "POST /labs/community/metadata con 5/5 -> 403" test "$(code -X POST $API/labs/community/metadata -H "$H1" -F "files=@$E2E_TMP/Dockerfile")" = 403
check "no se creó ninguna revisión (no se gastó IA)" test "$($PG -c "select count(*) from template_reviews where submitted_by='$UID1'")" = "$R0"

echo "== 4. mis retos"
# 4 revisiones rechazadas y 3 fallidas (por SQL, de hace 2 días para no tocar el límite diario): se listan
# todas y no cuentan para el cupo.
for i in 1 2 3 4 5 6 7; do
  st=completed; [ $i -gt 4 ] && st=failed
  $PG -c "insert into template_reviews (job_id, filename, status, stage, progress, submitted_by, request, reviewed_at, updated_at)
          values (gen_random_uuid()::text, 'x.bundle.json', '$st', '$st', 100, '$UID1', '{\"name\":\"e2e-quota-rev-$i\"}', now() - interval '2 days', now() - interval '2 days')" >/dev/null
done
curl -s $API/labs/community/mine -H "$H1" > "$E2E_TMP/mine.json"
node_js 'let s=""; process.stdin.on("data",(d)=>(s+=d)).on("end",()=>{const m=JSON.parse(s);
  console.log("q", m.uploaded + "/" + m.max_uploaded, m.allowed);
  for (const c of m.challenges) console.log(c.name, c.state, c.counts, c.can_delete, c.points)})' < "$E2E_TMP/mine.json" > "$E2E_TMP/mine.txt"
check "mine: cupo 5/5 y no permitido" grep -qx "q 5/5 false" "$E2E_TMP/mine.txt"
check "mine: las 4 rechazadas aparecen (rechazado, no cuentan, no se borran)" test "$(grep -c '^e2e-quota-rev-[1-4] rechazado false false' "$E2E_TMP/mine.txt")" = 4
check "mine: las 3 fallidas aparecen (fallido, no cuentan, no se borran)" test "$(grep -c '^e2e-quota-rev-[5-7] fallido false false' "$E2E_TMP/mine.txt")" = 3
check "mine: 5 retos, todos cuentan y se pueden borrar" test "$(grep -c '^e2e-quota-[1-5] .* true true 100$' "$E2E_TMP/mine.txt")" = 5
check "mine: e2e-quota-5 aparece como deshabilitado" grep -q '^e2e-quota-5 deshabilitado ' "$E2E_TMP/mine.txt"
check "mine: los otros 4 como publicado" test "$(grep -c '^e2e-quota-[1-4] publicado ' "$E2E_TMP/mine.txt")" = 4
check "mine: no muestra el reto del otro usuario" sh -c "! grep -q e2e-quota-ajeno '$E2E_TMP/mine.txt'"
check "mine: sin emails ni flags en la respuesta" sh -c "! grep -qiE '@ops.range|flag|solution|hints' '$E2E_TMP/mine.json'"
check "mine del otro usuario: solo su reto (1/5)" sh -c "curl -s $API/labs/community/mine -H '$H2' | grep -q '\"uploaded\":1,'"

echo "== 5. borrar solo los propios"
check "DELETE del reto de otro usuario -> 404" test "$(code -X DELETE $API/labs/community/$OTHER -H "$H1")" = 404
check "el reto del otro usuario sigue sin borrar" test "$($PG -c "select deleted_at is null from lab_templates where id='$OTHER'")" = t
check "DELETE de un id inexistente -> 404" test "$(code -X DELETE $API/labs/community/00000000-0000-0000-0000-000000000000 -H "$H1")" = 404
check "DELETE de un id mal formado -> 404" test "$(code -X DELETE $API/labs/community/no-es-un-id -H "$H1")" = 404
check "DELETE de una plantilla oficial (no de la comunidad) -> 404" test "$(code -X DELETE $API/labs/community/$REQ -H "$H1")" = 404
check "DELETE sin token -> 401" test "$(code -X DELETE $API/labs/community/$DIS)" = 401
check "DELETE del propio reto deshabilitado -> 200" test "$(code -X DELETE $API/labs/community/$DIS -H "$H1")" = 200
check "queda borrado lógicamente (deleted_at) y conserva su flag" test "$($PG -c "select (deleted_at is not null)::text || (select count(*) from flags where template_id='$DIS') from lab_templates where id='$DIS'")" = true1
check "fila de auditoría community.delete" test "$($PG -c "select count(*) from audit_logs where user_id='$UID1' and action='community.delete' and metadata->>'template_id'='$DIS'")" = 1
check "borrarlo otra vez -> 404" test "$(code -X DELETE $API/labs/community/$DIS -H "$H1")" = 404
E=$(curl -s $API/labs/community/eligibility -H "$H1")
check "tras borrar: uploaded 4 y allowed=true" sh -c "echo '$E' | grep -q '\"allowed\":true' && echo '$E' | grep -q '\"uploaded\":4'"
check "mine lista 4 retos" test "$(curl -s $API/labs/community/mine -H "$H1" | grep -o '"state":"publicado"' | wc -l)" = 4
check "la lista pública de la comunidad trae los 4 publicados" test "$(curl -s $API/labs/community -H "$H2" | grep -o '"name":"e2e-quota-[1-4]"' | wc -l)" = 4

summary
