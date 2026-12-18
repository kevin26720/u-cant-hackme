#!/bin/bash
# Functional checks of the app services after a hardening change (run from the repo root, Git Bash).
# Each line: ok|FAIL <check>. Used by Phase 4 (one service at a time) and by the INF suite.
cd "$(dirname "$0")/../.." || exit 1
API=localhost:4000/api
PGC=$(docker compose ps -q postgres)
PG="docker exec $PGC psql -U ctf_user -d ctf_platform -tA"
pass=0; fail=0
check() { local d=$1; shift; if "$@" >/dev/null 2>&1; then echo "ok   $d"; pass=$((pass+1)); else echo "FAIL $d"; fail=$((fail+1)); fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

PW=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')
ADMIN_EMAIL=$(grep -m1 "^ADMIN_EMAIL=" .env | cut -d= -f2- | tr -d '\r'); ADMIN_EMAIL=${ADMIN_EMAIL:-adminErick@uchm.com}   # el mismo administrador que el backend
TOK=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' -d "{\"identifier\":\"$ADMIN_EMAIL\",\"password\":\"$PW\"}" | sed -nE 's/.*"access_token":"([^"]+)".*/\1/p')
H="Authorization: Bearer $TOK"
for s in $(docker compose config --services); do
  [ "$s" = pki-init ] && continue
  check "service $s is running" test "$(docker inspect -f '{{.State.Running}}' "$(docker compose ps -q "$s")")" = true
done
check "login through Logto (backend -> logto, logto -> postgres)" test -n "$TOK"
check "backend API answers (backend -> postgres)" test "$(code $API/labs/templates)" = 200
check "frontend serves pages" test "$(code localhost:3000/login)" = 200
check "frontend proxies /api to the backend" test "$(code localhost:3000/api/labs/templates)" = 200
check "VPN profile generation (easy-rsa writes the PKI)" test "$(code -X POST $API/vpn/generate -H "$H")" = 201
DL=$($PG -c "select id from lab_templates where delivery_mode='download' and is_active and artifact_prefix is not null limit 1")
check "artifact download (backend -> minio)" test "$(code $API/labs/templates/$DL/artifacts/0 -H "$H")" = 200
check "review queue reachable (rabbitmq consumers >= 1)" sh -c "docker compose exec -T rabbitmq rabbitmqctl -q list_queues name consumers | awk '\$1==\"review_requests\" && \$2>=1' | grep -q ."
check "backend -> docker API (lists lab images through the proxy)" docker compose exec -T backend sh -c 'wget -qO- http://dockerproxy:2375/v1.41/images/json >/dev/null'
# A forgotten OpenVPN *client* on the server host keeps a user's tunnel "active" for the backend (it
# reads the nodes' status files by certificate CN), so labs start with the VPN off in the user's PC.
# The cluster nodes show up in the host's process list as "openvpn --config /etc/openvpn/openvpn.conf";
# any other "openvpn --config" is a stray client. Skipped where pgrep does not exist (Git Bash).
if command -v pgrep >/dev/null 2>&1; then
  check "no stray OpenVPN client running on the host" sh -c "! pgrep -af 'openvpn .*--config' | grep -v '/etc/openvpn/openvpn.conf'"
fi
echo; echo "$pass ok, $fail failed"; [ "$fail" -eq 0 ]
