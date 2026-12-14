#!/usr/bin/env bash
# Phase 8A experiment: which server change removes the F4 tail latency under the lab's 0.5 CPU quota?
# Runs LOAD-SHARED on basic-web (GET) and sql-injection (POST login -> SQLite) for 4 variants:
#   v0  HTTPServer          request_queue_size 5   (code before Phase 8, commit 6255bf2)
#   v1  ThreadingHTTPServer request_queue_size 5   (8A as first planned)
#   vA  HTTPServer          request_queue_size 128 (what 8A ships)
#   vB  ThreadingHTTPServer request_queue_size 128
# Every variant is derived from the pre-Phase-8 files, so a re-run measures the same code whatever is
# checked out. The two lab files are swapped for each variant and the working tree is put back on exit.
# Output: docs/infra-docker/evidence/phase8/load-shared-exp-<variant>-<lab>-<mode>.txt
# Usage: load-shared-8a-variants.sh [variant ...]   (default: v0 v1 vA vB)
set -u
cd "$(dirname "$0")/../.."
out=docs/infra-docker/evidence/phase8
files="labs/basic-web/server.py labs/sql-injection/app.py"
save=$(mktemp -d ./.load8a.XXXX)
for f in $files; do mkdir -p "$save/$(dirname "$f")"; cp "$f" "$save/$f"; done
restore() { for f in $files; do cp "$save/$f" "$f"; done; rm -rf "$save"; echo "restored working-tree lab files"; }
trap restore EXIT

base=6255bf2 # last commit before Phase 8
threaded() { sed -E 's/\bHTTPServer\b/ThreadingHTTPServer/g'; }
backlog() { sed -E 's/^(    )server = (Threading)?HTTPServer/\1\2HTTPServer.request_queue_size = 128  # listen backlog (default 5)\n&/'; }
variant() { # write variant $1 into the lab files
  for f in $files; do
    case $1 in
      v0) git show "$base:$f" >"$f" ;;
      v1) git show "$base:$f" | threaded >"$f" ;;
      vA) git show "$base:$f" | backlog >"$f" ;;
      vB) git show "$base:$f" | threaded | backlog >"$f" ;;
    esac
  done
}

run() { # variant lab mode think ns body
  local f="$out/load-shared-exp-$1-$2-$3.txt"
  echo ">>> $1 $2 $3 -> $f"
  LOAD_SHARED_LAB=$2 LOAD_SHARED_THINK_MS=$4 LOAD_SHARED_N=$5 LOAD_SHARED_BODY=$6 \
    scripts/infra-tests/it-test.sh -run TestIntegrationSharedLoad -v ./internal/labs/ >"$f" 2>&1
  echo "exit $?"
  grep '^LOAD-SHARED ' "$f" | sed -E 's/.*(N=[0-9]+).*(requests_ok=[0-9]+ errors=[0-9]+).*(rps=[0-9.]+ lat_p50=[0-9.]+ms lat_p95=[0-9.]+ms lat_p99=[0-9.]+ms).*(peak_pids=[0-9]+).*(peak_cpu=[0-9]+%).*(cpu_throttled=[0-9/]+).*(alive=[a-z]+).*(leftovers=[0-9/]+).*/  \1 \2 \3 \4 \5 \6 \7 \8/'
}

login='username=player&password=wrong'
for v in ${@:-v0 v1 vA vB}; do
  variant "$v"
  grep -nE 'request_queue_size|HTTPServer\(' $files | sed "s/^/  [$v] /"
  run "$v" basic-web     realistic 1000 25,50,100,200 ''
  run "$v" basic-web     stress    0    10,50,100     ''
  run "$v" sql-injection realistic 1000 25,50,100,200 "$login"
  run "$v" sql-injection stress    0    10,50,100     "$login"
done
