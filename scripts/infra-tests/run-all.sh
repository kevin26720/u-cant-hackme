#!/bin/bash
# Runs every test suite of the Docker infrastructure work and writes the raw output to
# docs/infra-docker/evidence/<run>/ (default: phase7). Summary in <dir>/SUMMARY.txt.
#
#   scripts/infra-tests/run-all.sh            (stack up, from Git Bash; ~1.5 h)
#
# Environment:
#   EVIDENCE=dir        output directory (default docs/infra-docker/evidence/phase7)
#   STRICT_SLUGS="a b"  labs for the forced-strict triage (default: every lab; phase 6 used the
#                       18 labs that worked at baseline, listed in evidence/phase2/triage-strict.txt)
#   SKIP="LOAD IT ..."  suites to skip
#   LOAD_N=5,10,20,40   simultaneous starts for the load test
#
# Suites: UT (go unit, mocked Docker), RW (review-worker node --test), SVC (service functional
# checks), INF (app service hardening + isolation), TRIAGE (every lab, standard + strict), E2E
# (labs.sh, shared.sh, flags.sh), SEC (isolation/limits from inside real labs), IT (Go integration
# through the docker-socket-proxy), LOAD (simultaneous starts, last), SVC-AFTER.
#
# It never switches the stack to docker-compose.server.yml: the INF suite reports which
# configuration is running. MSYS_NO_PATHCONV is set per command, never exported (shared.sh,
# flags.sh and sec-probes.sh need Git Bash path conversion for curl's cookie jar).
cd "$(dirname "$0")/../.." || exit 1
E=${EVIDENCE:-docs/infra-docker/evidence/phase7}
mkdir -p "$E"
S="$E/SUMMARY.txt"
echo "run started $(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$S"
skip() { case " ${SKIP:-} " in *" $1 "*) echo "SKIP $1" | tee -a "$S"; return 0;; esac; return 1; }
run() { # run <SUITE> <file> <cmd...>
  local suite=$1 f=$2; shift 2
  skip "$suite" && return
  echo "== $suite -> $f"
  local t0=$SECONDS
  "$@" > "$E/$f" 2>&1; local rc=$?
  local last; last=$(grep -E 'ok, |fallaron|failed|^# (pass|fail)|^(ok|FAIL)[[:space:]]+ctf-platform|^PASS$|^FAIL$' "$E/$f" | tail -2 | tr '\n' ' ')
  printf '%-10s rc=%-3s %4ss  %s  [%s]\n' "$suite" "$rc" "$((SECONDS - t0))" "$f" "$last" | tee -a "$S"
}
cnt() { docker ps -aq --filter label=ctf.lab=true | wc -l | tr -d ' '; }
nets() { docker network ls -q --filter name=lab_net_ | wc -l | tr -d ' '; }
echo "lab containers before: $(cnt), lab networks before: $(nets)" | tee -a "$S"

# Phase 8B: the platform builds labs from MinIO, so the campaign first publishes the checkout (labs/)
# and checks that every template has its files (and nothing is orphaned).
run PUBLISH    publish-labs.txt      bash scripts/publish-labs.sh
run ORPHANS    check-orphans.txt     env MSYS_NO_PATHCONV=1 docker compose exec -T backend /app/server check-orphans
run UT       ut-go-test.txt        bash scripts/infra-tests/go-test.sh -count=1 -v ./...
run RW       rw-node-test.txt      bash scripts/infra-tests/node-test.sh
run SVC      svc-checks.txt        bash scripts/infra-tests/svc-checks.sh
run INF      inf-checks.txt        bash scripts/infra-tests/inf-checks.sh
if ! skip TRIAGE; then
  rm -f "$E/triage-standard.txt" "$E/triage-strict.txt"
  run TRIAGE-STD triage-standard.log env OUT="$E/triage-standard.txt" SNAPSHOT_DIR="$E/inspect-lab" \
    BASELINE=docs/infra-docker/evidence/phase3/triage-standard.txt bash scripts/infra-tests/triage-labs.sh
  IDS=""  # empty: triage-labs.sh runs every container template
  [ -n "${STRICT_SLUGS:-}" ] && IDS=$(for s in $STRICT_SLUGS; do
    docker exec "$(docker compose ps -q postgres)" psql -U ctf_user -d ctf_platform -tA -c "select id from lab_templates where docker_context='$s'"; done)
  run TRIAGE-STR triage-strict.log env OUT="$E/triage-strict.txt" FORCE_PROFILE=strict \
    BASELINE=docs/infra-docker/evidence/phase3/triage-standard.txt bash scripts/infra-tests/triage-labs.sh $IDS
  sed -i -E 's/"([A-Z0-9_]*(SECRET|PASSWORD|PASS|KEY|TOKEN|FLAG)[A-Z0-9_]*)=[^"]+"/"\1=<redacted>"/g' "$E"/inspect-lab/*.json 2>/dev/null
fi
run E2E-LABS   e2e-labs.txt        env MSYS_NO_PATHCONV=1 bash challenges/e2e/labs.sh
run E2E-SHARED e2e-shared.txt      bash challenges/e2e/shared.sh
run E2E-FLAGS  e2e-flags.txt       bash challenges/e2e/flags.sh
run SEC        sec-probes.txt      env SEC_EVIDENCE="$E/sec-lab-route.txt" bash scripts/infra-tests/sec-probes.sh
run IT         it-test.txt         bash scripts/infra-tests/it-test.sh
if ! skip LOAD; then
  # docker stats of every container (services + labs) every 3 s while the load test runs.
  ( while [ ! -f "$E/.load-done" ]; do docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.PIDs}}' >> "$E/load-docker-stats.txt" 2>/dev/null; sleep 3; done ) &
  SAMPLER=$!
  run LOAD     load-test.txt       env LOAD_N="${LOAD_N:-5,10,20,40}" bash scripts/infra-tests/it-test.sh -run TestIntegrationLoad -v ./internal/labs/
  touch "$E/.load-done"; wait $SAMPLER; rm -f "$E/.load-done"
  grep '^LOAD ' "$E/load-test.txt" | tee -a "$S"
fi
run SVC-AFTER svc-checks-after.txt bash scripts/infra-tests/svc-checks.sh

echo "lab containers after: $(cnt), lab networks after: $(nets)" | tee -a "$S"
echo "run finished $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$S"
cat "$S"
