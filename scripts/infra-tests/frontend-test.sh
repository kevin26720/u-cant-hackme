#!/bin/bash
# Runs the frontend's jest tests (or the production build) in a Linux container: no Node.js on the host.
# The checkout's node_modules (installed on Windows, with Windows-only native binaries) is NOT used: the
# sources are copied into the container without it, and the dependencies are installed once from
# package-lock.json into the named volume ctf-frontend-node-modules (reinstalled when the lock changes).
#   scripts/infra-tests/frontend-test.sh [jest args...]     e.g. --testPathPattern=community
#   BUILD=1 scripts/infra-tests/frontend-test.sh            runs `npm run build` (type check + Next build)
#   TSC=1 scripts/infra-tests/frontend-test.sh              runs `tsc --noEmit` (type check only)
#   JEST_TZ=Asia/Tokyo scripts/infra-tests/frontend-test.sh  runs the tests with another time zone in the container (default UTC)
set -euo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1
ROOT=$(pwd -W 2>/dev/null || pwd)
CMD='npx jest --ci "$@"'
[ "${BUILD:-0}" = 1 ] && CMD='npm run build'
[ "${TSC:-0}" = 1 ] && CMD='npx tsc --noEmit'
# Phase 8H: the skill tree's structure lives in backend/internal/labs/skilltree.json; the jest test
# __tests__/lib/skilltree-sync.test.ts reads it there (read-only, unless WRITE_SKILLTREE=1, which
# scripts/infra-tests/export-skilltree.sh sets to regenerate it). The reward catalog is the same story:
# __tests__/lib/cosmetics-catalog-sync.test.ts reads backend/internal/cosmetics/catalog.go (always read-only)
# to keep the ids of both sides equal.
TREE_MODE=ro
[ "${WRITE_SKILLTREE:-0}" = 1 ] && TREE_MODE=rw
docker run --rm -v "$ROOT/frontend:/src:ro" -v ctf-frontend-node-modules:/app/node_modules -v ctf-npm-cache:/root/.npm \
  -v "$ROOT/backend/internal/labs:/backend/internal/labs:$TREE_MODE" -v "$ROOT/backend/internal/cosmetics:/backend/internal/cosmetics:ro" -e WRITE_SKILLTREE="${WRITE_SKILLTREE:-0}" \
  -e CI=true -e NEXT_TELEMETRY_DISABLED=1 ${JEST_TZ:+-e TZ="$JEST_TZ"} -w /app "${NODE_IMAGE:-node:22-bookworm-slim}" sh -c '
    set -e
    (cd /src && tar cf - --exclude=./node_modules --exclude=./.next --exclude=./coverage .) | tar xf -
    if ! cmp -s package-lock.json node_modules/.ctf-lock; then
      echo "installing dependencies (package-lock.json changed)..." >&2
      npm ci --legacy-peer-deps --no-audit --no-fund >&2
      cp package-lock.json node_modules/.ctf-lock
    fi
    '"$CMD" sh "$@"
