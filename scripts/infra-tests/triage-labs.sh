#!/bin/bash
# Triage of every container challenge: does it build, does it stay up, does it answer through the
# VPN on each declared port, is the registered flag really inside it, which hardening did Docker
# apply, and can the intended exploit still be run (exploit-probes.sh)?
#
#   scripts/infra-tests/triage-labs.sh [template-id ...]     (stack up, run from Git Bash)
#
# Environment:
#   OUT=file            append result lines to file
#   SNAPSHOT_DIR=dir    save `docker inspect` of each lab container
#   FORCE_PROFILE=strict|standard
#                       run every lab under that profile: the template row is changed in the database
#                       for the duration of the run and restored on exit (the scanner owns these
#                       columns, so this is only for testing)
#   BASELINE=file       a previous triage output; its flag location is reused (default: phase0)
#
# Output, one line per template (pipe separated):
#   name|slug|build|running|ports|flag|hardening|exploit|detail
#     build     ok | FAIL
#     running   yes | no (exited <code>)
#     ports     <port>=<http code | tcp | none> ...
#     flag      file:<path> | embedded:<path> | none   (string hashing to the registered flag_hash)
#     hardening profile summary read back from `docker inspect`
#     exploit   ok | FAIL | -   (intended exploit returned the registered flag; - = no probe)
cd "$(dirname "$0")/../.." || exit 1
export MSYS_NO_PATHCONV=1
. scripts/infra-tests/exploit-probes.sh
API=localhost:4000/api
PGC=$(docker compose ps -q postgres)
PG="docker exec $PGC psql -U ctf_user -d ctf_platform -tA -F|"
OUT=${OUT:-/dev/null}
BASELINE=${BASELINE:-docs/infra-docker/evidence/phase0/triage.txt}
# Inside the repo, not mktemp: docker.exe on Windows cannot resolve Git Bash's /tmp.
W=scripts/infra-tests/.work-triage; mkdir -p "$W"
RESTORE="$W/restore.sql"; : > "$RESTORE"
cleanup() {
  [ -s "$RESTORE" ] && docker exec -i "$PGC" psql -U ctf_user -d ctf_platform -q < "$RESTORE"
  docker rm -f triage-vpn >/dev/null 2>&1; rm -rf "$W"
}
trap cleanup EXIT

PW=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')
ADMIN_EMAIL=$(grep -m1 "^ADMIN_EMAIL=" .env | cut -d= -f2- | tr -d '\r'); ADMIN_EMAIL=${ADMIN_EMAIL:-adminErick@uchm.com}   # el mismo administrador que el backend
TOK=$(curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d "{\"identifier\":\"$ADMIN_EMAIL\",\"password\":\"$PW\"}" | sed -E 's/.*"access_token":"([^"]+)".*/\1/')
H="Authorization: Bearer $TOK"
curl -s -X POST $API/vpn/generate -H "$H" >/dev/null
curl -s $API/vpn/config -H "$H" | sed 's/^remote localhost 1194/remote cibersistema-haproxy-lb 1194/' > "$W/c.ovpn"
ACT=$(curl -s $API/labs/active -H "$H" | sed -nE 's/^\{"id":"([^"]+)".*/\1/p'); [ -n "$ACT" ] && curl -s -X POST $API/labs/stop/$ACT -H "$H" >/dev/null && sleep 2

docker rm -f triage-vpn >/dev/null 2>&1
docker create --name triage-vpn --network ctf_app_network --cap-add NET_ADMIN --device /dev/net/tun \
  --entrypoint sh openvpn-hardened:latest -c 'openvpn --config /c.ovpn --daemon --log /tmp/o.log; sleep 100000' >/dev/null
docker cp "$W/c.ovpn" triage-vpn:/c.ovpn >/dev/null && docker start triage-vpn >/dev/null
for _ in $(seq 1 25); do docker exec triage-vpn sh -c 'ip addr show tun0 2>/dev/null | grep -q inet' && break; sleep 1; done
for _ in $(seq 1 40); do curl -s $API/vpn/status -H "$H" | grep -q '"connected":true' && break; sleep 1; done

if [ $# -gt 0 ]; then IDS="$*"; else
  IDS=$($PG -c "select id from lab_templates where delivery_mode='container' and is_active order by category,name"); fi

# Prefix without '_' so "ADMIN_TOKEN_CTF{...}" yields "CTF{...}".
CTF_RE='[A-Za-z0-9]{2,20}\{[^}[:space:]"'"'"']{3,200}\}'
# Runs inside the lab container: prints "path:candidate" for CTF-looking strings.
FIND='for d in / /app /srv /opt /root /home /var/www /data /usr/src /tmp; do [ -d "$d" ] || continue; \
  if [ "$d" = / ]; then set -- /*.txt /*.db /*.sqlite /flag*; else set -- -r "$d"; fi; \
  grep -aHoE "'"$CTF_RE"'" "$@" 2>/dev/null; done | sort -u'

# matches <hash> : reads candidates on stdin, succeeds if one hashes to <hash>
matches() { local c; while IFS= read -r c; do [ "$(printf '%s' "$c" | sha256sum | cut -d' ' -f1)" = "$1" ] && return 0; done; return 1; }

for TID in $IDS; do
  IFS='|' read -r NAME SLUG PORTS <<<"$($PG -c "select name, coalesce(docker_context,''), ports from lab_templates where id='$TID'")"
  HASH=$($PG -c "select flag_hash from flags where template_id='$TID' limit 1")
  if [ -n "${FORCE_PROFILE:-}" ]; then
    $PG -c "select format('UPDATE lab_templates SET security_profile=%L WHERE id=%L;', security_profile, id) from lab_templates where id='$TID'" >> "$RESTORE"
    $PG -c "UPDATE lab_templates SET security_profile='$FORCE_PROFILE' WHERE id='$TID'" >/dev/null
  fi
  R=$(curl -s -m 600 -X POST $API/labs/start -H "$H" -H 'Content-Type: application/json' -d "{\"templateId\":\"$TID\"}")
  IID=$(echo "$R" | sed -nE 's/.*"id":"([^"]+)".*/\1/p'); IP=$(echo "$R" | sed -nE 's/.*"vpn_ip":"([^"]+)".*/\1/p')
  CID=$(echo "$R" | sed -nE 's/.*"container_id":"([^"]+)".*/\1/p')
  if [ -z "$IID" ]; then
    MSG=$(echo "$R" | sed -nE 's/.*"message":"([^"]+)".*/\1/p' | head -c 300)
    LOG=$(docker compose logs --since 10m backend 2>&1 | grep "failed to build lab image" | grep -F "$TID" | tail -1 | sed -E 's/.*err="?//' | head -c 400)
    line="$NAME|$SLUG|FAIL|-|-|-|-|-|$MSG ${LOG:+| build error: $LOG}"
    echo "$line"; echo "$line" >>"$OUT"; continue
  fi
  # Dynamic templates: the expected flag is this instance's, not the template's registered one.
  MODE=$($PG -c "select flag_mode from lab_templates where id='$TID'")
  if [ "$MODE" = dynamic ]; then HASH=$($PG -c "select coalesce(flag_hash,'') from lab_instances where id='$IID'"); fi
  sleep 4
  ST=$(docker inspect "$CID" -f '{{.State.Running}} {{.State.ExitCode}}' 2>/dev/null)
  RUN=yes; [ "${ST%% *}" = true ] || RUN="no (exited ${ST##* })"
  HARD=$(docker inspect "$CID" -f 'ro={{.HostConfig.ReadonlyRootfs}} drop={{join .HostConfig.CapDrop ","}} add={{join .HostConfig.CapAdd ","}} sec={{join .HostConfig.SecurityOpt ","}} pids={{.HostConfig.PidsLimit}} mem={{.HostConfig.Memory}} swap={{.HostConfig.MemorySwap}} priv={{.HostConfig.Privileged}} user={{.Config.User}}')
  PR=""
  for P in $(echo "$PORTS" | tr ',' ' '); do
    C=$(docker exec triage-vpn sh -c "wget -S -qO /dev/null -T 6 http://$IP:$P/ 2>&1" | grep -m1 -oE 'HTTP/1\.[01] [0-9]+' | awk '{print $2}')
    if [ -z "$C" ]; then docker exec triage-vpn sh -c "timeout 5 nc -z $IP $P" >/dev/null 2>&1 && C=tcp || C=none; fi
    PR="$PR $P=$C"
  done

  # Flag: the location found at baseline is read with `cat` inside the container, first as its own
  # user (the app reads it as that user), then as root. Not `docker cp`: it cannot read tmpfs
  # (per-instance flags live in /run/ctf) and copies a symlink as the link. Otherwise grep inside.
  FL=none
  if [ -n "$HASH" ] && [ "$RUN" = yes ]; then
    KNOWN=$(grep -F "|$SLUG|" "$BASELINE" 2>/dev/null | head -1 | cut -d'|' -f6)
    KPATH=${KNOWN#*:}
    if [ "$MODE" = dynamic ] &&
       { docker exec "$CID" cat /run/ctf/flag 2>/dev/null; docker exec -u 0 "$CID" cat /run/ctf/flag 2>/dev/null; } | grep -aoE "$CTF_RE" | matches "$HASH"; then
      FL="file:/run/ctf/flag"   # written by ctf-init.sh; the lab's own path is a symlink to it
    elif [ -n "$KNOWN" ] && [ "$KNOWN" != none ] && [ "$KNOWN" != - ] &&
       { docker exec "$CID" cat "$KPATH" 2>/dev/null; docker exec -u 0 "$CID" cat "$KPATH" 2>/dev/null; } | grep -aoE "$CTF_RE" | matches "$HASH"; then
      FL=$KNOWN
    elif docker exec "$CID" sh -c 'tr "\0" "\n" < /proc/1/environ' 2>/dev/null | sed -n 's/^CTF_FLAG=//p' | matches "$HASH"; then
      FL="env:CTF_FLAG"   # labs that read the flag from their environment
    else
      while IFS= read -r l; do
        if printf '%s\n' "${l#*:}" | matches "$HASH"; then
          case "${l%%:*}" in *flag*.txt) FL="file:${l%%:*}";; *) FL="embedded:${l%%:*}";; esac; break
        fi
      done < <(docker exec -u 0 "$CID" sh -c "$FIND" 2>/dev/null)
    fi
  fi

  EXP=-; EXPD=""
  if [ "$RUN" = yes ]; then
    BODY=$(probe_lab triage-vpn "$SLUG" "$IP" "$CID"); rc=$?
    if [ $rc -ne 2 ]; then
      if printf '%s' "$BODY" | grep -aoE "$CTF_RE" | matches "$HASH"; then EXP=ok; else EXP=FAIL; fi
      EXPD=$(printf '%s' "$BODY" | grep -aE '^\[(legit|upload)\]' | tr '\n' ' ' | head -c 200)
      [ "$EXP" = FAIL ] && EXPD="$EXPD body: $(printf '%s' "$BODY" | tr '\n' ' ' | sed -E 's/<[^>]*>//g; s/ +/ /g' | head -c 200)"
    fi
    EXPD="writes: $(write_probe "$CID" "$SLUG") $EXPD"
    if [ "$MODE" = dynamic ]; then
      # ctf-init must have removed CTF_FLAG from the lab process (PID 1 after exec) and written the
      # flag file with the lab's mode/owner.
      LEAK=$(docker exec -u 0 "$CID" sh -c 'tr "\0" "\n" < /proc/1/environ | grep -c "^CTF_FLAG="' 2>/dev/null)
      FST=$(docker exec -u 0 "$CID" sh -c 'stat -c "%a:%U" /run/ctf/flag' 2>/dev/null)
      EXPD="dyn: env_CTF_FLAG=${LEAK:-?} flagfile=${FST:-missing} $EXPD"
    fi
  fi
  DET="$EXPD"; [ "$RUN" = yes ] || DET="logs: $(docker logs --tail 3 "$CID" 2>&1 | tr '\n' ' ' | head -c 300)"
  [ "$RUN" = yes ] && ERRS=$(docker logs "$CID" 2>&1 | grep -aiE "read-only file system|permission denied|operation not permitted|EROFS|EACCES|EPERM" | sort -u | head -3 | tr '\n' ' ' | head -c 300) && [ -n "$ERRS" ] && DET="$DET errors: $ERRS"
  line="$NAME|$SLUG|ok|$RUN|${PR# }|$FL|$HARD|$EXP|$DET"
  echo "$line"; echo "$line" >>"$OUT"
  # SNAPSHOT_DIR=dir saves `docker inspect` of each lab container (before/after evidence).
  [ -n "${SNAPSHOT_DIR:-}" ] && mkdir -p "$SNAPSHOT_DIR" && docker inspect "$CID" > "$SNAPSHOT_DIR/${SLUG:-$TID}.json"
  curl -s -X POST $API/labs/stop/$IID -H "$H" >/dev/null; sleep 2
done
