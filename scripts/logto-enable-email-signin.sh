#!/bin/bash
# Habilita el correo + contraseña como método de inicio de sesión en Logto (el registro sigue siendo
# por username: el registro por correo exige verificar el código y por tanto un conector SMTP).
# Idempotente. Usa la app M2M del .env. Uso (raíz del repo, Logto en marcha):  scripts/logto-enable-email-signin.sh
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
L=${LOGTO_URL:-http://localhost:3001}

M2M=$(curl -fsS -u "$LOGTO_M2M_APP_ID:$LOGTO_M2M_APP_SECRET" \
  -d "grant_type=client_credentials&resource=https://default.logto.app/api&scope=all" "$L/oidc/token" |
  sed -E 's/.*"access_token":"([^"]+)".*/\1/')

CUR=$(curl -fsS -H "Authorization: Bearer $M2M" "$L/api/sign-in-exp")
if echo "$CUR" | grep -q '"identifier":"email"'; then echo "El correo ya es un método de inicio de sesión."; exit 0; fi

curl -fsS -X PATCH "$L/api/sign-in-exp" -H "Authorization: Bearer $M2M" -H 'Content-Type: application/json' -d '{
  "signIn": { "methods": [
    { "identifier": "username", "password": true, "verificationCode": false, "isPasswordPrimary": true },
    { "identifier": "email",    "password": true, "verificationCode": false, "isPasswordPrimary": true }
  ] }
}' | sed -E 's/.*("signIn":\{[^}]*\}[^]]*\]).*/\1/' | head -c 400; echo
