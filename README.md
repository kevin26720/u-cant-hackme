# OPS:RANGE // CiberSistema CTF Platform

A highly tactical, "Living System" Capture The Flag (CTF) platform built for offensive security training. It features dynamically instantiated Docker laboratories, isolated networking, an embedded Kali Linux Web Terminal, and seamless OpenVPN integration.

## 🚀 Key Features

*   **Tactical "Living System" UI**: An immersive, microfrontend-based interface built with Next.js 15, React 19, Framer Motion, and Tailwind CSS. The UI features fluid animations, dynamic grids, and reactive micro-interactions that feel like a real operating system.
*   **Dual Access Paradigms**:
    *   **Direct Access (PicoCTF Style)**: Web-based challenges are automatically mapped to random host ports and are accessible instantly via the browser (e.g., `http://your-domain.com:12345`) without requiring a VPN.
    *   **Internal Network (HTB Style)**: Complex challenges reside in isolated `172.20.x.x` subnets without exposing public ports. Users download auto-generated `.ovpn` profiles to connect their local machines to the vulnerable labs.
*   **Embedded Web Terminal**: Spawn a fully-functional Kali Linux attacker container equipped with network tools (`nmap`, `python`, `netcat`) directly in your browser. The attacker container joins the victim's isolated Docker network, allowing instant engagement with zero local setup.
*   **Automated PKI & Orchestration**: Powered by `Dockerode`, the NestJS backend dynamically spins up vulnerable images, assigns subnets, handles OpenVPN cert generation (`easyrsa`), and manages `iptables` network routing on the fly.

## 🏗️ Architecture Stack

*   **Backend**: NestJS 10 + TypeORM + PostgreSQL 16
*   **Frontend**: Next.js 15 (App Router) + Zustand (Event Bus) + Framer Motion
*   **Infrastructure Manager**: Dockerode (Container & Network Lifecycle)
*   **VPN Server**: OpenVPN (UDP 1194) with automatic PKI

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
