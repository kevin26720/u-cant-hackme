#!/bin/bash
# Runs `go test` for the backend inside a golang container, against a throw-away
# Postgres (container ctf-test-pg). No Go toolchain is needed on the host.
#
#   scripts/infra-tests/go-test.sh [go test args...]     (default: ./...)
#
# The test container shares ctf-test-pg's network namespace, so it reaches the
# database on localhost:5432 without creating a new Docker network (an
# auto-assigned subnet could land inside 172.20.0.0/16, the lab range).
set -euo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1

PG=${TEST_PG_CONTAINER:-ctf-test-pg}
GO_IMAGE=${GO_IMAGE:-golang:1.27-alpine}

if ! docker inspect -f '{{.State.Running}}' "$PG" 2>/dev/null | grep -q true; then
  docker rm -f "$PG" >/dev/null 2>&1 || true
  docker run -d --name "$PG" -e POSTGRES_USER=ctf_user -e POSTGRES_DB=ctf_test \
    -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
  # No host port: the tests join this container's network namespace, and a fixed host port can fall
  # inside a range Windows reserves at boot (netsh interface ipv4 show excludedportrange protocol=tcp).
fi
for _ in $(seq 1 30); do docker exec "$PG" pg_isready -U ctf_user -d ctf_test >/dev/null 2>&1 && break; sleep 1; done

ROOT=$(pwd -W 2>/dev/null || pwd)
[ $# -eq 0 ] && set -- ./...
# The repo root is mounted (not only backend/) because some tests read
# ../openvpn-cluster and ../labs relative to their package.
docker run --rm --network "container:$PG" \
  -v "$ROOT:/repo" -v ctf-go-mod-cache:/go/pkg/mod -v ctf-go-build-cache:/root/.cache/go-build \
  -w /repo/backend \
  -e TEST_DATABASE_URL="postgres://ctf_user@localhost:5432/ctf_test?sslmode=disable&timezone=UTC" \
  -e CGO_ENABLED=0 \
  "$GO_IMAGE" go test -p 1 "$@"
# -p 1: every package migrates the shared test database on its first test; run
# in parallel against a fresh database, two CREATE EXTENSION calls race.
