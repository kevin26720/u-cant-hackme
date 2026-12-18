#!/bin/bash
# E2E de la Fase 8D: subida de retos por la comunidad, de punta a punta, con la revisión real (DeepSeek).
#   1. Un usuario sin el requisito (300 puntos o 3 retos resueltos) -> 403 al subir; su elegibilidad lo explica.
#   2. Un usuario con el requisito sube un reto web desechable ("robots.txt" que revela una copia de
#      seguridad con la flag): topes (puntos > 500 -> 400), una sola revisión a la vez (403), el estado del
#      trabajo solo lo ve él (otro usuario -> 404). Se espera el veredicto de la IA.
#   3. Aprobado: aparece en /labs/community con su nickname (nunca el email), está en MinIO, perfil
#      standard y no compartido, autor guardado, la petición guardada no lleva la flag; el autor no puede
#      puntuar su propio reto (403).
#   4. Otro usuario lo arranca (desbloqueo "community"), saca la flag por su VPN y la envía (201).
#   5. El admin lo deshabilita (desaparece) y lo elimina (sin ficheros; los puntos del jugador intactos).
#   6. El ranking público no lleva emails.
# La revisión de la IA no es determinista y cuesta dinero: se ejecuta UNA vez. Si la IA no aprueba el reto,
# el script lo dice, enseña el veredicto y termina con error (no reintenta).
# Limpieza: usuarios e2e (Logto y BD), trabajos de revisión, la plantilla con sus flags/envíos/auditoría,
# sus ficheros en MinIO y en la caché, la imagen construida y los clientes VPN.
# Uso (raíz del repo, stack levantado, desde Git Bash SIN exportar MSYS_NO_PATHCONV):
#   challenges/e2e/community.sh
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

RND=$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n')
PW='E2e-comm-Pass-7310!'
UA=e2e_comm_author; MA=e2e_comm_author@ops.range; NICK=e2eautor$RND
UP=e2e_comm_player; MP=e2e_comm_player@ops.range
UN=e2e_comm_newbie; MN=e2e_comm_newbie@ops.range
NAME="Copia olvidada $RND"; FLAG="CTF{robots_revela_$RND}"; PORT=8080
M=$(logto_m2m)
mkuser() { curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$1\",\"password\":\"$PW\",\"primaryEmail\":\"$2\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'; }
mcx() { MSYS_NO_PATHCONV=1 docker compose exec -T minio sh -c \
  'export MC_HOST_e2e="http://$MINIO_ROOT_USER:$MINIO_ROOT_PASSWORD@localhost:9000"; mc --config-dir /tmp/.mc "$@"' mc "$@"; }
objects() { mcx ls -r "e2e/$MINIO_BUCKET/$1" 2>/dev/null | wc -l | tr -d ' '; }

LIDA=$(mkuser $UA $MA); LIDP=$(mkuser $UP $MP); LIDN=$(mkuser $UN $MN)
[ -n "$LIDA" ] && [ -n "$LIDP" ] && [ -n "$LIDN" ] || { echo "no se pudieron crear los usuarios de prueba en Logto"; exit 1; }
cleanup() {
  docker rm -f e2e-comm-p >/dev/null 2>&1
  if [ -n "${TP:-}" ]; then
    ACT=$(curl -s $API/labs/active -H "Authorization: Bearer $TP" | sed -nE 's/^\{"id":"([^"]+)".*/\1/p')
    [ -n "$ACT" ] && curl -s -o /dev/null -X POST $API/labs/stop/$ACT -H "Authorization: Bearer $TP" && sleep 2
  fi
  for id in $LIDA $LIDP $LIDN; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$id"; done
  local U="select id from users where email in ('$MA','$MP','$MN')"
  local CTX
  CTX=$($PG -c "select docker_context from lab_templates where author_id in ($U) and docker_context like 'reviewed-%'")
  local T="select id from lab_templates where author_id in ($U)"
  $PG -c "delete from user_flags where user_id in ($U) or flag_id in (select id from flags where template_id in ($T));
          delete from lab_instances where user_id in ($U) or template_id in ($T);
          delete from audit_logs where user_id in ($U) or metadata->>'template_id' in (select id::text from ($T) t);
          delete from flags where template_id in ($T); delete from lab_templates where id in ($T);
          delete from template_reviews where submitted_by in ($U);
          delete from users where email in ('$MA','$MP','$MN')" >/dev/null ||
    echo "AVISO: la limpieza de la base de datos falló; revisa $MA / $MP / $MN"
  for c in $CTX; do
    mcx rm -r --force "e2e/$MINIO_BUCKET/labs/$c/" >/dev/null 2>&1
    MSYS_NO_PATHCONV=1 docker compose exec -T backend rm -rf "/labs/$c" >/dev/null 2>&1
    docker images --format '{{.Repository}}:{{.Tag}}' | grep "^ctf-lab-$c:" | xargs -r docker image rm >/dev/null 2>&1
  done
  rm -rf "$E2E_TMP"
}
trap cleanup EXIT

PWA=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')
ADMIN_EMAIL=$(grep -m1 "^ADMIN_EMAIL=" .env | cut -d= -f2- | tr -d '\r'); ADMIN_EMAIL=${ADMIN_EMAIL:-adminErick@uchm.com}   # el mismo administrador que el backend
TA=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"identifier\":\"$ADMIN_EMAIL\",\"password\":\"$PWA\"}" | sed -nE 's/.*"access_token":"([^"]+)".*/\1/p')
[ -n "$TA" ] || { echo "login de admin fallido (si es 500 de Logto M2M, reinicia el backend)"; exit 1; }
TU=$(user_token username $UA "$PW"); TP=$(user_token username $UP "$PW"); TN=$(user_token username $UN "$PW")
HA="Authorization: Bearer $TA"; HU="Authorization: Bearer $TU"; HP="Authorization: Bearer $TP"; HN="Authorization: Bearer $TN"
for H in "$HU" "$HP" "$HN"; do curl -s -o /dev/null -H "$H" $API/auth/me; done   # provisiona en la BD local
$PG -c "update users set nickname='$NICK' where email='$MA'" >/dev/null
UID_A=$($PG -c "select id from users where email='$MA'")

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
body() { curl -s "$@"; }

echo "== reto desechable"
mkdir -p "$E2E_TMP/lab"
cat > "$E2E_TMP/lab/Dockerfile" <<EOF
FROM python:3.12-slim-bookworm
WORKDIR /app
COPY . /app
RUN useradd --system --no-create-home ctf
USER ctf
EXPOSE $PORT
CMD ["python", "/app/server.py"]
EOF
cat > "$E2E_TMP/lab/server.py" <<EOF
# Reto web (fácil): la portada no enlaza nada interesante, pero robots.txt pide a los buscadores que no
# indexen una carpeta de copias de seguridad que se dejó publicada con la configuración del sitio.
from http.server import BaseHTTPRequestHandler, HTTPServer

FLAG = "$FLAG"
PAGES = {
    "/": ("text/html", "<h1>Tienda Aurora</h1><p>Proximamente abrimos nuestra tienda online.</p>"),
    "/robots.txt": ("text/plain", "User-agent: *\nDisallow: /backup-2024/\n"),
    "/backup-2024/": ("text/html", '<a href="config.bak">config.bak</a>'),
    "/backup-2024/config.bak": ("text/plain", "db_user=aurora\ndb_pass=aurora2024\nflag=" + FLAG + "\n"),
}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        page = PAGES.get(self.path)
        if page is None:
            self.send_error(404)
            return
        data = page[1].encode()
        self.send_response(200)
        self.send_header("Content-Type", page[0])
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


HTTPServer(("0.0.0.0", $PORT), Handler).serve_forever()
EOF
# La descripción va en un fichero: en Windows, curl convierte sus argumentos a la página de códigos ANSI
# (la "í" llegaría como Latin-1) y el backend rechaza el texto que no es UTF-8.
printf "%s" "Una tienda online todavía en construcción. Los administradores dejaron algo que los buscadores no deberían ver. Reconocimiento web básico: revisa robots.txt." > "$E2E_TMP/desc.txt"
# Fase 8G: pistas (una con comas) y guía, obligatorias para la comunidad. La guía da la forma de la flag,
# nunca su valor.
printf '%s' '["Empieza por lo que los buscadores no deberían indexar.", "Lee robots.txt, y visita la carpeta que esconde.", "Dentro hay una copia de configuración: ábrela."]' > "$E2E_TMP/lab/HINTS.json"
printf '%s\n' '# Guía' '' '1. Pide `/robots.txt`: la línea `Disallow` nombra una carpeta oculta.' \
  '2. Abre esa carpeta y descarga **config.bak**.' '3. La flag está en la línea `flag=` (forma `CTF{...}`).' > "$E2E_TMP/lab/SOLUTION.md"
review() { # review <cabecera-auth> <puntos> [sin-guias]
  local guides=(-F "files=@$E2E_TMP/lab/HINTS.json" -F "files=@$E2E_TMP/lab/SOLUTION.md")
  [ "${3:-}" = sin-guias ] && guides=()
  curl -s -X POST $API/labs/community/review -H "$1" -F "name=$NAME" -F "description=<$E2E_TMP/desc.txt" -F difficulty=easy \
    -F max_time_minutes=30 -F category=web -F delivery_mode=container -F "docker_image=${DOCKER_IMAGE-ctf-copia-olvidada:1.0}" \
    -F ports=$PORT -F "flag=$FLAG" -F "points=$2" \
    -F "files=@$E2E_TMP/lab/Dockerfile" -F "files=@$E2E_TMP/lab/server.py" "${guides[@]}"
}
status_of() { echo "$1" | sed -nE 's/.*"status":"([^"]+)".*/\1/p'; }

echo "== 1. usuario sin requisito"
check "elegibilidad: no permitido, con motivo" sh -c "curl -s $API/labs/community/eligibility -H '$HN' | grep -q '\"allowed\":false,\"reason\":\"Para subir retos necesitas'"
check "subir -> 403" test "$(review "$HN" 100 | grep -c '"statusCode":403')" = 1
check "sin sesión -> 401" test "$(code $API/labs/community)" = 401

echo "== 2. usuario con requisito (3 retos resueltos)"
$PG -c "insert into user_flags (user_id, flag_id) select '$UID_A', f.id from flags f join lab_templates t on t.id=f.template_id
        where t.is_active and t.deleted_at is null and t.author_id is null order by t.name limit 3" >/dev/null
check "elegibilidad: permitido con 3 resueltos" sh -c "curl -s $API/labs/community/eligibility -H '$HU' | grep -q '\"allowed\":true'"
check "puntos por encima del tope (600 > 500) -> 400" test "$(review "$HU" 600 | grep -c 'points no puede superar 500')" = 1
check "reto de contenedor sin docker_image -> 400 (antes de gastar una revisión)" test "$(DOCKER_IMAGE= review "$HU" 100 | grep -c 'docker_image should not be empty')" = 1
check "sin HINTS.json ni SOLUTION.md -> 400 (antes de gastar una revisión)" test "$(review "$HU" 100 sin-guias | grep -c 'deben incluir HINTS.json')" = 1
R=$(review "$HU" 100)
JOB=$(echo "$R" | sed -nE 's/.*"jobId":"([^"]+)".*/\1/p')
check "subida aceptada (202, trabajo en cola)" test -n "$JOB"
[ -n "$JOB" ] || { echo "     respuesta: $R"; summary; exit 1; }
check "segunda subida mientras la primera está en revisión -> 403" test "$(review "$HU" 100 | grep -c 'en revisión')" = 1
check "otro usuario no ve el trabajo -> 404" test "$(code $API/labs/community/review/$JOB -H "$HP")" = 404
check "el autor ve el trabajo -> 200" test "$(code $API/labs/community/review/$JOB -H "$HU")" = 200
check "la petición guardada no lleva la flag" test "$($PG -c "select (request ? 'flag')::text || '/' || (request->>'name') from template_reviews where job_id='$JOB'")" = "false/$NAME"
echo "     esperando el veredicto de la IA (hasta 6 min)..."
for _ in $(seq 1 72); do
  S=$(body $API/labs/community/review/$JOB -H "$HU"); ST=$(status_of "$S")
  [ "$ST" = completed ] || [ "$ST" = failed ] && break
  sleep 5
done
VERDICT=$(echo "$S" | sed -nE 's/.*"verdict":"([^"]+)".*/\1/p'); SCORE=$(echo "$S" | sed -nE 's/.*"score":([0-9]+).*/\1/p')
TID=$(echo "$S" | sed -nE 's/.*"template_id":"([^"]+)".*/\1/p')
echo "     revisión: estado=$ST veredicto=${VERDICT:-?} puntuación=${SCORE:-?}"
check "la IA aprobó el reto y se publicó" test "$ST" = completed -a "$VERDICT" = valid -a -n "$TID"
if [ -z "$TID" ]; then
  echo "     hallazgos: $(echo "$S" | sed -nE 's/.*"findings":(.*),"reviewed_at".*/\1/p' | head -c 1500)"
  echo "     error: $(echo "$S" | sed -nE 's/.*"error":"([^"]*)".*/\1/p')"
  summary; exit 1
fi

echo "== 3. reto publicado"
CTX=$($PG -c "select docker_context from lab_templates where id='$TID'")
check "plantilla: autor, generated_by=review, standard, no compartida, activa" test \
  "$($PG -c "select author_id='$UID_A' and generated_by='review' and security_profile='standard' and not shared and is_active from lab_templates where id='$TID'")" = t
check "la descripción se guardó en UTF-8 (con tildes)" test "$($PG -c "select description like '%todavía en construcción%' from lab_templates where id='$TID'")" = t
check "topes por defecto aplicados (0.5 CPU, 256m)" test "$($PG -c "select cpu_limit=0.5 and memory_limit='256m' from lab_templates where id='$TID'")" = t
check "ficheros en MinIO labs/$CTX/" test "$(objects "labs/$CTX/")" -ge 3
check "pistas (3, la primera con coma) y guía guardadas en la plantilla" test \
  "$($PG -c "select json_array_length(hints::json)=3 and hints::json->>0 like '%indexar.' and solution_md like '# Guía%' from lab_templates where id='$TID'")" = t
check "la guía no se sirve antes de resolver (jugador) -> 403" test "$(code $API/labs/templates/$TID/solution -H "$HP")" = 403
check "el autor ve su guía -> 200" test "$(code $API/labs/templates/$TID/solution -H "$HU")" = 200
check "en /labs/community con su nickname" sh -c "curl -s $API/labs/community -H '$HP' | grep -q '\"author\":\"$NICK\"'"
check "ningún email en /labs/community ni en /labs/templates" sh -c "! curl -s $API/labs/community -H '$HP' | grep -q '@ops.range' && ! curl -s $API/labs/templates | grep -q '@ops.range'"
check "el autor no puede puntuar su reto -> 403" test "$(code -X POST $API/flags/submit -H "$HU" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\",\"flag\":\"$FLAG\"}")" = 403

echo "== 4. otro usuario lo juega"
SRC=$(body $API/labs/templates/unlocks -H "$HP" | grep -o "\"id\":\"$TID\".*" | grep -o '"unlock_source":"[a-z]*"' | head -1)
check "desbloqueado para el jugador (unlock_source community)" test "$SRC" = '"unlock_source":"community"'
check "cliente VPN del jugador conecta" vpn_client e2e-comm-p "$TP"
check "el backend ve el túnel" wait_vpn "$TP"
RS=$(curl -s -m 300 -X POST $API/labs/start -H "$HP" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")
IP=$(echo "$RS" | sed -nE 's/.*"vpn_ip":"([^"]+)".*/\1/p'); IID=$(echo "$RS" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$IP" ] || echo "     inicio -> $(echo "$RS" | head -c 300)"
check "el jugador arranca el reto (la imagen se construye la primera vez)" test -n "$IP"
for _ in $(seq 1 20); do [ "$(http_code_from e2e-comm-p "$IP" $PORT)" = 200 ] && break; sleep 2; done
GOT=$(docker exec e2e-comm-p wget -qO- -T 8 "http://$IP:$PORT/robots.txt" 2>/dev/null | sed -nE 's#^Disallow: (/.*)$#\1#p')
check "robots.txt revela la carpeta oculta por la VPN" test "$GOT" = /backup-2024/
F=$(docker exec e2e-comm-p wget -qO- -T 8 "http://$IP:${PORT}${GOT}config.bak" 2>/dev/null | sed -nE 's/^flag=//p' | tr -d '\r\n')
check "el jugador obtiene la flag por la VPN" test "$F" = "$FLAG"
P0=$(body $API/flags/progress -H "$HP" | sed -nE 's/.*"totalPoints":([0-9]+).*/\1/p')
check "envía la flag -> 201" test "$(code -X POST $API/flags/submit -H "$HP" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\",\"flag\":\"$F\"}")" = 201
P1=$(body $API/flags/progress -H "$HP" | sed -nE 's/.*"totalPoints":([0-9]+).*/\1/p')
check "gana 100 puntos" test "$((P1 - P0))" = 100
check "tras resolver, el jugador ve la guía -> 200" test "$(code $API/labs/templates/$TID/solution -H "$HP")" = 200
CID=$($PG -c "select container_id from lab_instances where id='$IID'")
check "ni SOLUTION.md ni HINTS.json dentro del contenedor del reto" sh -c \
  "[ -n '$CID' ] && ! docker export '$CID' | tar -t | grep -qiE '(^|/)(SOLUTION\.md|HINTS\.json)\$'"
[ -n "$IID" ] && curl -s -o /dev/null -X POST $API/labs/stop/$IID -H "$HP"; sleep 2

echo "== 5. el admin lo deshabilita y lo elimina"
check "deshabilitar -> 200" test "$(code -X PATCH "$API/admin/templates/$TID" -H "$HA" -H 'Content-Type: application/json' -d '{"is_active":false}')" = 200
check "desaparece de /labs/community" sh -c "! curl -s $API/labs/community -H '$HP' | grep -q '\"id\":\"$TID\"'"
check "eliminar -> borra labs/$CTX/" sh -c "curl -s -X DELETE '$API/admin/templates/$TID' -H '$HA' | grep -q '\"removed_files\":\[\"labs/$CTX/\"\]'"
check "MinIO sin labs/$CTX/" test "$(objects "labs/$CTX/")" = 0
check "el jugador conserva sus puntos" test "$(body $API/flags/progress -H "$HP" | sed -nE 's/.*"totalPoints":([0-9]+).*/\1/p')" = "$P1"

echo "== 6. ranking público sin emails"
check "GET /ranking no lleva emails" sh -c "R=\$(curl -s '$API/ranking?limit=500'); echo \"\$R\" | grep -q '\"nickname\"' && ! echo \"\$R\" | grep -q '@\|\"email\"'"

summary
