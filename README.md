# U can't hackme

Plataforma de entrenamiento en seguridad ofensiva (CTF): laboratorios en contenedores Docker aislados, a los que cada
usuario llega solo por su propia VPN, más retos descargables de criptografía y forense.

> **¿Quieres levantarla y trabajar en ella?** Sigue [SETUP.md](SETUP.md): Docker, `.env`, Logto, retos y VPN, paso a paso.

## Características

*   **Laboratorios aislados por VPN**: cada reto de contenedor vive en su propia red `172.20.x.x` sin puertos publicados en el host. El usuario descarga su perfil `.ovpn`, se conecta con su cliente OpenVPN y ataca desde su propia consola. Una lista de acceso por usuario en los nodos VPN impide ver los retos de otros.
*   **Retos compartidos y dedicados**: los retos sin estado pueden correr en un único contenedor para todos los usuarios; el resto, uno por usuario. Un límite de capacidad (por defecto 80 % del servidor) evita saturarlo, y los laboratorios inactivos se liberan solos.
*   **Retos descargables**: archivos de cripto y forense servidos desde MinIO.
*   **Identidad con Logto** y pantallas propias de inicio de sesión y registro; el backend (Go) inicia la sesión en Logto en nombre del usuario y el navegador solo guarda cookies `HttpOnly`.
*   **Revisión de retos con IA** (DeepSeek, vía RabbitMQ) antes de publicar un reto nuevo.
*   **Interfaz táctica** en Next.js: mapa de habilidades, ranking, eventos y recompensas.

## Stack

*   **Backend**: Go (chi) + PostgreSQL 16 — `backend/`
*   **Frontend**: Next.js (App Router) + Zustand + Tailwind — `frontend/`
*   **Identidad**: Logto · **Archivos**: MinIO · **Cola**: RabbitMQ
*   **VPN**: OpenVPN endurecido, 3 nodos tras HAProxy, PKI automática — `openvpn-cluster/`, `haproxy/`
*   **Retos**: `labs/` (contenedores) y `challenges/tree/` (descargables)

## Arquitectura

```mermaid
graph TD
    Navegador(["Navegador"])
    Cliente(["Cliente OpenVPN del usuario"])

    subgraph Plataforma
        Front["Frontend (Next.js)"]
        Back["Backend (Go)"]
        Logto["Logto"]
        Worker["review-worker"]
        Proxy["dockerproxy"]
    end

    subgraph Datos
        PG[("PostgreSQL")]
        Minio[("MinIO")]
        Rabbit["RabbitMQ"]
    end

    subgraph VPN
        HA["HAProxy: 1194/tcp"]
        HA2["HAProxy alterno: 443/tcp"]
        Nodos["3 nodos OpenVPN"]
    end

    Labs["Laboratorios (172.20.x.x)"]
    IA["API de DeepSeek"]

    Navegador -->|"3000"| Front
    Front -->|"/api y /socket.io"| Back
    Back --> Logto
    Back --> PG
    Back --> Minio
    Back --> Rabbit
    Logto --> PG
    Rabbit --> Worker
    Worker --> IA
    Back --> Proxy
    Proxy -->|"crea y detiene"| Labs
    Proxy -->|"gestiona con docker exec"| Nodos
    Cliente --> HA
    Cliente --> HA2
    HA --> Nodos
    HA2 --> Nodos
    Nodos -->|"solo los retos del usuario"| Labs
```

Los servicios se reparten en redes Docker separadas. Las subredes son fijas y quedan fuera de `172.20.0.0/16`, el rango reservado a los laboratorios:

| Red | Subred | Para qué |
|---|---|---|
| `ctf_app_network` | `172.30.0.0/24` | Frontend, backend y Logto |
| `ctf_data_network` | `172.31.0.0/24` | PostgreSQL, MinIO y RabbitMQ; el frontend no está en ella |
| `ctf_docker_control` | `172.31.1.0/24` | Backend y proxy de la API de Docker (interna) |
| `ctf_vpn_network` | `172.31.2.0/24` | Nodos OpenVPN y HAProxy (interna): un nodo comprometido no tiene ruta a la plataforma ni a Internet |
| `ctf_vpn_edge` | `172.31.3.0/24` | Entrada de los clientes a los dos HAProxy |

## Estructura del repositorio

```
├── backend/             API en Go: identidad, retos, VPN y administración
├── frontend/            Aplicación Next.js
├── review-worker/       Revisión de retos con DeepSeek (consume de RabbitMQ)
├── openvpn-cluster/     Imagen y configuración de los nodos OpenVPN, e inicio de la PKI
├── haproxy/             Balanceador de la VPN
├── labs/                Retos de contenedor (plantilla en labs/_template/)
├── challenges/tree/     Generador y publicación de los retos descargables
├── challenges/e2e/      Pruebas de punta a punta
├── scripts/             Despliegue, infra-tests/ y vpn-tests/
├── docs/                Documentación de frontend, infraestructura y despliegue
├── docker-compose.yml         Plataforma completa (desarrollo)
└── docker-compose.server.yml  Ajustes para el servidor
```

## Puesta en marcha

```bash
cp .env.example .env          # y edita los valores que indica SETUP.md
docker compose up -d --build
```

El primer arranque necesita además configurar Logto y publicar los retos descargables: sigue [SETUP.md](SETUP.md).
El administrador lo crea el backend con `ADMIN_EMAIL` (del dominio reservado `@uchm.com`) y `ADMIN_PASSWORD`.

La web queda en `http://localhost:3000` y la documentación de la API (Swagger) en `http://localhost:4000/api/docs`.

## Puertos

| Servicio | Puerto en el host | Desarrollo | Servidor |
|---|---|---|---|
| Frontend | `3000` | Público | Público |
| VPN (HAProxy) | `1194/tcp` | Público | Público |
| VPN, segunda entrada (HAProxy alterno) | `443/tcp` (`VPN_ALT_HOST_PORT`) | Público | Público |
| Backend | `4000` | Solo `127.0.0.1` | Solo `127.0.0.1` |
| Logto | `3001` | Solo `127.0.0.1` | Solo `127.0.0.1` |
| Consola de Logto | `3002` | Solo `127.0.0.1` | No se publica |
| PostgreSQL | `5432` | Solo `127.0.0.1` | No se publica |
| RabbitMQ | `5673`, `15673` | Solo `127.0.0.1` | No se publica |
| MinIO | `9020`, `9021` | Solo `127.0.0.1` | No se publica |

Los laboratorios no publican puertos: solo se llega a ellos por la VPN.

## VPN

*   **Perfil por usuario**: la plataforma emite un certificado para cada cuenta y entrega el `.ovpn` con las dos entradas (`1194` y `443`).
*   **Solo el tráfico de los retos** (`172.20.0.0/16`) va por el túnel; la conexión a Internet del usuario no cambia.
*   **Sin VPN no hay reto**: los laboratorios de contenedor no se pueden iniciar sin un túnel activo.
*   **PKI automática**: `pki-init` la crea en el primer arranque y no la reemplaza si ya hay certificados de usuarios.
*   **Cambio de dirección del servidor**: actualiza `VPN_SERVER_URL` en `.env`, recrea el backend (`docker compose up -d backend`) y pide a los usuarios que descarguen de nuevo su perfil. No hace falta borrar la PKI.

> `docker compose down -v` borra todos los datos, incluida la PKI: los perfiles `.ovpn` ya descargados dejan de servir.

## Pruebas

| Qué | Cómo |
|---|---|
| Backend | `bash scripts/infra-tests/go-test.sh` |
| Frontend | `bash scripts/infra-tests/frontend-test.sh` |
| VPN | `scripts/vpn-tests/run-tests.sh <grupo>`; ver su [README](scripts/vpn-tests/README.md). Solo en un entorno sin usuarios: detiene nodos |

## Despliegue

GitHub Actions ejecuta las pruebas con cada push a `master` o `produccion` y despliega solo desde `produccion`, en un runner instalado en el servidor. El código llega a `produccion` desde `master`, nunca desde ramas de trabajo.

Las dos ramas están protegidas en GitHub, sin excepciones:

- **`master`**: admite push directo, pero no se puede borrar ni reescribir con `push --force`.
- **`produccion`**: lo mismo, y solo se cambia con un PR desde `master`. No hace falta la aprobación de otra persona.

## Documentación

| Documento | Contenido |
|---|---|
| [SETUP.md](SETUP.md) | Puesta en marcha local, paso a paso |
| [SERVER_DEPLOYMENT.md](SERVER_DEPLOYMENT.md) | Lista de comprobación para el servidor |
| [PIPELINE_DESPLIEGUE.md](docs/infra-docker/PIPELINE_DESPLIEGUE.md) | Despliegue automático |
| [plan-despliegue.md](docs/plan-despliegue.md) | Esquema de ramas |
| [CAPACITY.md](docs/infra-docker/CAPACITY.md) | Capacidad y límites de los laboratorios |
| [ISOLATION_POLICY.md](docs/infra-docker/ISOLATION_POLICY.md) | Política de aislamiento |
| [DEPLOYMENT_DEEPSEEK.md](DEPLOYMENT_DEEPSEEK.md) | Configuración de DeepSeek, el único proveedor de IA |
| [backend/README.md](backend/README.md) | Estructura y desarrollo del backend |
