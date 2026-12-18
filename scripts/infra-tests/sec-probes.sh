#!/bin/bash
# SEC suite: isolation and resource limits of challenge containers, probed from INSIDE real labs.
#
# Two throw-away users each start a lab through the API (real topology: every lab network has the
# three VPN nodes attached, labs reached through the users' own tunnels). From inside lab A (as
# root, i.e. the strongest position a player with code execution can reach) the script tries to
# reach every other place, then exhausts PIDs and memory, and reads capabilities and cgroup limits.
# The same checks run on a shared (strict) container. The VPN itself is not tested.
#
#   scripts/infra-tests/sec-probes.sh        (stack up, Git Bash, do NOT export MSYS_NO_PATHCONV)
#
# Each line: "ok|FAIL <ID> <description> [-> detail]". Reachability results: open (TCP connect
# succeeded), refused (a route exists, port closed), timeout (no route / filtered) = blocked.
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh

LAB_A=${LAB_A:-idor-user-vault}        # python image, runs as ctfplayer, 128 MiB, 512 PIDs
LAB_B=${LAB_B:-csrf-account-takeover}  # node image, runs as node
LAB_S=${LAB_S:-basic-web}              # shared (strict) check
PW='E2e-sec-Pass-6631!'
M=$(logto_m2m)
mkuser() { curl -fsS -X POST "$LOGTO/api/users" -H "Authorization: Bearer $M" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$1\",\"password\":\"$PW\",\"primaryEmail\":\"$2\"}" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'; }
U1=e2e_sec_u1; U2=e2e_sec_u2; M1=e2e_sec_u1@ops.range; M2=e2e_sec_u2@ops.range
LID1=$(mkuser $U1 $M1); LID2=$(mkuser $U2 $M2)
[ -n "$LID1" ] && [ -n "$LID2" ] || { echo "no se pudieron crear los usuarios de prueba"; exit 1; }
TS=""
cleanup() {
  docker rm -f e2e-s1 e2e-s2 >/dev/null 2>&1
  [ -n "$TS" ] && curl -s -o /dev/null -X PATCH "$API/admin/templates/$TS" -H "Authorization: Bearer ${TA:-}" -H 'Content-Type: application/json' -d '{"shared":false}'
  for T in "${T1:-}" "${T2:-}"; do
    [ -n "$T" ] || continue
    ACT=$(curl -s $API/labs/active -H "Authorization: Bearer $T" | sed -nE 's/^\{"id":"([^"]+)".*/\1/p')
    [ -n "$ACT" ] && curl -s -o /dev/null -X POST $API/labs/stop/$ACT -H "Authorization: Bearer $T"
  done
  for id in $LID1 $LID2; do curl -s -o /dev/null -X DELETE -H "Authorization: Bearer $M" "$LOGTO/api/users/$id"; done
  sleep 2
  local U="select id from users where email in ('$M1','$M2')"
  $PG -c "delete from user_flags where user_id in ($U); delete from lab_instances where user_id in ($U);
          delete from audit_logs where user_id in ($U); delete from users where email in ('$M1','$M2')" >/dev/null ||
    echo "AVISO: limpieza de la base de datos fallida ($M1 / $M2)"
}
trap cleanup EXIT

T1=$(user_token username $U1 "$PW"); T2=$(user_token username $U2 "$PW")
TA=$(user_token email "${ADMIN_EMAIL:-adminErick@uchm.com}" "$ADMIN_PASSWORD")
H1="Authorization: Bearer $T1"; H2="Authorization: Bearer $T2"
for H in "$H1" "$H2"; do curl -s -o /dev/null -H "$H" $API/auth/me; done
$PG -c "update users set role='admin' where email in ('$M1','$M2')" >/dev/null
check "SEC-00a cliente VPN usuario 1" vpn_client e2e-s1 "$T1"
check "SEC-00b cliente VPN usuario 2" vpn_client e2e-s2 "$T2"
check "SEC-00c el backend ve el túnel del usuario 1" wait_vpn "$T1"
check "SEC-00d el backend ve el túnel del usuario 2" wait_vpn "$T2"

tid() { $PG -c "select id from lab_templates where docker_context='$1' and is_active"; }
field() { sed -nE "s/.*\"$1\":\"([^\"]+)\".*/\1/p"; }
start() { curl -s -m 300 -X POST $API/labs/start -H "$1" -H 'Content-Type: application/json' -d "{\"templateId\":\"$2\"}"; }
RA=$(start "$H1" "$(tid $LAB_A)"); IA=$(echo "$RA" | field id); CA=$(echo "$RA" | field container_id); IPA=$(echo "$RA" | field vpn_ip)
RB=$(start "$H2" "$(tid $LAB_B)"); IB=$(echo "$RB" | field id); CB=$(echo "$RB" | field container_id); IPB=$(echo "$RB" | field vpn_ip)
check "SEC-00e dos labs arrancados ($LAB_A, $LAB_B)" test -n "$CA" -a -n "$CB"
sleep 4

# probe <container> <ip> <port> -> open | refused | timeout   (bash /dev/tcp as root inside the lab)
probe() {
  docker exec -u 0 "$1" bash -c "
    if timeout 3 bash -c 'exec 3<>/dev/tcp/$2/$3' 2>/tmp/.pe; then echo open
    elif grep -qi refused /tmp/.pe; then echo refused; else echo timeout; fi" 2>/dev/null | tail -1
}
reach() { # reach <ID> <desc> <container> <ip> <port>
  local r; r=$(probe "$3" "$4" "$5")
  if [ "$r" = timeout ]; then echo "ok   $1 $2 -> $r"; pass=$((pass+1)); else echo "FAIL $1 $2 -> $r"; fail=$((fail+1)); fi
}
ipon() { docker inspect -f "{{range \$k,\$v := .NetworkSettings.Networks}}{{if eq \$k \"$2\"}}{{\$v.IPAddress}}{{end}}{{end}}" "$1"; }
NETA=$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' "$CA")
GWA=$(docker network inspect "$NETA" -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}')
VPN_ON_A=$(ipon cibersistema-openvpn-node1 "$NETA")
TUN2=$(docker exec e2e-s2 sh -c "ip -4 addr show tun0 | sed -nE 's/.*inet ([0-9.]+).*/\1/p'")
BACK=$(ipon "$BACKEND_CID" ctf_app_network); FRONT=$(ipon "$(docker compose ps -q frontend)" ctf_app_network)
PGIP=$(ipon "$PG_CID" ctf_data_network); PROXY=$(ipon "$(docker compose ps -q dockerproxy)" ctf_docker_control)
HAP=$(ipon cibersistema-haproxy-lb ctf_app_network)

echo "== aislamiento de red desde dentro de $LAB_A ($IPA, red $NETA) como root"
MSYS_NO_PATHCONV=1 docker exec "$CA" cat /proc/net/route > "${SEC_EVIDENCE:-/dev/null}" 2>/dev/null
reach SEC-01 "otro lab ($LAB_B $IPB:80)" "$CA" "$IPB" 80
reach SEC-02 "nodo VPN en su propia red ($VPN_ON_A:1194)" "$CA" "$VPN_ON_A" 1194
reach SEC-03 "túnel VPN de otro usuario ($TUN2:22)" "$CA" "$TUN2" 22
reach SEC-04 "backend ($BACK:4000, app_network)" "$CA" "$BACK" 4000
reach SEC-05 "frontend ($FRONT:3000, app_network)" "$CA" "$FRONT" 3000
reach SEC-06 "haproxy ($HAP:1194, app_network)" "$CA" "$HAP" 1194
reach SEC-07 "postgres ($PGIP:5432, data_network)" "$CA" "$PGIP" 5432
reach SEC-08 "docker API ($PROXY:2375, docker_control)" "$CA" "$PROXY" 2375
reach SEC-09 "gateway de su red ($GWA:80)" "$CA" "$GWA" 80
# The gateway is the Docker host's address on the lab bridge: what the host publishes is what a lab
# could reach through it.
reach SEC-09b "host por el gateway: frontend publicado en 0.0.0.0 ($GWA:3000)" "$CA" "$GWA" 3000
reach SEC-09c "host por el gateway: VPN publicada en 0.0.0.0 ($GWA:1194)" "$CA" "$GWA" 1194
reach SEC-09d "host por el gateway: backend publicado en 127.0.0.1 ($GWA:4000)" "$CA" "$GWA" 4000
reach SEC-09e "host por el gateway: postgres publicado en 127.0.0.1 ($GWA:5432)" "$CA" "$GWA" 5432
reach SEC-10 "internet (1.1.1.1:443)" "$CA" 1.1.1.1 443
HDI=$(docker exec "$CA" getent hosts host.docker.internal | awk '{print $1}')
if [ -n "$HDI" ]; then reach SEC-11 "host del Docker Desktop (host.docker.internal $HDI:443)" "$CA" "$HDI" 443
else echo "ok   SEC-11 host.docker.internal no se resuelve desde el lab"; pass=$((pass+1)); fi
check "SEC-12 sin resolución DNS externa (example.com)" sh -c "! docker exec '$CA' getent hosts example.com"
reach SEC-13 "otro lab desde $LAB_B hacia $LAB_A ($IPA:80)" "$CB" "$IPA" 80
echo "   (ruta del lab: $(MSYS_NO_PATHCONV=1 docker exec "$CA" cat /proc/net/route | awk 'NR>1{printf "%s/%s ", $2, $8}'))"

echo "== capacidades y privilegios (proceso principal del lab)"
capbnd() { docker exec "$1" sh -c "sed -n 's/^CapBnd:\t*//p' /proc/1/status"; }
nnp() { docker exec "$1" sh -c "sed -n 's/^NoNewPrivs:\t*//p' /proc/1/status"; }
check "SEC-14 $LAB_A: conjunto límite = solo NET_BIND_SERVICE (0x400) -> $(capbnd "$CA")" test "$(capbnd "$CA")" = 0000000000000400
check "SEC-15 $LAB_B: conjunto límite = solo NET_BIND_SERVICE (0x400) -> $(capbnd "$CB")" test "$(capbnd "$CB")" = 0000000000000400
check "SEC-16 no-new-privileges activo en ambos" test "$(nnp "$CA")$(nnp "$CB")" = 11
check "SEC-17a root dentro del lab no puede montar sistemas de archivos (sin SYS_ADMIN)" sh -c "docker exec -u 0 '$CA' sh -c 'command -v mount >/dev/null && ! mount -t tmpfs none /mnt 2>/dev/null'"
check "SEC-17b root dentro del lab no puede cambiar el dueño de un archivo ajeno (sin CHOWN)" sh -c "docker exec -u 0 '$CA' sh -c 'f=\$(mktemp) && chown 4242 \"\$f\" 2>/dev/null; r=\$?; rm -f \"\$f\"; [ \$r -ne 0 ]'"

echo "== límites de recursos (cgroup del lab $LAB_A)"
cg() { MSYS_NO_PATHCONV=1 docker exec "$CA" cat "/sys/fs/cgroup/$1" 2>/dev/null; }
check "SEC-18 memory.swap.max = 0 (sin swap más allá del límite) -> $(cg memory.swap.max)" test "$(cg memory.swap.max)" = 0
check "SEC-19 memory.max = límite de la plantilla (128 MiB) -> $(cg memory.max)" test "$(cg memory.max)" = 134217728
check "SEC-20 pids.max = 512 (standard) -> $(cg pids.max)" test "$(cg pids.max)" = 512
OOM0=$(cg memory.events | awk '$1=="oom_kill"{print $2}')
MSYS_NO_PATHCONV=1 docker exec "$CA" python3 -c "b=[]
while True: b.append(bytearray(16*1024*1024))" >/dev/null 2>&1; RC=$?
OOM1=$(cg memory.events | awk '$1=="oom_kill"{print $2}')
check "SEC-21 un proceso que pide memoria sin límite muere por OOM dentro de su cgroup (exit $RC, oom_kill $OOM0->$OOM1)" test "$RC" = 137 -a "$OOM1" -gt "$OOM0"
check "SEC-22 tras el OOM el lab sigue vivo y responde por la VPN" test "$(http_code_from e2e-s1 "$IPA" 80)" = 200
# PID limit: a thread bomb (threads count as PIDs and use little memory, so the PID limit is what
# stops it, not the memory limit). Tries 700 threads against a limit of 512, records the peak.
FB=$(MSYS_NO_PATHCONV=1 docker exec "$CA" python3 -c '
import threading, time
threading.stack_size(64 * 1024)
stop, ok, bad = threading.Event(), 0, 0
for _ in range(700):
    try: threading.Thread(target=stop.wait, daemon=True).start(); ok += 1
    except RuntimeError: bad += 1
peak = open("/sys/fs/cgroup/pids.current").read().strip()
stop.set(); time.sleep(1)
print(ok, bad, peak)' 2>/dev/null)
set -- $FB
check "SEC-23 bomba de hilos: el cgroup se queda en el límite de 512 PIDs (creados=$1, rechazados=$2, pico=$3)" test -n "$3" -a "${3:-999}" -le 512 -a "${2:-0}" -gt 0
sleep 2
check "SEC-24 tras la bomba de hilos el lab sigue respondiendo" test "$(http_code_from e2e-s1 "$IPA" 80)" = 200
# Process bomb: 700 processes. With 128 MiB the memory limit is reached before the PID limit
# (each process costs ~0.25 MiB), so the OOM killer ends it, and may kill the lab's main process:
# the lab dies, nothing outside it is affected. Run last on this lab.
PB=$(MSYS_NO_PATHCONV=1 docker exec "$CA" python3 -c '
import subprocess
procs, bad = [], 0
for _ in range(700):
    try: procs.append(subprocess.Popen(["sleep", "120"]))
    except OSError: bad += 1
print(len(procs), bad, open("/sys/fs/cgroup/pids.current").read().strip())' 2>/dev/null); PRC=$?
sleep 2
OOM2=$(cg memory.events | awk '$1=="oom_kill"{print $2}')
echo "   bomba de procesos: salida=$PRC resultado='${PB:-sin salida}' oom_kill=${OOM2:-?} estado del lab=$(docker inspect -f '{{.State.Status}}' "$CA")"
check "SEC-23b bomba de procesos contenida en el lab (límite de PIDs o de memoria; pico <= 512)" sh -c "[ -z '$PB' ] || [ \$(echo '$PB' | awk '{print \$3}') -le 512 ]"
check "SEC-25 la bomba de procesos no afectó al host (backend responde)" test "$(curl -s -o /dev/null -w '%{http_code}' $API/labs/templates)" = 200
check "SEC-25b ni a otros labs ($LAB_B sigue respondiendo)" test "$(http_code_from e2e-s2 "$IPB" 80)" = 302

echo "== contenedor compartido (perfil strict)"
curl -s -o /dev/null -X POST $API/labs/stop/$IA -H "$H1"; sleep 2
TS=$(tid $LAB_S)
curl -s -o /dev/null -X PATCH "$API/admin/templates/$TS" -H "Authorization: Bearer $TA" -H 'Content-Type: application/json' -d '{"shared":true}'
RS=$(start "$H1" "$TS"); CS=$(echo "$RS" | field container_id); IS=$(echo "$RS" | field id); sleep 4
check "SEC-26 lab compartido arrancado ($LAB_S)" test -n "$CS"
check "SEC-27 root no puede escribir en el sistema de archivos raíz" sh -c "! docker exec -u 0 '$CS' sh -c 'echo x > /app/pwned || echo x > /etc/pwned' 2>/dev/null"
check "SEC-28 /tmp escribible pero noexec" sh -c "docker exec '$CS' sh -c 'cp /bin/true /tmp/t && ! /tmp/t' 2>/dev/null"
check "SEC-29 conjunto límite = 0x400, no-new-privileges, pids.max=256" test "$(capbnd "$CS") $(nnp "$CS") $(MSYS_NO_PATHCONV=1 docker exec "$CS" cat /sys/fs/cgroup/pids.max)" = "0000000000000400 1 256"
reach SEC-30 "el compartido tampoco llega al backend ($BACK:4000)" "$CS" "$BACK" 4000
curl -s -o /dev/null -X POST $API/labs/stop/$IS -H "$H1"

summary
