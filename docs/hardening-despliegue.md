# Hardening del despliegue (servidor)

Checklist de la Fase 0 del plan de hardening. Son pasos de despliegue, no de código.

## 1. Desplegar siempre con el override del servidor

```bash
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d
```

`scripts/deploy-target.sh` ya lo hace (`COMPOSE_FILE`). Con el override, `data_network` es interna y Postgres, RabbitMQ y MinIO no publican puertos: no se alcanzan desde `app_network` (comprobado con nmap). Sin él, en Docker Desktop/WSL2 sí se alcanzaban.

## 2. Regla del host contra los labs (solo servidor Linux)

Un contenedor de lab llega al host por la IP del bridge de su red (`172.20.N.1`). Esto se midió en Docker Desktop, no en el servidor. En el servidor debe existir y quedar **persistente**:

```bash
sudo iptables -I INPUT -s 172.20.0.0/16 -j DROP
sudo apt install iptables-persistent && sudo netfilter-persistent save   # Debian/Ubuntu
sudo iptables -S INPUT | grep 172.20.0.0/16                              # comprobar
```

Prueba: desde un lab, `172.20.N.1` debe dar *timeout*, no *connection refused*.

## 3. Secretos por defecto

```bash
scripts/check-prod-secrets.sh .env
```

Falla si `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD` o `MINIO_ROOT_PASSWORD` están vacíos, iguales al valor por defecto del compose o con menos de 12 caracteres, o si `NODE_ENV` no es `production`. `deploy-target.sh` lo ejecuta y avisa.
En el `.env` de desarrollo de esta máquina fallan Postgres y RabbitMQ (usan el valor por defecto) y `NODE_ENV=development`. En el servidor deben ser distintos.

RabbitMQ no usa `guest/guest`: el usuario por defecto del compose es `ctf_review`. Su consola de gestión (15672) solo es alcanzable desde `data_network`.

## 4. Archivos de los labs

Los retos viven en MinIO; el backend rellena el volumen `labs_data` desde ahí al arrancar. Si el volumen queda vacío, `POST /api/labs/start` devuelve `400 No se pudieron preparar los ficheros`. La causa es que no se ejecutó el publicador:

```bash
scripts/publish-labs.sh            # todos los labs de labs/
scripts/publish-labs.sh basic-web  # solo uno
```

(No es un fallo del compose: es un paso de despliegue documentado en `scripts/publish-labs.sh`.)

## 5. API docs

Con `NODE_ENV=production` el backend no publica `/api/docs` ni `/api/docs-json`.
