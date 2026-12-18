#!/bin/bash
# E2E de la Fase 8C: el admin deshabilita, habilita y elimina retos.
#   1. Sube un reto de contenedor DESECHABLE (POST /admin/templates/upload-machine, nombre e2e-del-<rand>):
#      queda en MinIO (labs/<reto>/) y en la caché del backend.
#   2. Un usuario desechable resuelve su flag estática (gana los puntos).
#   3. Deshabilitar: desaparece del listado público y del de desbloqueos, sigue en /admin/templates.
#      Habilitar: vuelve.
#   4. Eliminar: 200 con los ficheros borrados; 404 al pedirlo, al editarlo y al arrancarlo; nadie más puede
#      enviar su flag; el usuario conserva sus puntos; MinIO y la caché sin sus ficheros; queda en auditoría;
#      repetir el DELETE reintenta la limpieza; publish-labs no lo vuelve a publicar.
#   5. Reto de descarga desechable (fila creada en la BD + objetos en MinIO challenges/e2e-dl-<rand>/):
#      DELETE borra su prefijo y no toca el prefijo vecino challenges/e2e-dl-<rand>-2/.
#   6. Un reto del repositorio deshabilitado sigue deshabilitado tras reiniciar el backend (el escáner no lo
#      reactiva). Se usa test-dup-a y se vuelve a habilitar al terminar. SKIP_RESTART=1 omite este paso.
# Nunca elimina un reto real: solo los e2e-del-* / e2e-dl-* que crea. Al terminar borra el usuario, las filas
# de los retos desechables (y sus flags, envíos y auditoría) y los objetos que hayan quedado en MinIO.
# Uso (raíz del repo, stack levantado, desde Git Bash SIN exportar MSYS_NO_PATHCONV):
#   challenges/e2e/templates.sh
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

RND=$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n')
SLUG=e2e-del-$RND; DL=e2e-dl-$RND; REPO_LAB=${REPO_LAB:-test-dup-a}
PW='E2e-tpl-Pass-5521!'; U1=e2e_tpl_u1; M1=e2e_tpl_u1@ops.range; U2=e2e_tpl_u2; M2=e2e_tpl_u2@ops.range
FLAG="CTF{e2e_delete_$RND}"
M=$(logto_m2m)
mkuser() { curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$1\",\"password\":\"$PW\",\"primaryEmail\":\"$2\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'; }
mcx() { # mcx <args...>: mc dentro del contenedor de MinIO (las credenciales no salen del contenedor;
  # su sistema de ficheros es de solo lectura, así que la configuración de mc va a /tmp)
  MSYS_NO_PATHCONV=1 docker compose exec -T minio sh -c \
    'export MC_HOST_e2e="http://$MINIO_ROOT_USER:$MINIO_ROOT_PASSWORD@localhost:9000"; mc --config-dir /tmp/.mc "$@"' mc "$@"
}
objects() { mcx ls -r "e2e/$MINIO_BUCKET/$1" 2>/dev/null | wc -l | tr -d ' '; }
# put_obj <contenido> <clave>: el mc que se ejecuta dentro del contenedor de MinIO (límite 512 MiB) muere a veces
# por OOM (rc 137; el servidor de MinIO no se reinicia): se reintenta hasta 3 veces.
put_obj() { for _ in 1 2 3; do echo "$1" | mcx pipe "e2e/$MINIO_BUCKET/$2" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }
in_cache() { MSYS_NO_PATHCONV=1 docker compose exec -T backend test -e "/labs/$1"; }

LID1=$(mkuser $U1 $M1); LID2=$(mkuser $U2 $M2)
[ -n "$LID1" ] && [ -n "$LID2" ] || { echo "no se pudieron crear los usuarios de prueba en Logto"; exit 1; }
REPO_TID=$($PG -c "select id from lab_templates where docker_context='$REPO_LAB' and deleted_at is null")
cleanup() {
  for id in $LID1 $LID2; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$id"; done
  [ -n "${REPO_TID:-}" ] && $PG -c "update lab_templates set is_active=true, admin_disabled=false where id='$REPO_TID'" >/dev/null
  local T="select id from lab_templates where docker_image in ('$SLUG','$DL')"
  local U="select id from users where email in ('$M1','$M2')"
  $PG -c "delete from user_flags where user_id in ($U) or flag_id in (select id from flags where template_id in ($T));
          delete from lab_instances where user_id in ($U) or template_id in ($T);
          delete from audit_logs where user_id in ($U) or metadata->>'template_id' in (select id::text from ($T) t);
          delete from flags where template_id in ($T); delete from lab_templates where id in ($T);
          delete from users where email in ('$M1','$M2')" >/dev/null ||
    echo "AVISO: la limpieza de la base de datos falló; revisa $SLUG / $DL / $M1 / $M2"
  mcx rm -r --force "e2e/$MINIO_BUCKET/labs/$SLUG/" "e2e/$MINIO_BUCKET/challenges/$DL/" "e2e/$MINIO_BUCKET/challenges/$DL-2/" >/dev/null 2>&1
  MSYS_NO_PATHCONV=1 docker compose exec -T backend rm -rf "/labs/$SLUG" >/dev/null 2>&1
  rm -rf "$E2E_TMP"
}
trap cleanup EXIT

PWA=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')
ADMIN_EMAIL=$(grep -m1 "^ADMIN_EMAIL=" .env | cut -d= -f2- | tr -d '\r'); ADMIN_EMAIL=${ADMIN_EMAIL:-adminErick@uchm.com}   # el mismo administrador que el backend
TA=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"identifier\":\"$ADMIN_EMAIL\",\"password\":\"$PWA\"}" | sed -nE 's/.*"access_token":"([^"]+)".*/\1/p')
[ -n "$TA" ] || { echo "login de admin fallido (si es 500 de Logto M2M, reinicia el backend)"; exit 1; }
HA="Authorization: Bearer $TA"
T1=$(user_token username $U1 "$PW"); T2=$(user_token username $U2 "$PW")
H1="Authorization: Bearer $T1"; H2="Authorization: Bearer $T2"
for H in "$H1" "$H2"; do curl -s -o /dev/null -H "$H" $API/auth/me; done   # provisiona en la BD local

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
body() { curl -s "$@"; }
patch_active() { code -X PATCH "$API/admin/templates/$1" -H "$HA" -H 'Content-Type: application/json' -d "{\"is_active\":$2}"; }
submit() { code -X POST $API/flags/submit -H "$1" -H 'Content-Type: application/json' -d "{\"templateId\":\"$2\",\"flag\":\"$3\"}"; }
points() { body $API/flags/progress -H "$1" | sed -nE 's/.*"totalPoints":([0-9]+).*/\1/p'; }

echo "== 1. subida de un reto desechable ($SLUG)"
mkdir -p "$E2E_TMP/up"
printf 'FROM python:3.12-alpine\nCOPY app.py /app.py\nCMD ["python","/app.py"]\n' > "$E2E_TMP/up/Dockerfile"
printf 'print("e2e")\n' > "$E2E_TMP/up/app.py"
R=$(curl -s -X POST $API/admin/templates/upload-machine -H "$HA" -F "name=$SLUG" -F "context_slug=$SLUG" -F difficulty=easy \
  -F "dockerfile=@$E2E_TMP/up/Dockerfile" -F "machineFiles=@$E2E_TMP/up/app.py")
TID=$(echo "$R" | sed -nE 's/.*"template":\{"id":"([^"]+)".*/\1/p')
check "subida aceptada (plantilla creada)" test -n "$TID"
[ -n "$TID" ] || { echo "     respuesta: $R"; summary; exit 1; }   # sin plantilla, el resto daría ok vacíos
check "ficheros en MinIO labs/$SLUG/ (Dockerfile, app.py, manifiesto)" test "$(objects "labs/$SLUG/")" -ge 3
check "ficheros en la caché /labs/$SLUG" in_cache "$SLUG"
check "flag estática registrada" test "$(code -X POST $API/admin/flags -H "$HA" -H 'Content-Type: application/json' \
  -d "{\"templateId\":\"$TID\",\"flag\":\"$FLAG\",\"points\":50}")" = 201
P0=$(points "$H1")
check "el usuario 1 resuelve el reto -> 201" test "$(submit "$H1" "$TID" "$FLAG")" = 201
P1=$(points "$H1")
check "el usuario 1 gana 50 puntos" test "$((P1 - P0))" = 50

echo "== 2. deshabilitar / habilitar"
check "un usuario no puede deshabilitar -> 403" test "$(code -X PATCH "$API/admin/templates/$TID" -H "$H2" -H 'Content-Type: application/json' -d '{"is_active":false}')" = 403
check "PATCH is_active=false -> 200" test "$(patch_active "$TID" false)" = 200
check "admin_disabled=true en la BD" test "$($PG -c "select admin_disabled and not is_active from lab_templates where id='$TID'")" = t
check "fuera del listado público" sh -c "! curl -s $API/labs/templates | grep -q '\"id\":\"$TID\"'"
check "fuera de los desbloqueos del usuario 2" sh -c "! curl -s $API/labs/templates/unlocks -H '$H2' | grep -q '\"id\":\"$TID\"'"
check "sigue en /admin/templates (admin_disabled)" sh -c "curl -s $API/admin/templates -H '$HA' | grep -q '\"id\":\"$TID\"'"
check "un usuario no ve /admin/templates -> 403" test "$(code $API/admin/templates -H "$H2")" = 403
check "PATCH is_active=true -> 200 y vuelve al listado" sh -c "[ \"\$(curl -s -o /dev/null -w '%{http_code}' -X PATCH '$API/admin/templates/$TID' -H '$HA' -H 'Content-Type: application/json' -d '{\"is_active\":true}')\" = 200 ] && curl -s $API/labs/templates | grep -q '\"id\":\"$TID\"'"

echo "== 3. eliminar"
check "un usuario no puede eliminar -> 403" test "$(code -X DELETE "$API/admin/templates/$TID" -H "$H2")" = 403
R=$(body -X DELETE "$API/admin/templates/$TID" -H "$HA")
echo "     respuesta: $R"
check "DELETE -> borra labs/$SLUG/" sh -c "echo '$R' | grep -q '\"removed_files\":\[\"labs/$SLUG/\"\]'"
check "GET /labs/templates/{id} -> 404" test "$(code "$API/labs/templates/$TID")" = 404
check "fuera de /admin/templates" sh -c "! curl -s $API/admin/templates -H '$HA' | grep -q '\"id\":\"$TID\"'"
check "PATCH sobre un reto eliminado -> 404" test "$(patch_active "$TID" true)" = 404
check "arrancarlo -> 404" test "$(code -X POST $API/labs/start -H "$HA" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")" = 404
check "el usuario 2 ya no puede enviar su flag -> 400" test "$(submit "$H2" "$TID" "$FLAG")" = 400
check "el usuario 1 conserva sus puntos" test "$(points "$H1")" = "$P1"
check "fila, flag y envío conservados" test "$($PG -c "select count(*) from lab_templates t join flags f on f.template_id=t.id join user_flags uf on uf.flag_id=f.id where t.id='$TID' and t.deleted_at is not null and not t.is_active")" = 1
check "MinIO sin labs/$SLUG/" test "$(objects "labs/$SLUG/")" = 0
check "caché sin /labs/$SLUG" sh -c "! MSYS_NO_PATHCONV=1 docker compose exec -T backend test -e /labs/$SLUG"
check "auditoría: disable, enable y delete" test "$($PG -c "select string_agg(action, ',' order by timestamp) from audit_logs where metadata->>'template_id'='$TID'")" = "template.disable,template.enable,template.delete"
check "GET /admin/audit muestra template.delete" sh -c "curl -s $API/admin/audit -H '$HA' | grep -q '\"action\":\"template.delete\"'"
check "repetir DELETE -> 200 already_deleted" sh -c "curl -s -X DELETE '$API/admin/templates/$TID' -H '$HA' | grep -q '\"already_deleted\":true'"
mkdir -p "$E2E_TMP/pub/$SLUG" && cp "$E2E_TMP/up/"* "$E2E_TMP/pub/$SLUG/"
PUB=$(MSYS_NO_PATHCONV=1 docker compose run --rm --no-deps -T -v "$(cd "$E2E_TMP/pub" && { pwd -W 2>/dev/null || pwd; }):/src:ro" backend /app/server publish-labs /src "$SLUG" 2>&1)
echo "     publish-labs: $(echo "$PUB" | grep -E "^(skip|published|FAIL)")"
check "publish-labs no vuelve a publicar un reto eliminado" sh -c "echo '$PUB' | grep -q '^skip.*deleted' && [ \"\$(echo '$PUB' | grep -c '^published')\" = 0 ]"
check "sigue sin ficheros en MinIO" test "$(objects "labs/$SLUG/")" = 0

echo "== 4. reto de descarga desechable ($DL)"
put_obj a "challenges/$DL/a.txt"; put_obj b "challenges/$DL/sub/b.txt"; put_obj c "challenges/$DL-2/c.txt"
DTID=$($PG -c "insert into lab_templates (name, docker_image, delivery_mode, artifact_prefix, difficulty)
  values ('$DL', '$DL', 'download', 'challenges/$DL', 'easy') returning id" | head -1)
check "plantilla de descarga creada" test -n "$DTID"
check "2 objetos bajo challenges/$DL/" test "$(objects "challenges/$DL/")" = 2
check "1 objeto bajo el vecino challenges/$DL-2/ (antes del DELETE)" test "$(objects "challenges/$DL-2/")" = 1
check "DELETE del reto de descarga -> borra challenges/$DL/" sh -c "curl -s -X DELETE '$API/admin/templates/$DTID' -H '$HA' | grep -q '\"removed_files\":\[\"challenges/$DL/\"\]'"
check "MinIO sin challenges/$DL/" test "$(objects "challenges/$DL/")" = 0
check "el prefijo vecino challenges/$DL-2/ sigue intacto" test "$(objects "challenges/$DL-2/")" = 1

echo "== 5. reto del repositorio deshabilitado tras reiniciar ($REPO_LAB)"
if [ "${SKIP_RESTART:-0}" = 1 ]; then
  echo "SKIP (SKIP_RESTART=1)"
else
  check "PATCH is_active=false -> 200" test "$(patch_active "$REPO_TID" false)" = 200
  T0=$(date -u +%Y-%m-%dT%H:%M:%SZ)   # solo cuentan los logs de este arranque
  docker compose restart backend >/dev/null 2>&1
  for _ in $(seq 1 60); do
    docker compose logs --since "$T0" backend 2>&1 | grep -q "Lab Scanner complete" && break; sleep 2
  done
  for _ in $(seq 1 30); do [ "$(code $API/labs/templates)" = 200 ] && break; sleep 2; done
  check "el escáner terminó tras el reinicio" sh -c "docker compose logs --since '$T0' backend 2>&1 | grep -q 'Lab Scanner complete'"
  check "el arranque sincronizó los retos desde MinIO antes del escáner" sh -c \
    "docker compose logs --since '$T0' backend 2>&1 | grep -q 'synchronised from MinIO'"
  check "sigue deshabilitado tras el reinicio" test "$($PG -c "select (not is_active) and admin_disabled from lab_templates where id='$REPO_TID'")" = t
  # El token de admin sigue valiendo tras el reinicio (JWT de Logto).
  check "PATCH is_active=true -> 200" test "$(patch_active "$REPO_TID" true)" = 200
  check "vuelve a estar activo" test "$($PG -c "select is_active and not admin_disabled from lab_templates where id='$REPO_TID'")" = t
fi

summary
