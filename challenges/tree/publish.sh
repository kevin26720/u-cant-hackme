#!/bin/bash
# Regenera, publica (MinIO + Postgres) y verifica los retos de archivos.
# Requiere el stack levantado. Ejecutar desde la raíz del repo.
set -e
T="$(pwd -W 2>/dev/null || pwd)/challenges/tree"
E=challenges/tree/.publish.env
trap 'rm -f $E' EXIT
{ grep -E '^(POSTGRES_DB|POSTGRES_USER|POSTGRES_PASSWORD|MINIO_ROOT_USER|MINIO_ROOT_PASSWORD|MINIO_BUCKET|ADMIN_PASSWORD)=' .env | tr -d '\r'
  echo "ADMIN_EMAIL=${ADMIN_EMAIL:-admin@ops.range}"; echo "PGHOST=postgres"; } > $E
export MSYS_NO_PATHCONV=1
docker run --rm -v "$T:/w" -w /w python:3.11-slim python build.py
docker run --rm --network ctf_app_network --env-file $E -v "$T:/w" -w /w python:3.11-slim \
  sh -c "pip install -q minio psycopg2-binary 2>&1 | grep -i error; python seed.py | tail -1; python verify.py | grep -v '^ok'"
