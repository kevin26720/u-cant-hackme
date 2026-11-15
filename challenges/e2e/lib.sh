#!/bin/bash
# Helpers compartidos por los e2e. Se "source"-ean desde la raíz del repo con el stack levantado.
#   - api / pg: llamadas a la plataforma y a Postgres del proyecto compose actual.
#   - user_token: token de usuario de Logto SIN pasar por el frontend (app SPA temporal + PKCE).
#   - vpn_client: cliente OpenVPN en un contenedor de la red de la plataforma.
set -a; . ./.env; set +a

API=${API:-http://localhost:4000/api}
LOGTO=${LOGTO:-http://localhost:3001}
BACKEND_CID=$(docker compose ps -q backend)
# Red donde está el balanceador de la VPN (el backend está en varias redes desde la Fase 4).
NET=$(docker inspect cibersistema-haproxy-lb -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}')
PG_CID=$(docker compose ps -q postgres)
PG="docker exec $PG_CID psql -U ${POSTGRES_USER:-ctf_user} -d ${POSTGRES_DB:-ctf_platform} -tA"
E2E_TMP=${E2E_TMP:-$(mktemp -d)}

pass=0; fail=0
check() { # check "descripción" <comando que debe salir con 0>
  local d=$1; shift
  if "$@" >/dev/null 2>&1; then echo "ok   $d"; pass=$((pass + 1)); else echo "FAIL $d"; fail=$((fail + 1)); fi
}
summary() { echo; echo "$pass ok, $fail fallaron"; [ "$fail" -eq 0 ]; }

logto_m2m() {
  curl -fsS -u "$LOGTO_M2M_APP_ID:$LOGTO_M2M_APP_SECRET" \
    -d "grant_type=client_credentials&resource=https://default.logto.app/api&scope=all" "$LOGTO/oidc/token" |
    sed -E 's/.*"access_token":"([^"]+)".*/\1/'
}

# user_token <username|email> <identifier> <password>  → imprime un access token para LOGTO_API_RESOURCE
user_token() {
  local kind=$1 ident=$2 pw=$3 M app jar ver ch res vid rt code
  M=$(logto_m2m)
  app=$(curl -fsS -X POST "$LOGTO/api/applications" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
    -d '{"name":"tmp-e2e","type":"SPA","oidcClientMetadata":{"redirectUris":["http://localhost:9999/cb"],"postLogoutRedirectUris":[]}}' |
    sed -nE 's/.*"id":"([^"]+)".*/\1/p')
  jar="$E2E_TMP/jar-$RANDOM"
  ver=$(head -c 48 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')
  ch=$(printf '%s' "$ver" | openssl dgst -sha256 -binary | base64 | tr '+/' '-_' | tr -d '=\n')
  res=$(printf %s "$LOGTO_API_RESOURCE" | sed 's#:#%3A#g;s#/#%2F#g')
  curl -s -o /dev/null -c "$jar" -b "$jar" "$LOGTO/oidc/auth?client_id=$app&redirect_uri=http%3A%2F%2Flocalhost%3A9999%2Fcb&response_type=code&scope=openid%20offline_access&resource=$res&code_challenge=$ch&code_challenge_method=S256&prompt=consent&state=x"
  local c="-s -c $jar -b $jar -H Content-Type:application/json"
  curl $c -o /dev/null -X PUT "$LOGTO/api/experience" -d '{"interactionEvent":"SignIn"}'
  vid=$(curl $c -X POST "$LOGTO/api/experience/verification/password" \
    -d "{\"identifier\":{\"type\":\"$kind\",\"value\":\"$ident\"},\"password\":\"$pw\"}" | sed -nE 's/.*"verificationId":"([^"]+)".*/\1/p')
  curl $c -o /dev/null -X POST "$LOGTO/api/experience/identification" -d "{\"verificationId\":\"$vid\"}"
  rt=$(curl $c -X POST "$LOGTO/api/experience/submit" | sed -nE 's/.*"redirectTo":"([^"]+)".*/\1/p')
  curl -s -o /dev/null -c "$jar" -b "$jar" "$rt"
  rt=$(curl $c -X POST "$LOGTO/api/interaction/consent" -d '{}' | sed -nE 's/.*"redirectTo":"([^"]+)".*/\1/p')
  code=$(curl -s -o /dev/null -D - -c "$jar" -b "$jar" "$rt" | tr -d '\r' | sed -nE 's/^[Ll]ocation: .*[?&]code=([^&]+).*/\1/p')
  curl -s -X POST "$LOGTO/oidc/token" \
    -d "grant_type=authorization_code&client_id=$app&code=$code&redirect_uri=http://localhost:9999/cb&code_verifier=$ver&resource=$LOGTO_API_RESOURCE" |
    sed -nE 's/.*"access_token":"([^"]+)".*/\1/p'
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/applications/$app"
}

# vpn_client <nombre> <token> → pide el .ovpn y levanta un cliente OpenVPN en un contenedor; espera tun0.
vpn_client() {
  local name=$1 tok=$2 f="$E2E_TMP/$1.ovpn"
  curl -fsS -X POST "$API/vpn/generate" -H "Authorization: Bearer $tok" >/dev/null
  curl -fsS "$API/vpn/config" -H "Authorization: Bearer $tok" | sed 's/^remote localhost 1194/remote cibersistema-haproxy-lb 1194/' > "$f"
  docker rm -f "$name" >/dev/null 2>&1
  MSYS_NO_PATHCONV=1 docker create --name "$name" --network "$NET" --cap-add NET_ADMIN --device /dev/net/tun --entrypoint sh openvpn-hardened:latest \
    -c 'openvpn --config /c.ovpn --daemon --log /tmp/o.log; sleep 100000' >/dev/null
  docker cp "$f" "$name:/c.ovpn" && docker start "$name" >/dev/null
  for _ in $(seq 1 25); do docker exec "$name" ip addr show tun0 2>/dev/null | grep -q inet && return 0; sleep 1; done
  return 1
}

http_code_from() { # http_code_from <contenedor-cliente> <ip> <puerto>
  docker exec "$1" wget -S -qO /dev/null -T 8 "http://$2:$3/" 2>&1 | grep -m1 -o 'HTTP/1\.[01] [0-9]*' | awk '{print $2}'
}

# wait_vpn <token> → espera (hasta 40 s) a que el backend vea el túnel del usuario.
wait_vpn() {
  for _ in $(seq 1 40); do
    curl -s "$API/vpn/status" -H "Authorization: Bearer $1" | grep -q '"connected":true' && return 0
    sleep 1
  done
  return 1
}
