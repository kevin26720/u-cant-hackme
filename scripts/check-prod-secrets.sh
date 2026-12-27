#!/usr/bin/env bash
# Pre-flight for the physical server: refuse to deploy with default or empty
# secrets. Reads .env (or the file given as $1) and compares each secret with
# the fallback hard-coded in docker-compose.yml. Never prints the values.
#
#   scripts/check-prod-secrets.sh [.env]
set -u
ENV_FILE="${1:-.env}"
[ -f "$ENV_FILE" ] || { echo "no existe $ENV_FILE"; exit 2; }

get() { grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//'; }

# name:compose-default
CHECKS="POSTGRES_PASSWORD:ctf_secret RABBITMQ_PASSWORD:ctf_review_local MINIO_ROOT_PASSWORD:ctf_minio_change_me"
bad=0
for pair in $CHECKS; do
  name="${pair%%:*}"; def="${pair#*:}"; val="$(get "$name")"
  if [ -z "$val" ]; then
    echo "FALLA  $name no está definido (se usaría el valor por defecto del compose)"; bad=1
  elif [ "$val" = "$def" ]; then
    echo "FALLA  $name usa el valor por defecto del compose"; bad=1
  elif [[ "$val" == change-this* ]]; then
    echo "FALLA  $name usa el valor de ejemplo de .env.example"; bad=1
  elif [ "${#val}" -lt 12 ]; then
    echo "FALLA  $name tiene menos de 12 caracteres"; bad=1
  else
    echo "ok     $name"
  fi
done
env_val="$(get NODE_ENV)"
if [ "$env_val" != "production" ]; then
  echo "FALLA  NODE_ENV=${env_val:-<sin definir>}; en el servidor debe ser production (oculta /api/docs)"; bad=1
else
  echo "ok     NODE_ENV=production"
fi
exit $bad
