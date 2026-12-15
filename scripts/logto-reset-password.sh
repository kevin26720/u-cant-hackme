#!/bin/bash
# Restablecimiento OPERATIVO de la contraseña de una cuenta (administradores, o quien perdió su código de
# recuperación): se hace en Logto, no con un flujo propio. Busca la cuenta por correo o usuario, le pone una
# contraseña temporal al azar, cierra todas sus sesiones y la imprime UNA vez para entregársela a su dueño por
# un canal que le conste a soporte (en persona, teléfono verificado...). La persona entra y la cambia en
# Ajustes → "cambiar contraseña". También se puede hacer a mano desde la consola de Logto (puerto 3002):
# Usuarios → la cuenta → Restablecer contraseña.
# Uso (raíz del repo, Logto en marcha):  scripts/logto-reset-password.sh <correo-o-usuario>
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 1 ] || { echo "uso: $0 <correo-o-usuario>" >&2; exit 2; }
set -a; . ./.env; set +a
L=${LOGTO_URL:-http://localhost:3001}
WHO=$1

M2M=$(curl -fsS -u "$LOGTO_M2M_APP_ID:$LOGTO_M2M_APP_SECRET" \
  -d "grant_type=client_credentials&resource=https://default.logto.app/api&scope=all" "$L/oidc/token" |
  sed -E 's/.*"access_token":"([^"]+)".*/\1/')
auth=(-H "Authorization: Bearer $M2M")

# exact match on e-mail, or on username
ID=$(curl -fsS "${auth[@]}" -G "$L/api/users" --data-urlencode "search.primaryEmail=$WHO" --data-urlencode "mode.primaryEmail=exact" |
  sed -nE 's/^\[\{"id":"([^"]+)".*/\1/p')
if [ -z "$ID" ]; then
  ID=$(curl -fsS "${auth[@]}" -G "$L/api/users" --data-urlencode "search.username=$WHO" --data-urlencode "mode.username=exact" |
    sed -nE 's/^\[\{"id":"([^"]+)".*/\1/p')
fi
[ -n "$ID" ] || { echo "No hay ninguna cuenta con ese correo o usuario." >&2; exit 1; }

# 20 random characters + a suffix that satisfies any policy (upper, lower, digit, symbol)
TEMP="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)aA1!"
curl -fsS -X PATCH "${auth[@]}" -H 'Content-Type: application/json' "$L/api/users/$ID/password" -d "{\"password\":\"$TEMP\"}" >/dev/null

# close every session: grants (refresh tokens) and sessions
for KIND in grants sessions; do
  for SID in $(curl -fsS "${auth[@]}" "$L/api/users/$ID/$KIND" | grep -oE '"id":"[^"]+"' | cut -d'"' -f4); do
    curl -s -o /dev/null -X DELETE "${auth[@]}" "$L/api/users/$ID/$KIND/$SID"
  done
done

echo "Cuenta: $WHO (Logto id $ID)"
echo "Contraseña temporal (se muestra una sola vez): $TEMP"
echo "Su dueño debe cambiarla en Ajustes → cambiar contraseña. Anota el restablecimiento en el reporte de acceso."
