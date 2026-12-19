# Prefijo del proyecto de docker compose, para nombrar volumenes y contenedores
# (local: zzzizzztemazziberzeguridad; servidor: ucanthackme). Se detecta a partir
# del volumen "<prefijo>_shared_pki"; se puede forzar con COMPOSE_PREFIX=<prefijo>.
COMPOSE_PREFIX="${COMPOSE_PREFIX:-$(docker volume ls -q 2>/dev/null | tr -d '\r' | sed -n 's/_shared_pki$//p' | head -n 1)}"
COMPOSE_PREFIX="${COMPOSE_PREFIX:-zzzizzztemazziberzeguridad}"
