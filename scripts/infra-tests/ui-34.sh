#!/bin/bash
# E2E check of Phase 34 (login with e-mail OR nickname) against the real stack (Logto + backend).
# Throw-away player e2e_ui34p (nickname "E2e_Ui34P"), removed at the end.
# Usage (repository root, stack up): scripts/infra-tests/ui-34.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
PW='E2e-ui16-Pass-5821!'
EM=e2e_ui34p@ops.range
M=$(logto_m2m)
LID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"e2e_ui34p\",\"password\":\"$PW\",\"primaryEmail\":\"$EM\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$LID" ] || { echo "no se pudo crear e2e_ui34p en Logto"; exit 1; }
cleanup() {
  local US="select id from users where email = '$EM'"
  $PG -c "DELETE FROM user_flags WHERE user_id IN ($US); DELETE FROM audit_logs WHERE user_id IN ($US);
          DELETE FROM user_presence WHERE user_id IN ($US); DELETE FROM users WHERE id IN ($US)" >/dev/null || echo "AVISO: la limpieza falló; revisa e2e_ui34p"
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$LID"
}
trap cleanup EXIT
T=$(user_token username e2e_ui34p "$PW")
curl -s -o /dev/null -H "Authorization: Bearer $T" $API/auth/me
# The nickname lives only in the platform's database (Logto knows the account by e-mail), with capitals on purpose.
$PG -c "UPDATE users SET nickname = 'E2e_Ui34P' WHERE email = '$EM'" >/dev/null
code() { curl -s -o /tmp/ui34.body -w '%{http_code}' -X POST "$API/auth/login" -H 'Content-Type: application/json' -d "{\"identifier\":\"$1\",\"password\":\"$2\"}"; }
has_token() { grep -q access_token /tmp/ui34.body; }
check "login con el correo" bash -c "[ \"\$(curl -s -o /tmp/ui34.body -w '%{http_code}' -X POST $API/auth/login -H 'Content-Type: application/json' -d '{\"identifier\":\"$EM\",\"password\":\"$PW\"}')\" = 200 ] && grep -q access_token /tmp/ui34.body"
check "login con el nickname (mayúsculas distintas)" bash -c "[ \"\$(curl -s -o /tmp/ui34.body -w '%{http_code}' -X POST $API/auth/login -H 'Content-Type: application/json' -d '{\"identifier\":\"e2E_ui34P\",\"password\":\"$PW\"}')\" = 200 ] && grep -q access_token /tmp/ui34.body"
check "nickname + contraseña incorrecta: 401 genérico" bash -c "[ \"\$(curl -s -o /tmp/ui34.body -w '%{http_code}' -X POST $API/auth/login -H 'Content-Type: application/json' -d '{\"identifier\":\"E2e_Ui34P\",\"password\":\"mala\"}')\" = 401 ] && grep -q 'Credenciales inválidas' /tmp/ui34.body"
check "nickname inexistente: el mismo 401 genérico" bash -c "[ \"\$(curl -s -o /tmp/ui34.body -w '%{http_code}' -X POST $API/auth/login -H 'Content-Type: application/json' -d '{\"identifier\":\"no_existe_ui34\",\"password\":\"$PW\"}')\" = 401 ] && grep -q 'Credenciales inválidas' /tmp/ui34.body"
summary
