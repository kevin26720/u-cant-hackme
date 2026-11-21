#!/bin/bash
# E2E de las flags por instancia (Fase 3): cada arranque de un reto dinámico genera una flag nueva,
# cada usuario solo puede canjear la de SU contenedor, y la flag estática (pública) ya no sirve.
# Usa dos usuarios desechables (no el admin) y los borra al terminar, con todo lo que generen.
# Uso (raíz del repo, stack levantado, desde Git Bash SIN exportar MSYS_NO_PATHCONV):
#   challenges/e2e/flags.sh [docker_context]      (por defecto idor-user-vault)
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

LAB=${1:-idor-user-vault}
PW='E2e-flags-Pass-4417!'
M=$(logto_m2m)
mkuser() { # mkuser <username> <email> -> id de Logto
  curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$PW\",\"primaryEmail\":\"$2\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'
}
U1=e2e_flags_u1; U2=e2e_flags_u2; M1=e2e_flags_u1@ops.range; M2=e2e_flags_u2@ops.range
LID1=$(mkuser $U1 $M1); LID2=$(mkuser $U2 $M2)
[ -n "$LID1" ] && [ -n "$LID2" ] || { echo "no se pudieron crear los usuarios de prueba en Logto"; exit 1; }
cleanup() {
  docker rm -f e2e-f1 e2e-f2 >/dev/null 2>&1
  for id in $LID1 $LID2; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$id"; done
  for T in "${T1:-}" "${T2:-}"; do # libera labs que hayan quedado
    [ -n "$T" ] || continue
    ACT=$(curl -s $API/labs/active -H "Authorization: Bearer $T" | sed -nE 's/^\{"id":"([^"]+)".*/\1/p')
    [ -n "$ACT" ] && curl -s -o /dev/null -X POST $API/labs/stop/$ACT -H "Authorization: Bearer $T"
  done
  sleep 2
  local U="select id from users where email in ('$M1','$M2')"
  $PG -c "delete from user_flags where user_id in ($U); delete from lab_instances where user_id in ($U);
          delete from audit_logs where user_id in ($U); delete from users where email in ('$M1','$M2')" >/dev/null ||
    echo "AVISO: la limpieza de la base de datos falló; revisa los usuarios $M1 / $M2"
}
trap cleanup EXIT

T1=$(user_token username $U1 "$PW"); T2=$(user_token username $U2 "$PW")
H1="Authorization: Bearer $T1"; H2="Authorization: Bearer $T2"
for H in "$H1" "$H2"; do curl -s -o /dev/null -H "$H" $API/auth/me; done   # provisiona en la BD local
$PG -c "update users set role='admin' where email in ('$M1','$M2')" >/dev/null  # sin cajas: pueden iniciar cualquier reto

IFS='|' read -r TID MODE BASE <<<"$($PG -F'|' -c "select id, flag_mode, flag_base from lab_templates where docker_context='$LAB' and is_active")"
echo "== reto: $LAB ($MODE)"
check "el reto es dinámico" test "$MODE" = dynamic
check "cliente VPN del usuario 1" vpn_client e2e-f1 "$T1"
check "cliente VPN del usuario 2" vpn_client e2e-f2 "$T2"
check "el backend ve el túnel del usuario 1" wait_vpn "$T1"
check "el backend ve el túnel del usuario 2" wait_vpn "$T2"

start() { curl -s -m 300 -X POST $API/labs/start -H "$1" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}"; }
field() { sed -nE "s/.*\"$1\":\"([^\"]+)\".*/\1/p"; }
flag_of() { docker exec "$1" sh -c 'cat /run/ctf/flag 2>/dev/null || tr "\0" "\n" < /proc/1/environ | sed -n "s/^CTF_FLAG=//p"' | tr -d '\r\n'; }
submit() { curl -s -o /dev/null -w '%{http_code}' -X POST $API/flags/submit -H "$1" -H 'Content-Type: application/json' \
  -d "{\"templateId\":\"$TID\",\"flag\":\"$2\"}"; }

R=$(start "$H1"); I1=$(echo "$R" | field id); C1=$(echo "$R" | field container_id); sleep 3
F1=$(flag_of "$C1")
check "primer arranque: el contenedor tiene una flag" test -n "$F1"
dyn_format() { # base sin la llave final + "_" + 16 hex + "}"
  local pre=${BASE%\}}_ rest
  case "$1" in "$pre"*"}") rest=${1#"$pre"}; rest=${rest%\}};; *) return 1;; esac
  [ ${#rest} -eq 16 ] && ! printf '%s' "$rest" | grep -q '[^0-9a-f]'
}
check "la flag es la base + sufijo aleatorio de 16 hex" dyn_format "$F1"
check "su hash es el de la instancia" test "$($PG -c "select count(*) from lab_instances where id='$I1' and flag_hash=encode(sha256('$F1'::bytea),'hex')")" = 1
curl -s -o /dev/null -X POST $API/labs/stop/$I1 -H "$H1"; sleep 2

R=$(start "$H1"); I1b=$(echo "$R" | field id); C1b=$(echo "$R" | field container_id); sleep 3
F1b=$(flag_of "$C1b")
check "segundo arranque del mismo usuario: flag distinta" test -n "$F1b" -a "$F1b" != "$F1"
R=$(start "$H2"); I2=$(echo "$R" | field id); C2=$(echo "$R" | field container_id); sleep 3
F2=$(flag_of "$C2")
check "otro usuario: flag distinta de las del usuario 1" test -n "$F2" -a "$F2" != "$F1" -a "$F2" != "$F1b"
check "CTF_FLAG no queda en el entorno del proceso del reto" test "$(docker exec "$C2" sh -c 'tr "\0" "\n" < /proc/1/environ | grep -c ^CTF_FLAG=')" = 0
check "el contenedor no publica la flag en sus logs" sh -c "! docker logs '$C2' 2>&1 | grep -qF '$F2'"

echo "== envíos (POST /api/flags/submit, contrato {templateId, flag})"
check "usuario 2 envía la flag del usuario 1 -> 400" test "$(submit "$H2" "$F1b")" = 400
check "usuario 2 envía la flag estática pública -> 400" test "$(submit "$H2" "$BASE")" = 400

# Fase 8G: pistas con penalización y guía solo tras resolver. El usuario 2 vuelve a ser jugador (el
# rol se lee de la base de datos en cada petición; un admin vería la guía siempre).
echo "== pistas y guía (Fase 8G)"
$PG -c "update users set role='user' where email='$M2'" >/dev/null
# Fase 8H: $LAB no es raíz del árbol, así que para un jugador nuevo está bloqueado (403 al revelar una
# pista o enviar la flag). Se le desbloquea a mano (fuente 'starter': no gasta cofres); se borra con el
# usuario (ON DELETE CASCADE).
$PG -c "insert into user_lab_unlocks (user_id, template_id, source) select id, '$TID', 'starter' from users where email='$M2'
        on conflict do nothing" >/dev/null
P=$($PG -c "select points from flags where template_id='$TID' order by id limit 1")
N=$($PG -c "select json_array_length(hints::json) from lab_templates where id='$TID'")
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
num() { sed -nE "s/.*\"$1\":([0-9]+).*/\1/p"; }
check "las pistas del reto se guardan como array JSON (N=$N)" test "${N:-0}" -ge 1
check "guía antes de resolver -> 403" test "$(code $API/labs/templates/$TID/solution -H "$H2")" = 403
check "guía sin sesión -> 401" test "$(code $API/labs/templates/$TID/solution)" = 401
check "el listado público no lleva pistas ni guía" sh -c "! curl -s $API/labs/templates/$TID | grep -qE '\"(hints|solution_md)\"'"
S0=$(curl -s $API/labs/templates/$TID/hints -H "$H2")
check "estado inicial: 0 reveladas, puntos completos ($P)" test "$(echo "$S0" | num points_now)" = "$P" -a "$(echo "$S0" | grep -c '"revealed":\[\]')" = 1
S1=$(curl -s -X POST $API/labs/templates/$TID/hints/next -H "$H2")
WANT=$(( (2*P*(10*N-7) + 10*N) / (20*N) ))   # round(P × (1 − 0.7/N))
check "tras 1 de $N pistas: se ganarían $WANT" test "$(echo "$S1" | num points_now)" = "$WANT"
check "la pista revelada es la primera" test "$(echo "$S1" | grep -o '"revealed":\["[^"]' | wc -l)" = 1
SUB=$(curl -s -X POST $API/flags/submit -H "$H2" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\",\"flag\":\"$F2\"}")
check "usuario 2 envía su propia flag -> acreditada con $WANT puntos" test "$(echo "$SUB" | num points)" = "$WANT"
check "points_awarded guardado" test "$($PG -c "select uf.points_awarded from user_flags uf join flags f on f.id=uf.flag_id join users u on u.id=uf.user_id where f.template_id='$TID' and u.email='$M2'")" = "$WANT"
check "guía tras resolver -> 200" test "$(code $API/labs/templates/$TID/solution -H "$H2")" = 200
S2=$(curl -s -X POST $API/labs/templates/$TID/hints/next -H "$H2")
check "pista tras resolver: sin penalización (sigue en $WANT)" test "$(echo "$S2" | num points_now)" = "$WANT" -a "$(echo "$S2" | grep -c '"solved":true')" = 1
check "usuario 2 la reenvía -> 400 (ya enviada)" test "$(submit "$H2" "$F2")" = 400
check "usuario 1 envía la flag de su arranque anterior -> 201 (era suya)" test "$(submit "$H1" "$F1")" = 201
check "usuario 1, sin pistas: puntos completos ($P)" test "$($PG -c "select uf.points_awarded from user_flags uf join flags f on f.id=uf.flag_id join users u on u.id=uf.user_id where f.template_id='$TID' and u.email='$M1'")" = "$P"
check "solo dos créditos para este reto" test "$($PG -c "select count(*) from user_flags uf join flags f on f.id=uf.flag_id join users u on u.id=uf.user_id where f.template_id='$TID' and u.email in ('$M1','$M2')")" = 2

summary
