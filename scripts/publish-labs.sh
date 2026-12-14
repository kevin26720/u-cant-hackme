#!/usr/bin/env bash
# Publish the challenges of the repository (labs/) to MinIO, the platform's single store of challenge
# files (Phase 8B). The backend materialises them into its labs_data volume at start and before each
# lab start, so a change in labs/ reaches the platform only after this script:
#
#   scripts/publish-labs.sh              every lab directory under labs/ (skips labs/_template)
#   scripts/publish-labs.sh basic-web    only the labs named
#
# Idempotent: an unchanged lab is not uploaded again. After changing ctf.* labels, restart the backend
# (the scanner reads them at start). Use the same -f files as the running stack, e.g. on the server:
#   COMPOSE="docker compose -f docker-compose.yml -f docker-compose.server.yml" scripts/publish-labs.sh
set -eu
cd "$(dirname "$0")/.."
COMPOSE=${COMPOSE:-docker compose}
$COMPOSE up -d minio >/dev/null
# MSYS_NO_PATHCONV only for this command (Git Bash would rewrite /src and /app/server).
MSYS_NO_PATHCONV=1 $COMPOSE run --rm --no-deps -T -v ./labs:/src:ro backend /app/server publish-labs /src "$@"
