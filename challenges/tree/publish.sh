#!/bin/bash
# Regenera, publica (MinIO + Postgres) y verifica los retos de archivos del árbol (cripto y forense).
# Idempotente: se puede ejecutar las veces que haga falta. Requiere el stack levantado
# (docker compose up -d). Ejecutar desde la raíz del repo:  challenges/tree/publish.sh
#
# Los archivos de estos retos NO están en git: build.py los genera y seed.py los sube a MinIO y crea
# su plantilla y su flag en Postgres. Por eso este script es el paso de "primer arranque" en una
# máquina nueva (ver SETUP.md). El mapa del frontend los encuentra por nombre, no por UUID.
set -e
T="$(pwd -W 2>/dev/null || pwd)/challenges/tree"
E=challenges/tree/.publish.env
trap 'rm -f $E' EXIT

# Red donde están postgres y minio (ctf_data_network, o la que haya renombrado un override). El backend
# está en varias redes: tomar las suyas concatenaba los nombres (corregido en la Fase 8G).
BACKEND=$(docker compose ps -q backend)
[ -n "$BACKEND" ] || { echo "El backend no está levantado: ejecuta primero 'docker compose up -d'"; exit 1; }
NET=${NET:-$(docker inspect "$(docker compose ps -q postgres)" -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')}

# El administrador con el que se publica: el ADMIN_EMAIL del entorno si existe; si no, el del .env (el mismo que usa el
# backend al arrancar; antes solo se miraba el entorno y en el servidor caía en un valor por defecto que no existe allí);
# y, vacío en los dos, el mismo valor por defecto que docker-compose.yml.
ADMIN_EMAIL="${ADMIN_EMAIL:-$(grep -m1 '^ADMIN_EMAIL=' .env | cut -d= -f2- | tr -d '\r')}"
ADMIN_EMAIL="${ADMIN_EMAIL:-adminErick@uchm.com}"
{ grep -E '^(POSTGRES_DB|POSTGRES_USER|POSTGRES_PASSWORD|MINIO_ROOT_USER|MINIO_ROOT_PASSWORD|MINIO_BUCKET|ADMIN_PASSWORD)=' .env | tr -d '\r'
  echo "ADMIN_EMAIL=$ADMIN_EMAIL"; echo "PGHOST=postgres"; } > $E
export MSYS_NO_PATHCONV=1
docker run --rm -v "$T:/w" -w /w python:3.11-slim python build.py
# La red de datos es interna (sin internet) en el servidor: las dependencias se instalan antes, en una
# imagen construida con la red por defecto, y el sembrado corre con esa imagen.
SEED_IMG=ucanthackme-tree-seed
printf 'FROM python:3.11-slim\nRUN pip install --no-cache-dir minio psycopg2-binary\n' | docker build -q -t "$SEED_IMG" - >/dev/null
docker run --rm --network "$NET" --env-file $E -v "$T:/w" -w /w "$SEED_IMG" \
  sh -c "python seed.py | tail -1; python verify.py | grep -v '^ok'"
