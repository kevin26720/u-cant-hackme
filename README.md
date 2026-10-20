# OPS:RANGE // CiberSistema CTF Platform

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

> Lo que sigue más abajo es documentación de una etapa anterior del proyecto (NestJS, terminal web con Kali) y se conserva como referencia histórica; manda lo de arriba y `SETUP.md`.

---

### System Architecture Diagram

```mermaid
graph TD
    User([User / Browser])
    LocalHacker([Local Hacker PC])
    
    subgraph "Frontend (Next.js 15)"
        UI[Tactical Dashboard]
        TerminalUI[Web Terminal Xterm.js]
    end
    
    subgraph "Backend (NestJS)"
        API[REST API]
        DockerSvc[Docker Service]
        VPNSvc[VPN PKI Service]
    end
    
    subgraph "Infrastructure (Docker Host)"
        DB[(PostgreSQL 16)]
        VPN[OpenVPN Server<br/>10.8.0.x]
        DockerProxy[Docker Socket Proxy<br/>tcp://2375]
        
        subgraph "Dynamic Lab Network (172.20.x.x)"
            Lab[Victim Container]
            Kali[Kali Attacker Container]
        end
    end

    User <-->|HTTP/WS| UI
    LocalHacker <-->|UDP 1194| VPN
    User <-->|Direct Public Port| Lab
    
    UI <--> API
    UI <--> TerminalUI
    TerminalUI <-->|Docker EXEC| Kali
    
    API <--> DockerSvc
    API <--> VPNSvc
    API <--> DB
    
    DockerSvc <-->|TCP API Calls| DockerProxy
    DockerProxy -->|Creates / Destroys| Lab
    DockerProxy -->|Creates / Destroys| Kali
    VPNSvc -->|Generates Certs| VPN
    VPN -->|Routes Traffic| Lab
    Kali <-->|Attacks (Same Subnet)| Lab
```

## 📂 Project Structure

```
cibersistema/
├── backend/          NestJS API server & Docker orchestrator
├── frontend/         Next.js tactical UI & Xterm.js terminal
├── openvpn/          Custom OpenVPN Docker image + auto-init scripts
├── labs/             Dockerfiles for vulnerable lab challenges
├── docker-compose.yml
└── .env
```

## 🛠️ Quick Start

### Prerequisites

*   Node.js 20+
*   Docker & Docker Compose

### Development (Local)

1. **Start PostgreSQL & OpenVPN**:
```bash
docker compose up -d postgres openvpn
```

2. **Backend**:
```bash
cd backend
npm install
npm run start:dev
```
*API runs at `http://localhost:4000`. Swagger docs at `http://localhost:4000/api/docs`.*

3. **Frontend**:
```bash
cd frontend
npm install
npm run dev
```
*App runs at `http://localhost:3000`.*

### Production (Docker Compose)

The production setup runs everything behind the isolated Docker daemon.
Ensure you properly set the domain in your `.env` so dynamic links and OpenVPN configs point to your server's public IP.

```bash
# In .env
VPN_SERVER_URL=udp://your-public-ip-or-domain
```

```bash
docker compose up --build -d
```

## 🛡️ Default Ports

| Service               | Port          | Exposure          |
|-----------------------|---------------|-------------------|
| Frontend              | 3000          | Public            |
| Backend API           | 4000          | Public (or Proxy) |
| PostgreSQL            | 5432          | Internal          |
| OpenVPN               | 1194/udp      | Public            |
| Web Challenges        | Random (>30k) | Public            |

## 🚀 Creating the First Admin User

1. Register a standard user through the UI.
2. Promote the user to admin via the database:

```sql
UPDATE users SET role = 'admin' WHERE email = 'admin@example.com';
```

## 📦 Building Lab Images

Labs are built entirely from Dockerfiles. The platform manages spawning instances of images tagged in your system.

```bash
cd labs/basic-web
docker build -t ctf/basic-web:latest .
```
Then create a template via the Admin Panel pointing to `ctf/basic-web:latest`.

## 🔒 OpenVPN Secrets & Connectivity

The OpenVPN container (`openvpn/`) auto-initializes on first boot:
1. Generates the server configuration enforcing **Split-Tunneling** (removing `redirect-gateway`) and strictly isolating internal infrastructure routes.
2. Initializes the PKI (CA + server certificate) in non-interactive batch mode.
3. Automatically applies `iptables` MASQUERADE rules for return traffic, and strict `FORWARD DROP` rules to prevent cross-tenant pivoting between connected hackers.

> **Crucial for Production:**
> If you change your server's public IP or Domain, you MUST update `VPN_SERVER_URL` in `.env` and reset the OpenVPN PKI volume so the new certificates are generated with the correct remote hostname.
> `docker volume rm cibersistema_openvpn_data`


## Despliegue con DeepSeek

La plataforma usa DeepSeek como único proveedor de IA. Configura la clave en el archivo .env de la raíz y sigue [DEPLOYMENT_DEEPSEEK.md](./DEPLOYMENT_DEEPSEEK.md).
