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

echo "[INFO] Comprobando la regla del host contra los labs"
# Sin esta regla un lab llega al host por la IP de su bridge (172.20.N.1). La crea setup-server.sh.
# Falla si el firewall dice que no existe. Si el usuario no puede consultarla (sudo pide contraseña),
# avisa: para poder verificarla, ver docs/infra-docker/PIPELINE_DESPLIEGUE.md, seccion 4 (sudoers solo para este comando).
if out=$(sudo -n iptables -C INPUT -s 172.20.0.0/16 -j DROP 2>&1); then
  echo "[INFO] Regla 172.20.0.0/16 DROP presente"
elif printf '%s' "$out" | grep -qiE 'bad rule|no chain'; then
  echo "[ERROR] Falta la regla 'iptables -I INPUT -s 172.20.0.0/16 -j DROP' (ver scripts/setup-server.sh)." >&2
  exit 1
else
  echo "[WARN] No se pudo comprobar la regla de iptables ($out). Despliegue sin verificarla." >&2
fi

echo "[INFO] Comprobando vulnerabilidades criticas en las imagenes VPN"
docker compose build openvpn-node1 haproxy
rc=0; bash scripts/infra-tests/scan-vpn-images.sh --gate || rc=$?
if [ "$rc" = 2 ]; then
  # Puede haber correccion que la cache no aplico: se reconstruye desde cero y se vuelve a escanear.
  docker compose build --pull --no-cache openvpn-node1 haproxy
  rc=0; bash scripts/infra-tests/scan-vpn-images.sh --gate || rc=$?
  if [ "$rc" = 2 ]; then
    echo "[ERROR] Vulnerabilidades criticas con correccion en las imagenes VPN. No se despliega." >&2
    exit 1
  fi
fi
# Si el escaner no puede ejecutarse (sin red, por ejemplo) se avisa y no se detiene el despliegue.
[ "$rc" = 0 ] || echo "[WARN] No se pudo escanear las imagenes VPN. Despliegue sin esta comprobacion." >&2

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
