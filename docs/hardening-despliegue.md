# Hardening del despliegue (servidor)

Checklist de la Fase 0 del plan de hardening. Son pasos de despliegue, no de código.
Indica qué automatiza el pipeline (`scripts/deploy-server.sh`, ver `docs/infra-docker/PIPELINE_DESPLIEGUE.md`) y qué sigue siendo manual.

| # | Punto | Estado |
|---|---|---|
| 1 | Override del servidor (`docker-compose.server.yml`) | Automático (`deploy-server.sh`) |
| 2 | Regla de iptables contra los labs | Se crea a mano una vez (`setup-server.sh`); el deploy la **comprueba** y falla si falta |
| 3 | Secretos por defecto | Automático: el deploy **falla** si hay secretos por defecto |
| 4 | Archivos de los labs (MinIO) | Automático (`publish-labs.sh` y `challenges/tree/publish.sh`) |
| 5 | API docs apagadas | Automático con `NODE_ENV=production` |

## 1. Desplegar siempre con el override del servidor

```bash
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d
```

`scripts/deploy-server.sh` ya lo hace (`COMPOSE_FILE`). Con el override, `data_network` es interna y Postgres, RabbitMQ y MinIO no publican puertos: no se alcanzan desde `app_network` (comprobado con nmap). Sin él, en Docker Desktop/WSL2 sí se alcanzaban.

## 2. Regla del host contra los labs (solo servidor Linux)

Un contenedor de lab llega al host por la IP del bridge de su red (`172.20.N.1`). Esto se midió en Docker Desktop, no en el servidor. En el servidor debe existir y quedar **persistente**. La crea `scripts/setup-server.sh` (una vez); a mano:

```bash
sudo iptables -I INPUT -s 172.20.0.0/16 -j DROP
sudo apt install iptables-persistent && sudo netfilter-persistent save   # Debian/Ubuntu
sudo iptables -S INPUT | grep 172.20.0.0/16                              # comprobar
```

Prueba: desde un lab, `172.20.N.1` debe dar *timeout*, no *connection refused*.

**Comprobación en cada deploy.** `deploy-server.sh` ejecuta `sudo -n iptables -C INPUT -s 172.20.0.0/16 -j DROP`:
- Regla presente: sigue.
- Regla ausente: el deploy falla.
- No puede consultarla (el usuario no tiene sudo sin contraseña): **avisa y continúa** sin verificar.

Sin sudoers, `ctf_server` pide contraseña para sudo y el deploy cae en el tercer caso. **Estado en el servidor (14/12/2026): la entrada de sudoers ya está creada** (`/etc/sudoers.d/ucanthackme-iptables`) y la regla `172.20.0.0/16 DROP` está presente (`iptables -C` devuelve éxito), así que el deploy la verifica de verdad. Para repetirlo en otro servidor, un administrador debe permitir solo ese comando:

```bash
command -v iptables    # normalmente /usr/sbin/iptables; debe coincidir con la ruta del sudoers
echo 'ctf_server ALL=(root) NOPASSWD: /usr/sbin/iptables -C INPUT -s 172.20.0.0/16 -j DROP' | sudo tee /etc/sudoers.d/ucanthackme-iptables
sudo chmod 440 /etc/sudoers.d/ucanthackme-iptables && sudo visudo -c
```

Sigue pendiente comprobar que la regla sobrevive a un reinicio del servidor (`iptables-persistent` está instalado, pero no se ha probado) y la prueba funcional desde un lab (*timeout* en `172.20.N.1`).

## 3. Secretos por defecto

```bash
scripts/check-prod-secrets.sh .env
```

Falla si `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD` o `MINIO_ROOT_PASSWORD` están vacíos, iguales al valor por defecto del compose o con menos de 12 caracteres, o si `NODE_ENV` no es `production`. `deploy-server.sh` lo ejecuta y **el despliegue falla** si no pasa (`set -e`).
En el `.env` de desarrollo de esta máquina fallan Postgres y RabbitMQ (usan el valor por defecto) y `NODE_ENV=development`. En el servidor deben ser distintos.

RabbitMQ no usa `guest/guest`: el usuario por defecto del compose es `ctf_review`. Su consola de gestión (15672) solo es alcanzable desde `data_network`.

## 4. Archivos de los labs

Los retos viven en MinIO; el backend rellena el volumen `labs_data` desde ahí al arrancar. Si el volumen queda vacío, `POST /api/labs/start` devuelve `400 No se pudieron preparar los ficheros`. La causa es que no se ejecutó el publicador. `deploy-server.sh` ya lo ejecuta; a mano:

```bash
scripts/publish-labs.sh            # todos los labs de labs/
scripts/publish-labs.sh basic-web  # solo uno
```

(No es un fallo del compose: es un paso de despliegue documentado en `scripts/publish-labs.sh`.)

## 5. API docs

Con `NODE_ENV=production` el backend no publica `/api/docs` ni `/api/docs-json`.

## Lo que sigue siendo manual

- `~/u-cant-hackme/.env` en el servidor, con secretos nuevos (nunca viaja con el repo).
- `scripts/setup-server.sh` una vez (Docker, iptables persistente, runner).
- La entrada de sudoers del punto 2 en un servidor nuevo (en el actual ya está creada).
- La protección de ramas en GitHub.
