#!/usr/bin/env bash
# Despliegue de U can't hackme en el servidor Linux. Lo ejecuta el runner self-hosted
# (.github/workflows/deploy.yml) desde su checkout; también sirve a mano.
#
# El código se copia a $DEPLOY_DIR; el .env y los volúmenes NO viajan con el repo:
# el .env vive solo en el servidor ($DEPLOY_DIR/.env, creado a partir de .env.example).
set -euo pipefail
cd "$(dirname "$0")/.."
SRC=$(pwd)
DEPLOY_DIR=${DEPLOY_DIR:-$HOME/u-cant-hackme}
export COMPOSE_PROJECT_NAME=${COMPOSE_PROJECT_NAME:-ucanthackme}
export COMPOSE_FILE=docker-compose.yml:docker-compose.server.yml

mkdir -p "$DEPLOY_DIR"
if [ ! -f "$DEPLOY_DIR/.env" ]; then
  echo "[ERROR] Falta $DEPLOY_DIR/.env. Créalo a partir de .env.example (secretos nuevos) y reintenta." >&2
  exit 1
fi

echo "[INFO] Copiando código a $DEPLOY_DIR"
tar -C "$SRC" --exclude=.git --exclude=node_modules --exclude=.next --exclude=.env \
    --exclude='openvpn-cluster/config/pki' --exclude='openvpn-cluster/config/crl' \
    -cf - . | tar -C "$DEPLOY_DIR" -xf -
cd "$DEPLOY_DIR"

echo "[INFO] Comprobando secretos"
bash scripts/check-prod-secrets.sh .env   # falla el despliegue con secretos por defecto

echo "[INFO] Construyendo y levantando"
docker compose up -d --build --remove-orphans

echo "[INFO] Publicando retos en MinIO"
COMPOSE="docker compose" bash scripts/publish-labs.sh
docker compose restart backend

echo "[INFO] Publicando retos de descarga del árbol (idempotente)"
sleep 15   # el backend acaba de reiniciar
bash challenges/tree/publish.sh
docker compose restart backend
sleep 15

echo "[INFO] Esperando a que los servicios estén sanos"
for _ in $(seq 1 60); do
  bad=$(docker compose ps --format '{{.Name}} {{.State}} {{.Health}}' | grep -Ev ' running (healthy)?$| exited 0' || true)
  [ -z "$bad" ] && break
  sleep 5
done
docker compose ps
[ -z "$bad" ] || { echo "[ERROR] Servicios no sanos:"; echo "$bad"; exit 1; }

bash scripts/infra-tests/svc-checks.sh
echo "[SUCCESS] U can't hackme desplegado."
