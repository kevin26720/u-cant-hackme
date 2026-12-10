# Despliegue de U can't hackme con DeepSeek

## Arquitectura

El proyecto se despliega como un único stack de Docker Compose:

- Frontend Next.js en el puerto 3000.
- Backend NestJS en el puerto 4000.
- PostgreSQL para datos.
- RabbitMQ para la cola `review_requests` y los eventos `review_events`.
- `review-worker`, que consume la cola y usa exclusivamente la API de DeepSeek.
- OpenVPN en UDP 1194.

No se instala Ollama, no se descargan modelos locales y no se necesita una red
Docker externa. Los modelos configurados son `deepseek-v4-pro` para generación
y revisión, y `deepseek-v4-flash` para interacciones rápidas.

## 1. Requisitos

- Docker Desktop en Windows/macOS, o Docker Engine con Compose v2 en Linux.
- Salida HTTPS hacia `api.deepseek.com`.
- Una API key activa de DeepSeek con saldo.
- Puertos TCP 3000, 4000, 5432, 5672 y 15672; UDP 1194.

En un servidor público no publiques 5432, 5672 ni 15672; déjalos en la red
interna o accede mediante un túnel administrativo.

## 2. Colocar la API key

Desde la raíz del proyecto:

~~~bash
cp .env.example .env
~~~

En Windows PowerShell:

~~~powershell
Copy-Item .env.example .env
~~~

Abre `.env` y reemplaza:

~~~env
DEEPSEEK_API_KEY=sk-tu-clave-real
~~~

No pongas la clave en el frontend ni en variables `NEXT_PUBLIC_*`. El backend
y el worker la reciben desde Compose. `.env` está ignorado por Git.

Para producción cambia también:

~~~env
POSTGRES_PASSWORD=una-clave-larga
DATABASE_PASSWORD=una-clave-larga
JWT_SECRET=un-secreto-aleatorio-de-al-menos-32-bytes
ADMIN_PASSWORD=una-clave-de-administrador-fuerte

RABBITMQ_USER=ctf_review
RABBITMQ_PASSWORD=otra-clave-larga
RABBITMQ_URL=amqp://ctf_review:otra-clave-larga@rabbitmq:5672/

DEEPSEEK_GENERATOR_MODEL=deepseek-v4-pro
DEEPSEEK_REVIEW_MODEL=deepseek-v4-pro
DEEPSEEK_PROMPT_MODEL=deepseek-v4-flash
~~~

Las dos contraseñas de PostgreSQL deben coincidir. El usuario y la contraseña de
`RABBITMQ_URL` deben coincidir con las variables de RabbitMQ.

## 3. Construir y levantar

~~~bash
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
~~~

La primera inicialización de OpenVPN puede tardar hasta tres minutos:

~~~bash
docker compose logs -f backend frontend rabbitmq review-worker openvpn
~~~

El worker está listo al mostrar
`[worker] esperando en review_requests; modelo=deepseek-v4-pro`.

## 4. Verificar

- Aplicación: http://localhost:3000
- Swagger: http://localhost:4000/api/docs
- RabbitMQ Management: http://localhost:15672
- Formulario: administración → Lab Templates → New Template

El formulario envía por multipart los archivos del reto a `POST /api/admin/templates/review`.
El endpoint responde 202 con un job y el frontend consulta su estado, mostrando las
fases En cola, Validación, Análisis DeepSeek, Clasificación y Publicación. Solo
`valid` copia los archivos a `/labs` y crea la plantilla; los demás veredictos
conservan el informe sin publicar el reto.

~~~bash
docker compose ps
docker compose logs --tail 100 review-worker backend
~~~

## 5. Actualizar o detener

~~~bash
git pull
docker compose build
docker compose up -d --remove-orphans
~~~

Para detener conservando datos:

~~~bash
docker compose down
~~~

No uses `docker compose down -v` salvo que quieras borrar PostgreSQL,
RabbitMQ y la PKI de OpenVPN.

## 6. Publicar en Internet

Coloca Caddy, Nginx o Traefik con TLS delante del puerto 3000. El frontend
reenvía `/api` y `/socket.io` al backend. Publica UDP 1194 solo si necesitas
la VPN y protege los puertos administrativos con firewall.

El uso de un proxy TCP (`docker-socket-proxy`) en lugar del montaje directo de `/var/run/docker.sock` proporciona aislamiento para crear contenedores dinámicamente de forma segura. Antes de manejar datos reales, añade migraciones de TypeORM y
desactiva la sincronización automática del esquema.
