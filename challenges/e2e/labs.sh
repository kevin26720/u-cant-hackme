#!/bin/bash
# E2E del flujo de labs en contenedor: iniciar por API -> alcanzar por VPN con el .ovpn
# -> comprobar que la flag dentro del contenedor coincide con la registrada -> detener.
# Uso (raíz del repo, stack levantado):  challenges/e2e/labs.sh [id-de-template ...]
export MSYS_NO_PATHCONV=1
API=localhost:4000/api
PG="docker exec zzzizzztemazziberzeguridad-postgres-1 psql -U ctf_user -d ctf_platform -tA -F|"
W=challenges/e2e/.work; mkdir -p $W; trap 'docker rm -f e2e-vpn >/dev/null 2>&1; rm -rf "$W"' EXIT
PW=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')
ADMIN_EMAIL=$(grep -m1 "^ADMIN_EMAIL=" .env | cut -d= -f2- | tr -d '\r'); ADMIN_EMAIL=${ADMIN_EMAIL:-adminErick@uchm.com}   # el mismo administrador que el backend
TOK=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' -d "{\"identifier\":\"$ADMIN_EMAIL\",\"password\":\"$PW\"}" | sed -E 's/.*"access_token":"([^"]+)".*/\1/')
H="Authorization: Bearer $TOK"
curl -s -X POST $API/vpn/generate -H "$H" >/dev/null
curl -s $API/vpn/config -H "$H" | sed 's/^remote localhost 1194/remote cibersistema-haproxy-lb 1194/' > "$W/c.ovpn"
# liberar cualquier lab activo del usuario
ACT=$(curl -s $API/labs/active -H "$H" | sed -nE 's/^\{"id":"([^"]+)".*/\1/p'); [ -n "$ACT" ] && curl -s -X POST $API/labs/stop/$ACT -H "$H" >/dev/null && sleep 2

docker rm -f e2e-vpn >/dev/null 2>&1
docker run -d --name e2e-vpn --network ctf_app_network --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$(pwd -W)/$W/c.ovpn:/c.ovpn:ro" --entrypoint sh openvpn-hardened:latest \
  -c 'openvpn --config /c.ovpn --daemon --log /tmp/o.log; sleep 100000' >/dev/null
for i in $(seq 1 25); do docker exec e2e-vpn sh -c 'ip addr show tun0 2>/dev/null | grep -q inet' && break; sleep 1; done
docker exec e2e-vpn sh -c 'ip addr show tun0 | grep inet' || { echo "VPN NO CONECTÓ"; docker exec e2e-vpn tail -5 /tmp/o.log; exit 1; }
# El backend lee el estado de los nodos cada pocos segundos: sin esta espera los primeros retos dan 412.
for i in $(seq 1 40); do curl -s $API/vpn/status -H "$H" | grep -q '"connected":true' && break; sleep 1; done

if [ $# -gt 0 ]; then IDS="$*"; else
  IDS=$($PG -c "select id from lab_templates where delivery_mode='container' and is_active order by category,name"); fi
pass=0; fail=0
for TID in $IDS; do
  IFS='|' read NAME PORTS <<<"$($PG -c "select name, ports from lab_templates where id='$TID'")"
  R=$(curl -s -m 280 -X POST $API/labs/start -H "$H" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")
  IID=$(echo "$R" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'); IP=$(echo "$R" | sed -nE 's/.*"vpn_ip":"([^"]+)".*/\1/p')
  CID=$(echo "$R" | sed -nE 's/.*"container_id":"([^"]+)".*/\1/p')
  if [ -z "$IID" ]; then echo "FAIL $NAME -> no inició: $(echo $R | head -c 160)"; fail=$((fail+1)); continue; fi
  sleep 3; err=""
  # Al menos un puerto declarado debe responder HTTP (un reto puede declarar también SSH, p. ej. 22,80).
  CODE=""
  for PORT in $(echo "${PORTS:-80}" | tr ',' ' '); do
    CODE=$(docker exec e2e-vpn sh -c "wget -S -qO /dev/null -T 8 http://$IP:$PORT/ 2>&1 | head -1" | tr -d '\r')
    echo "$CODE" | grep -q "HTTP/1" && break
  done
  echo "$CODE" | grep -q "HTTP/1" || err="sin respuesta HTTP por VPN ($IP:${PORTS:-80})"
  # Flag del contenedor: /run/ctf/flag (retos con ctf-init.sh), CTF_FLAG del proceso (retos que la leen
  # del entorno) o /flag.txt. En un reto dinámico debe coincidir con el hash de ESTA instancia; en uno
  # estático, con el registrado en flags.
  FLAG=$(docker exec "$CID" sh -c 'cat /run/ctf/flag 2>/dev/null || tr "\0" "\n" < /proc/1/environ 2>/dev/null | sed -n "s/^CTF_FLAG=//p" | grep . || cat /flag.txt 2>/dev/null || cat /app/flag.txt 2>/dev/null' | tr -d '\r\n')
  MODE=$($PG -c "select flag_mode from lab_templates where id='$TID'")
  if [ -z "$FLAG" ]; then err="$err; flag no encontrada (/run/ctf/flag, CTF_FLAG, /flag.txt)"; else
    HASH=$(printf '%s' "$FLAG" | sha256sum | cut -d' ' -f1)
    if [ "$MODE" = dynamic ]; then
      OK=$($PG -c "select count(*) from lab_instances where id='$IID' and flag_hash='$HASH'")
      [ "$OK" = "1" ] || err="$err; flag del contenedor no coincide con la de la instancia"
    else
      OK=$($PG -c "select count(*) from flags where template_id='$TID' and flag_hash='$HASH'")
      [ "$OK" = "1" ] || err="$err; flag del contenedor no coincide con la registrada"
    fi; fi
  curl -s -X POST $API/labs/stop/$IID -H "$H" >/dev/null; sleep 2
  if [ -z "$err" ]; then echo "ok   $NAME"; pass=$((pass+1)); else echo "FAIL $NAME ->$err"; fail=$((fail+1)); fi
done
echo; echo "$pass ok, $fail fallaron"
