# Despliegue de U can't hackme con DeepSeek

## Arquitectura

El proyecto se despliega como un único stack de Docker Compose:

- Frontend Next.js en el puerto 3000.
- Backend en Go en el puerto 4000, solo en `127.0.0.1`.
- PostgreSQL para datos.
- RabbitMQ para la cola `review_requests` y los eventos `review_events`.
- `review-worker`, que consume la cola y usa exclusivamente la API de DeepSeek.
- OpenVPN: tres nodos detrás de dos HAProxy, en los puertos TCP 1194 y 443.

No se instala Ollama, no se descargan modelos locales y no se necesita una red
Docker externa. Los modelos configurados son `deepseek-v4-pro` para generación
y revisión, y `deepseek-v4-flash` para interacciones rápidas.

## 1. Requisitos

- Docker Desktop en Windows/macOS, o Docker Engine con Compose v2 en Linux.
- Salida HTTPS hacia `api.deepseek.com`.
- Una API key activa de DeepSeek con saldo.
- Los puertos de la [tabla del README](README.md#puertos). Hacia la red solo se publican
  3000, 1194 y 443, los tres TCP; los demás quedan en `127.0.0.1` o sin publicar.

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

Para seguir el arranque:

~~~bash
docker compose logs -f backend frontend rabbitmq review-worker pki-init openvpn-node1
~~~

El worker está listo al mostrar
`[worker] esperando en review_requests; modelo=deepseek-v4-pro`.

## 4. Verificar

- Aplicación: http://localhost:3000
- Swagger: http://localhost:4000/api/docs (solo en desarrollo)
- RabbitMQ Management: http://localhost:15673 (solo en desarrollo)
- Formulario: administración → subir reto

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
reenvía `/api` y `/socket.io` al backend. Publica los puertos TCP 1194 y 443
solo si necesitas la VPN y protege los puertos administrativos con firewall.

El uso de un proxy TCP (`docker-socket-proxy`) en lugar del montaje directo de `/var/run/docker.sock` proporciona aislamiento para crear contenedores dinámicamente de forma segura.
