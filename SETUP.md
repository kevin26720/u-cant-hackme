# Puesta en marcha con Docker (para colaboradores)

Todo corre en contenedores: no necesitas instalar Go, Node ni Postgres. Esta guía deja la plataforma
funcionando en tu máquina, con tu propia base de datos, para que puedas desarrollar y probar.

## 0. Qué necesitas

| Qué | Detalle |
|---|---|
| Docker | Docker Desktop (Windows/macOS) o Docker Engine 24+ con el plugin Compose v2 (`docker compose version`). |
| Memoria para Docker | **8 GB como mínimo** (Docker Desktop: Settings → Resources). Con 12 GB o más se puede probar con holgura. |
| Linux | El módulo `tun` cargado (`sudo modprobe tun`): los nodos OpenVPN usan `/dev/net/tun`. |
| Un cliente OpenVPN | En tu PC, para alcanzar los retos: Windows `winget install OpenVPNTechnologies.OpenVPN`, macOS `brew install openvpn`, Linux `sudo apt install openvpn`. |
| Git | Windows: no cambies los finales de línea; `.gitattributes` ya fuerza LF en scripts y Dockerfiles. |
| Clave de DeepSeek | `DEEPSEEK_API_KEY`. Docker Compose se niega a arrancar si está vacía. Si no vas a usar la IA (generador, revisión de retos, Prompt Injection) pon cualquier texto; solo esas funciones fallarán. |

Puertos que usa en tu máquina (que no estén ocupados): `3000` (web), `4000` (API, solo local), `1194` (VPN),
`3001` y `3002` (Logto, solo local), `5432` (Postgres), `5673`/`15673` (RabbitMQ), `9020`/`9021` (MinIO).

## 1. Clonar

```bash
git clone <url-del-repositorio>
cd <carpeta>
git checkout <rama>
```

## 2. Crear el `.env`

```bash
cp .env.example .env
```

Edita `.env` y cambia, como mínimo:

- `DEEPSEEK_API_KEY` (ver arriba).
- `ADMIN_PASSWORD` (y `ADMIN_EMAIL` si quieres otro correo): es el administrador que se crea al arrancar.
  Sin `ADMIN_PASSWORD` no habrá administrador.
- `MINIO_ROOT_PASSWORD` (8 caracteres o más) y `RABBITMQ_PASSWORD`. Si cambias la de RabbitMQ, ponla también
  dentro de `RABBITMQ_URL`.

Deja vacías por ahora `LOGTO_M2M_APP_ID`, `LOGTO_M2M_APP_SECRET` y `LOGTO_API_RESOURCE`: se rellenan en el paso 4.
El `.env` contiene secretos y **no se sube a Git**.

## 3. Primer arranque

```bash
docker compose up -d --build
```

La primera vez construye las imágenes (varios minutos). Comprueba que todo está arriba con `docker compose ps`.
Hasta completar el paso 4 el backend arranca pero avisa de que Logto no está configurado y todavía no crea al administrador.

## 4. Configurar Logto (una sola vez por máquina)

Logto guarda las identidades (usuarios y contraseñas). Su base de datos es local, así que cada máquina lo configura una vez.

1. Abre <http://localhost:3002> y crea la cuenta de administración de Logto (la pantalla de bienvenida).
2. **Applications → Create application → Machine-to-machine.** Ponle un nombre, y en la ventana de roles
   asígnale **"Logto Management API access"**. Copia su *App ID* y *App secret* a `LOGTO_M2M_APP_ID` y
   `LOGTO_M2M_APP_SECRET`. No uses la app `m-default`: es del tenant de administración de Logto.
3. **API resources → Create API resource** (tipo "Third-party API"). El *API identifier* puede ser cualquier URL,
   por ejemplo `https://api.ctf.local`. Pégala en `LOGTO_API_RESOURCE`. El backend exige que los tokens de
   los usuarios lleven exactamente ese valor.
4. Aplica el `.env` y deja que el backend cree al administrador:

   ```bash
   docker compose up -d backend
   ```

5. Activa el correo como forma de iniciar sesión (además del usuario):

   ```bash
   scripts/logto-enable-email-signin.sh
   ```

No hace falta crear ninguna aplicación web en Logto: el backend crea por sí mismo la que usa para el inicio de sesión.

## 5. Cargar los retos

- **Retos de contenedor (web, etc.):** son las carpetas de `labs/`, que ya están en Git. El backend las detecta al
  arrancar y crea sus plantillas solo.
- **Retos descargables (cripto y forense):** sus archivos no están en Git. Se generan y se publican en MinIO y
  Postgres con:

  ```bash
  challenges/tree/publish.sh
  ```

  Es idempotente: puedes repetirlo cuando quieras. Termina con `25/25 retos OK`. El mapa los encuentra por nombre,
  así que no importa qué IDs reciban en cada máquina.

## 6. Entrar y probar un reto

1. Abre <http://localhost:3000/login> y entra con `ADMIN_EMAIL` y `ADMIN_PASSWORD`. (El administrador ve todos
   los retos; un usuario normal desbloquea los retos abriendo cajas.)
2. Los retos de contenedor **solo son accesibles por la VPN**: en el mapa, abre la ventana de VPN, descarga tu
   `.ovpn` y conéctate (`sudo openvpn --config cibersistema.ovpn`, o importa el archivo en el cliente de Windows).
3. Inicia un reto desde el mapa. Te mostrará su IP (rango `172.20.x.x`); atácalo desde tu propia consola.

## 7. Trabajar día a día

```bash
docker compose up -d --build backend frontend     # tras tocar el código del backend o del frontend
docker compose logs -f backend                     # ver qué hace el backend
docker compose down                                # apagar (conserva los datos)
docker compose down -v                             # apagar y BORRAR todos los datos (bases de datos, MinIO, PKI de la VPN)
```

Pruebas, sin instalar nada:

```bash
# Backend (Go)
docker run --rm -v "$PWD/backend:/src" -w /src golang:1.27-alpine go test ./...
# Frontend (Jest + tipos)
docker run --rm -v "$PWD/frontend:/src:ro" node:20-alpine sh -c \
  "mkdir /app && cd /src && tar cf - --exclude=node_modules --exclude=.next . | tar xf - -C /app && cd /app \
   && npm ci --legacy-peer-deps && npx tsc --noEmit && npx jest"
```

En Git Bash de Windows antepón `MSYS_NO_PATHCONV=1` a los `docker run`. Hay pruebas de punta a punta (con VPN real y
dos usuarios) en `challenges/e2e/shared.sh`.

## 8. Qué se comparte y qué no

| Se comparte por Git | Es local de cada máquina |
|---|---|
| Código, Dockerfiles, `labs/` (retos de contenedor), scripts, el generador de retos descargables | `.env` y sus secretos |
| | Postgres (usuarios, progreso), Logto (identidades), MinIO (archivos de retos), PKI de la VPN |

Cada colaborador tiene sus propios usuarios y su progreso. Un reto nuevo de contenedor se comparte añadiendo su
carpeta a `labs/` y haciendo commit; uno descargable, añadiéndolo a `challenges/tree/build.py`.

## 9. Si algo falla

| Síntoma | Causa y arreglo |
|---|---|
| `DEEPSEEK_API_KEY is required` al hacer `up` | Falta la variable en el `.env` (cualquier texto sirve si no usas la IA). |
| Al iniciar un reto: *"El servidor está al límite de capacidad"* (503) | Docker tiene poca memoria. Dale más (Settings → Resources) o baja la reserva con `PLATFORM_RESERVE_RAM_MB` en el `.env`. |
| *"Conecta tu VPN antes de iniciar el reto"* (412) | La VPN no está conectada, o el backend aún no ve el túnel (espera unos segundos). |
| Un reto no arranca y el log dice `Pool overlaps` | Otra red de Docker ocupa `172.20.0.0/16` (el rango de los retos). Búscala con `docker network ls` y bórrala o muévela. |
| `Access Denied` al descargar un archivo de un reto | MinIO no encuentra los archivos: ejecuta `challenges/tree/publish.sh`. |
| `/login` da error 500 o no entra | `LOGTO_M2M_*` o `LOGTO_API_RESOURCE` vacíos o mal puestos; revisa el paso 4 y mira `docker compose logs backend`. |
| Puerto en uso al arrancar | Cambia el puerto del lado de tu máquina en `docker-compose.yml` (por ejemplo `'127.0.0.1:5432:5432'`). |

Si quieres tener dos copias del proyecto en la misma máquina, crea un `docker-compose.override.yml` que cambie el
nombre de la red (`ctf_app_network`) y los puertos de una de ellas. Ese archivo es solo local y no se sube a Git.

## 10. Para desplegar en un servidor (resumen)

Es el mismo `docker compose`, con estas diferencias: `VPN_SERVER_URL=tcp://<IP o dominio público>:1194`
(solo se exponen el frontend y la VPN; el resto va en 127.0.0.1), las contraseñas del `.env` fuertes, y que
Logto necesita conocer su URL pública (`ENDPOINT` y `ADMIN_ENDPOINT` en el servicio `logto`, `LOGTO_PUBLIC_HOST`
y `LOGTO_ISSUER` en el backend) si no es `localhost`. Los pasos 4 y 5 se repiten en el servidor.
