#!/bin/bash
# Runs the review-worker unit tests (`node --test`) in a container: no Node.js needed on the host.
# The repository root is mounted so the test that checks every labs/*/Dockerfile can read labs/.
#   scripts/infra-tests/node-test.sh [node --test args...]
set -euo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1
ROOT=$(pwd -W 2>/dev/null || pwd)
# The tests need no dependencies (checks.js only reads allowed-images.json), so no npm install.
docker run --rm -v "$ROOT:/repo:ro" -w /repo/review-worker "${NODE_IMAGE:-node:22-bookworm-slim}" \
  node --test "$@"
