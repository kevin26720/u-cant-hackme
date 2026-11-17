#!/usr/bin/env bash
# Phase 8A: LOAD-SHARED before/after a lab change (in Phase 8: the listen backlog, request_queue_size
# 5 -> 128; the ThreadingHTTPServer run is kept as *-threading.txt). Usage: load-shared-8a.sh <tag>
# Runs, one after another (same harness, same machine state):
#   basic-web      GET /                  realistic (1 req/s) N=10..200, stress (no pause) N=10..100
#   sql-injection  POST / (failed login,  realistic N=10..200, stress N=10..100
#                  so SQLite is queried)
# Output: docs/infra-docker/evidence/phase8/load-shared-<lab>-<mode>-<tag>.txt
set -u
tag="${1:?tag, e.g. before or after}"
cd "$(dirname "$0")/../.."
out=docs/infra-docker/evidence/phase8
mkdir -p "$out"
run() { # lab mode think ns body
  local lab=$1 mode=$2 think=$3 ns=$4 body=$5 f="$out/load-shared-$1-$2-$tag.txt"
  echo ">>> $lab $mode ($tag) -> $f"
  LOAD_SHARED_LAB=$lab LOAD_SHARED_THINK_MS=$think LOAD_SHARED_N=$ns LOAD_SHARED_BODY=$body \
    scripts/infra-tests/it-test.sh -run TestIntegrationSharedLoad -v ./internal/labs/ >"$f" 2>&1
  echo "exit $?"
  grep '^LOAD-SHARED ' "$f" | sed -E 's/.*(N=[0-9]+).*(requests_ok=[0-9]+ errors=[0-9]+).*(rps=[0-9.]+ lat_p50=[0-9.]+ms lat_p95=[0-9.]+ms lat_p99=[0-9.]+ms).*(peak_pids=[0-9]+).*(peak_cpu=[0-9]+%).*(cpu_throttled=[0-9/]+).*(alive=[a-z]+).*(leftovers=[0-9/]+).*/  \1 \2 \3 \4 \5 \6 \7 \8/'
}
login='username=player&password=wrong'
run basic-web     realistic 1000 10,25,50,100,200 ''
run basic-web     stress    0    10,25,50,100     ''
run sql-injection realistic 1000 10,25,50,100,200 "$login"
run sql-injection stress    0    10,25,50,100     "$login"
