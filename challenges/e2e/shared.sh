#!/bin/bash
# E2E del modo híbrido: un reto "shared" corre en UN solo contenedor para todos los usuarios, cada uno
# entra por su propia VPN, y el contenedor solo se cierra cuando se va el último (tras la gracia).
# Además comprueba el login por correo y que un reto dedicado sigue siendo uno por usuario.
# Uso (raíz del repo, stack levantado):  challenges/e2e/shared.sh
# Para ver rápido el cierre del compartido:  SHARED_EMPTY_GRACE_SECONDS=20 docker compose up -d backend
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

ADMIN_USER=${ADMIN_USER:-admin_ops_range}
B_USER=e2e_user_b; B_PASS='E2e-test-Pass-9271!'; B_MAIL=e2e_b@ops.range
GRACE=${SHARED_EMPTY_GRACE_SECONDS:-$(docker exec "$BACKEND_CID" printenv SHARED_EMPTY_GRACE_SECONDS)}
M=$(logto_m2m)

echo "== preparación"
BID=$(curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$B_USER\",\"password\":\"$B_PASS\",\"primaryEmail\":\"$B_MAIL\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$BID" ] || { echo "no se pudo crear el usuario B en Logto"; exit 1; }
cleanup() {
  docker rm -f e2e-a e2e-b >/dev/null 2>&1
  curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$BID"
  $PG -c "delete from lab_instances where user_id in (select id from users where email='$B_MAIL'); delete from users where email='$B_MAIL'" >/dev/null 2>&1
  [ -n "${TID:-}" ] && curl -s -o /dev/null -X PATCH "$API/admin/templates/$TID" -H "Authorization: Bearer ${TA:-}" -H 'Content-Type: application/json' -d '{"shared":false}'
}
trap cleanup EXIT

TA=$(user_token username "$ADMIN_USER" "$ADMIN_PASSWORD")
TB=$(user_token username "$B_USER" "$B_PASS")
TA_MAIL=$(user_token email "${ADMIN_EMAIL:-adminErick@uchm.com}" "$ADMIN_PASSWORD")
check "login por correo+contraseña entrega un token válido" test "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TA_MAIL" $API/auth/me)" = 200
curl -s -o /dev/null -H "Authorization: Bearer $TB" $API/auth/me   # provisiona al usuario B en la BD local
$PG -c "update users set role='admin' where email='$B_MAIL'" >/dev/null   # sin cajas que abrir: ambos pueden iniciar cualquier reto

AH="Authorization: Bearer $TA"; BH="Authorization: Bearer $TB"
for H in "$AH" "$BH"; do   # libera labs previos
  ACT=$(curl -s $API/labs/active -H "$H" | sed -nE 's/^\{"id":"([^"]+)".*/\1/p'); [ -n "$ACT" ] && curl -s -o /dev/null -X POST $API/labs/stop/$ACT -H "$H"
done
sleep 2

check "cliente VPN de A conecta" vpn_client e2e-a "$TA"
check "cliente VPN de B conecta" vpn_client e2e-b "$TB"
check "el backend ve el túnel de A" wait_vpn "$TA"
check "el backend ve el túnel de B" wait_vpn "$TB"

IFS='|' read TID TNAME TPORT <<<"$($PG -F'|' -c "select id, name, split_part(ports,',',1) from lab_templates where delivery_mode='container' and is_active and name ilike '%endpoint%' limit 1")"
PORT=${TPORT:-80}
echo "== reto compartido: $TNAME"
curl -s -o /dev/null -X PATCH "$API/admin/templates/$TID" -H "$AH" -H 'Content-Type: application/json' -d '{"shared":true}'
check "la plantilla quedó marcada como shared" test "$($PG -c "select shared from lab_templates where id='$TID'")" = t

RA=$(curl -s -m 280 -X POST $API/labs/start -H "$AH" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")
RB=$(curl -s -m 280 -X POST $API/labs/start -H "$BH" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")
IIDA=$(echo "$RA" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'); IIDB=$(echo "$RB" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
[ -n "$IIDA" ] || echo "   inicio de A -> $RA"
[ -n "$IIDB" ] || echo "   inicio de B -> $RB"
CA=$(echo "$RA" | sed -nE 's/.*"container_id":"([^"]+)".*/\1/p'); CB=$(echo "$RB" | sed -nE 's/.*"container_id":"([^"]+)".*/\1/p')
IPA=$(echo "$RA" | sed -nE 's/.*"vpn_ip":"([^"]+)".*/\1/p'); IPB=$(echo "$RB" | sed -nE 's/.*"vpn_ip":"([^"]+)".*/\1/p')
check "A y B iniciaron (hay dos leases)" test -n "$IIDA" -a -n "$IIDB" -a "$IIDA" != "$IIDB"
check "A y B usan el MISMO contenedor" test -n "$CA" -a "$CA" = "$CB"
check "A y B usan la misma IP" test -n "$IPA" -a "$IPA" = "$IPB"
if [ "$($PG -c "select flag_mode from lab_templates where id='$TID'")" = dynamic ]; then
  FH=$($PG -c "select string_agg(distinct coalesce(flag_hash,'NULL'), ',') from lab_instances where id in ('$IIDA','$IIDB')")
  CF=$(docker exec "$CA" sh -c 'cat /run/ctf/flag 2>/dev/null || tr "\0" "\n" < /proc/1/environ | sed -n "s/^CTF_FLAG=//p"' | tr -d '\r\n')
  check "A y B comparten la flag del contenedor (mismo hash en ambos leases)" test -n "$CF" -a "$FH" = "$(printf '%s' "$CF" | sha256sum | cut -d' ' -f1)"
fi
check "solo hay un contenedor compartido corriendo" test "$(docker ps -q --filter label=ctf.shared=true --filter label=ctf.template=$TID | wc -l)" -eq 1
sleep 6   # la ACL se sincroniza cada 5 s
ACL=$(for n in 1 2 3; do docker exec cibersistema-openvpn-node$n iptables -S LAB_ACL 2>/dev/null; done)
check "la ACL abre $IPA a dos túneles distintos" test "$(echo "$ACL" | grep -c -- "-d $IPA/32 -j ACCEPT")" -eq 2
check "A alcanza el reto por su VPN" test "$(http_code_from e2e-a "$IPA" "$PORT")" = 200
check "B alcanza el reto por su VPN" test "$(http_code_from e2e-b "$IPB" "$PORT")" = 200
check "el contenedor compartido está endurecido (cap_drop ALL, rootfs solo lectura)" \
  test "$(docker inspect "$CA" -f '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}}')" = "true [ALL]"
check "los logs de un reto compartido no se exponen" test "$(curl -s -o /dev/null -w '%{http_code}' $API/labs/$IIDA/logs -H "$AH")" = 403

echo "== A se va, B sigue"
curl -s -o /dev/null -X POST $API/labs/stop/$IIDA -H "$AH"; sleep 3
check "el contenedor sigue vivo para B" docker exec "$CA" true
check "B sigue alcanzando el reto" test "$(http_code_from e2e-b "$IPB" "$PORT")" = 200
sleep 6
ACL=$(for n in 1 2 3; do docker exec cibersistema-openvpn-node$n iptables -S LAB_ACL 2>/dev/null; done)
check "A ya no tiene acceso en la ACL (solo queda el túnel de B)" test "$(echo "$ACL" | grep -c -- "-d $IPA/32 -j ACCEPT")" -eq 1

echo "== B se va: el contenedor espera la gracia y se cierra"
curl -s -o /dev/null -X POST $API/labs/stop/$IIDB -H "$BH"; sleep 3
check "durante la gracia el contenedor sigue vivo" docker exec "$CA" true
RA2=$(curl -s -m 60 -X POST $API/labs/start -H "$AH" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")
check "un usuario que llega en la gracia REUTILIZA el contenedor" test "$(echo "$RA2" | sed -nE 's/.*"container_id":"([^"]+)".*/\1/p')" = "$CA"
IIDA2=$(echo "$RA2" | sed -nE 's/.*"id":"([^"]+)".*/\1/p')
curl -s -o /dev/null -X POST $API/labs/stop/$IIDA2 -H "$AH"
echo "   esperando la gracia ($GRACE s + margen del reaper)..."
sleep $((GRACE + 40))
check "tras la gracia sin usuarios el contenedor compartido ya no existe" test "$(docker ps -aq --filter label=ctf.template=$TID | wc -l)" -eq 0
check "y su red también se eliminó" test -z "$(docker network ls -q --filter name=lab_net_shared_)"

summary
