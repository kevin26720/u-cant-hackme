#!/bin/bash
# Runs the Go integration (IT) and load (LOAD) tests (build tag `integration`) against the real
# Docker daemon, THROUGH the docker-socket-proxy of the running stack (DOCKER_HOST=tcp://dockerproxy:2375):
# the test container joins the internal ctf_docker_control network, like the backend. No raw Docker
# socket is mounted. The throw-away test Postgres (ctf-test-pg) is reached through a small internal
# network created for the run (ctf_infra_test, 172.31.9.0/24, outside the lab range 172.20.0.0/16).
#
#   scripts/infra-tests/it-test.sh [go test args...]
#     default: -run 'TestIntegration(Labs|SharedStrict)' -v ./internal/labs/
#     load:    LOAD_N=5,10,20,40 scripts/infra-tests/it-test.sh -run TestIntegrationLoad -v ./internal/labs/
#     shared:  LOAD_SHARED_N=10,25,50,100 [LOAD_SHARED_THINK_MS=1000] [LOAD_SHARED_LAB=basic-web] \
#              scripts/infra-tests/it-test.sh -run TestIntegrationSharedLoad -v ./internal/labs/
set -uo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1
PG=${TEST_PG_CONTAINER:-ctf-test-pg}
NET=ctf_infra_test
NAME=ctf-it-runner
ROOT=$(pwd -W 2>/dev/null || pwd)

docker inspect -f '{{.State.Running}}' "$PG" 2>/dev/null | grep -q true || bash scripts/infra-tests/go-test.sh -run XXX_none ./internal/testutil/ >/dev/null
docker network inspect "$NET" >/dev/null 2>&1 || docker network create --internal --subnet 172.31.9.0/24 "$NET" >/dev/null
docker network connect "$NET" "$PG" 2>/dev/null || true
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1; docker network disconnect "$NET" "$PG" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1; }
trap cleanup EXIT

[ $# -eq 0 ] && set -- -run 'TestIntegration(Labs|SharedStrict)' -v ./internal/labs/
docker rm -f "$NAME" >/dev/null 2>&1
docker create --name "$NAME" --network ctf_docker_control \
  -v "$ROOT:/repo" -v ctf-go-mod-cache:/go/pkg/mod -v ctf-go-build-cache:/root/.cache/go-build -w /repo/backend \
  -e DOCKER_HOST=tcp://dockerproxy:2375 -e GOFLAGS=-mod=mod -e GOPROXY=off -e CGO_ENABLED=0 \
  -e TEST_DATABASE_URL="postgres://ctf_user@$PG:5432/ctf_test?sslmode=disable&timezone=UTC" \
  -e IT_LABS_PATH=/repo/labs -e IT_LABS="${IT_LABS:-}" -e LOAD_N="${LOAD_N:-}" -e LOAD_LAB="${LOAD_LAB:-}" \
  -e LOAD_SHARED_N="${LOAD_SHARED_N:-}" -e LOAD_SHARED_LAB="${LOAD_SHARED_LAB:-}" \
  -e LOAD_SHARED_SECS="${LOAD_SHARED_SECS:-}" -e LOAD_SHARED_THINK_MS="${LOAD_SHARED_THINK_MS:-}" \
  -e LOAD_SHARED_PATH="${LOAD_SHARED_PATH:-}" -e LOAD_SHARED_BODY="${LOAD_SHARED_BODY:-}" \
  "${GO_IMAGE:-golang:1.27-alpine}" go test -tags integration -p 1 -count=1 -timeout 60m "$@" >/dev/null
docker network connect "$NET" "$NAME"
docker start -a "$NAME"
