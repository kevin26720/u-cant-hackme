#!/usr/bin/env bash
# Preparación única del servidor para U can't hackme. Ejecutar con sudo, UNA vez:
#   sudo RUNNER_TOKEN=<token de registro> bash scripts/setup-server.sh
# Token: GitHub > repo > Settings > Actions > Runners > New self-hosted runner.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "ejecuta con sudo"; exit 1; }
: "${RUNNER_TOKEN:?falta RUNNER_TOKEN}"
RUN_USER=${RUN_USER:-ctf_server}
REPO_URL=${REPO_URL:-https://github.com/kevin26720/u-cant-hackme}
RUNNER_VERSION=${RUNNER_VERSION:-2.338.2}

# 1. Docker Engine + Compose v2 (repositorio oficial)
if ! command -v docker >/dev/null; then
  apt-get update && apt-get install -y ca-certificates curl git
  curl -fsSL https://get.docker.com | sh
fi
usermod -aG docker "$RUN_USER"

# 2. Regla del host contra los labs (persistente)
iptables -C INPUT -s 172.20.0.0/16 -j DROP 2>/dev/null || iptables -I INPUT -s 172.20.0.0/16 -j DROP
DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent
netfilter-persistent save

# 3. Runner self-hosted como servicio
RDIR=/home/$RUN_USER/actions-runner
sudo -u "$RUN_USER" mkdir -p "$RDIR"
if [ ! -x "$RDIR/run.sh" ]; then
  sudo -u "$RUN_USER" bash -c "cd $RDIR && curl -fsSL -o r.tgz https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz && tar xzf r.tgz && rm r.tgz"
fi
sudo -u "$RUN_USER" bash -c "cd $RDIR && ./config.sh --unattended --url $REPO_URL --token $RUNNER_TOKEN --name ucanthackme-server --labels ucanthackme --replace"
(cd "$RDIR" && ./svc.sh install "$RUN_USER" && ./svc.sh start)
echo "Listo. Crea /home/$RUN_USER/u-cant-hackme/.env (desde .env.example) antes del primer despliegue."
