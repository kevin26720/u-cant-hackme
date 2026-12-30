#!/bin/bash
# INF suite: the running app services match the hardening table of docs/infra-docker/APP_SERVICES_HARDENING.md,
# only the intended ports are published, and the frontend cannot reach the data services or the Docker API.
#
#   scripts/infra-tests/inf-checks.sh           (stack up, from the repo root, Git Bash)
#
# Works with the local configuration and with the server override; it reports which one is running
# (data_network internal or not). It never switches the stack between them. Results are reported
# as measured: in the local configuration the frontend reaches the data services by IP (finding of
# Phase 4), which shows here as FAIL.
cd "$(dirname "$0")/../.." || exit 1
export MSYS_NO_PATHCONV=1
pass=0; fail=0
res() { if [ "$1" = ok ]; then echo "ok   $2"; pass=$((pass+1)); else echo "FAIL $2"; fail=$((fail+1)); fi; }
cid() { docker compose ps -q "$1"; }

# service | user | cap_add (sorted, CAP_ prefix) | read-only | memory bytes | pids | nano cpus | networks (sorted)
EXPECTED="
dockerproxy|root||true|134217728|128|500000000|ctf_docker_control
backend|||true|536870912|256|1000000000|ctf_app_network,ctf_data_network,ctf_docker_control
frontend|node||true|536870912|256|1000000000|ctf_app_network
review-worker|node||true|268435456|128|500000000|ctf_app_network,ctf_data_network
postgres||CAP_CHOWN,CAP_DAC_OVERRIDE,CAP_FOWNER,CAP_SETGID,CAP_SETUID|true|1073741824|256|1000000000|ctf_data_network
rabbitmq||CAP_CHOWN,CAP_DAC_OVERRIDE,CAP_FOWNER,CAP_SETGID,CAP_SETUID|true|536870912|512|1000000000|ctf_data_network
minio|65532||true|536870912|256|500000000|ctf_data_network
logto|||false|805306368|256|1000000000|ctf_app_network,ctf_data_network"

INTERNAL=$(docker network inspect ctf_data_network -f '{{.Internal}}')
echo "== configuración: data_network internal=$INTERNAL ($([ "$INTERNAL" = true ] && echo 'override de servidor' || echo 'local, con puertos de depuración'))"

echo "== hardening de cada servicio (docker inspect)"
for line in $EXPECTED; do
  IFS='|' read -r svc user caps ro mem pids cpu nets <<<"$line"
  c=$(cid "$svc")
  got=$(docker inspect "$c" -f '{{.Config.User}}|{{join .HostConfig.CapDrop ","}}|{{range $i,$x := .HostConfig.CapAdd}}{{if $i}},{{end}}{{$x}}{{end}}|{{.HostConfig.ReadonlyRootfs}}|{{join .HostConfig.SecurityOpt ","}}|{{.HostConfig.Memory}}|{{.HostConfig.MemorySwap}}|{{.HostConfig.PidsLimit}}|{{.HostConfig.NanoCpus}}|{{.HostConfig.Privileged}}')
  IFS='|' read -r guser gdrop gadd gro gsec gmem gswap gpids gcpu gpriv <<<"$got"
  gadd=$(echo "$gadd" | tr ',' '\n' | sort | paste -sd, -)
  gnets=$(docker inspect "$c" -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | tr ' ' '\n' | grep . | sort | paste -sd, -)
  t="INF-$svc"
  [ "$gdrop" = ALL ] && res ok "$t cap_drop ALL" || res fail "$t cap_drop ALL (got '$gdrop')"
  [ "$gadd" = "$caps" ] && res ok "$t cap_add = '${caps:-none}'" || res fail "$t cap_add = '${caps:-none}' (got '$gadd')"
  [ "$gsec" = "no-new-privileges:true" ] && res ok "$t no-new-privileges" || res fail "$t no-new-privileges (got '$gsec')"
  [ "$gro" = "$ro" ] && res ok "$t read-only rootfs = $ro" || res fail "$t read-only rootfs = $ro (got $gro)"
  [ "$guser" = "$user" ] && res ok "$t user = '${user:-image default}'" || res fail "$t user = '${user:-image default}' (got '$guser')"
  [ "$gmem" = "$mem" ] && [ "$gswap" = "$mem" ] && res ok "$t memory = swap = $mem" || res fail "$t memory = swap = $mem (got $gmem / $gswap)"
  [ "$gpids" = "$pids" ] && res ok "$t pids = $pids" || res fail "$t pids = $pids (got $gpids)"
  [ "$gcpu" = "$cpu" ] && res ok "$t cpus = $cpu" || res fail "$t cpus = $cpu (got $gcpu)"
  [ "$gpriv" = false ] && res ok "$t not privileged" || res fail "$t privileged"
  [ "$gnets" = "$nets" ] && res ok "$t networks = $nets" || res fail "$t networks = $nets (got $gnets)"
done

echo "== redes"
[ "$(docker network inspect ctf_docker_control -f '{{.Internal}}')" = true ] && res ok "INF-net docker_control is internal" || res fail "INF-net docker_control is internal"
[ "$(docker network inspect ctf_vpn_network -f '{{.Internal}}')" = true ] && res ok "INF-net vpn_network is internal" || res fail "INF-net vpn_network is internal"
for n in ctf_app_network:172.30.0.0/24 ctf_data_network:172.31.0.0/24 ctf_docker_control:172.31.1.0/24 ctf_vpn_network:172.31.2.0/24 ctf_vpn_edge:172.31.3.0/24; do
  got=$(docker network inspect "${n%%:*}" -f '{{range .IPAM.Config}}{{.Subnet}}{{end}}')
  [ "$got" = "${n#*:}" ] && res ok "INF-net ${n%%:*} subnet ${n#*:} (outside 172.20.0.0/16)" || res fail "INF-net ${n%%:*} subnet ${n#*:} (got $got)"
done
DPN=$(docker inspect "$(cid dockerproxy)" -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}')
MEMBERS=$(docker network inspect ctf_docker_control -f '{{range .Containers}}{{.Name}} {{end}}')
[ "$(echo "$MEMBERS" | wc -w)" -eq 2 ] && res ok "INF-net docker_control has only dockerproxy and backend ($MEMBERS)" || res fail "INF-net docker_control members: $MEMBERS"

echo "== puertos publicados en el host"
for c in $(docker compose ps -q); do
  docker inspect "$c" -f '{{.Name}}{{range $p,$b := .HostConfig.PortBindings}}{{range $b}} {{if .HostIp}}{{.HostIp}}{{else}}0.0.0.0{{end}}:{{.HostPort}}->{{$p}}{{end}}{{end}}'
done | while read -r name binds; do
  for b in $binds; do
    case "$b" in
      0.0.0.0:3000-\>3000/tcp|0.0.0.0:1194-\>1194/tcp) echo "ok   INF-ports $name $b (LAN, expected)";;
      127.0.0.1:*) echo "ok   INF-ports $name $b (loopback only)";;
      *) echo "FAIL INF-ports $name $b (exposed beyond loopback)";;
    esac
  done
done | tee /tmp/.portres
pass=$((pass + $(grep -c '^ok' /tmp/.portres))); fail=$((fail + $(grep -c '^FAIL' /tmp/.portres)))

echo "== aislamiento: desde el frontend"
ip() { docker inspect -f "{{range \$k,\$v := .NetworkSettings.Networks}}{{if eq \$k \"$2\"}}{{\$v.IPAddress}}{{end}}{{end}}" "$(cid "$1")"; }
for t in "postgres 5432 ctf_data_network" "minio 9000 ctf_data_network" "rabbitmq 5672 ctf_data_network" "dockerproxy 2375 ctf_docker_control"; do
  set -- $t; IP=$(ip "$1" "$3")
  r1=$(docker compose exec -T frontend sh -c "nc -z -w 3 $1 $2 && echo reachable || echo blocked" 2>/dev/null | tail -1)
  r2=$(docker compose exec -T frontend sh -c "nc -z -w 3 $IP $2 && echo reachable || echo blocked" 2>/dev/null | tail -1)
  [ "$r1" = blocked ] && res ok "INF-iso frontend -> $1:$2 by name: blocked" || res fail "INF-iso frontend -> $1:$2 by name: $r1"
  [ "$r2" = blocked ] && res ok "INF-iso frontend -> $1:$2 by IP $IP: blocked" || res fail "INF-iso frontend -> $1:$2 by IP $IP: $r2"
done
r=$(docker compose exec -T dockerproxy sh -c "wget -q -T 4 -O /dev/null http://1.1.1.1 && echo egress || echo no-egress" 2>/dev/null | tail -1)
[ "$r" = no-egress ] && res ok "INF-iso dockerproxy has no outbound access" || res fail "INF-iso dockerproxy outbound: $r"

echo; echo "$pass ok, $fail failed"; [ "$fail" -eq 0 ]
