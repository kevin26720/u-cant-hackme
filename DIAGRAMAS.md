# 📐 Diagramas del Sistema — CTF Platform

> Documentación completa de arquitectura: infraestructura, dominio, robustez y lógica de negocio.

---

## Índice

1. [Diagrama de Servidor (Infraestructura)](#1-diagrama-de-servidor--infraestructura)
2. [Diagrama de Dominio (Entidades)](#2-diagrama-de-dominio--entidades)
3. [Diagrama de Robustez](#3-diagrama-de-robustez)
4. [Lógica de Negocio — Registro de Usuario](#4-lógica-de-negocio--registro-de-usuario)
5. [Lógica de Negocio — Login y Autenticación JWT](#5-lógica-de-negocio--login-y-autenticación-jwt)
6. [Lógica de Negocio — Iniciar un Laboratorio](#6-lógica-de-negocio--iniciar-un-laboratorio)
7. [Lógica de Negocio — Envío de Flag](#7-lógica-de-negocio--envío-de-flag)
8. [Lógica de Negocio — Terminal WebSocket](#8-lógica-de-negocio--terminal-websocket)
9. [Lógica de Negocio — Expiración Automática de Labs](#9-lógica-de-negocio--expiración-automática-de-labs)
10. [Flujo de Módulos NestJS](#10-flujo-de-módulos-nestjs)
11. [VPN — Arquitectura de Seguridad Endurecida](#11-vpn--arquitectura-de-seguridad-endurecida)
12. [Docker — Topología Atacante / Víctima](#12-docker--topología-atacante--víctima)
13. [Frontend — Módulo Walkthrough Interactivo](#13-frontend--módulo-walkthrough-interactivo)
14. [Frontend — Wizard de Creación de Escenarios](#14-frontend--wizard-de-creación-de-escenarios)
15. [Frontend — Catálogo de Labs con Búsqueda y Filtros](#15-frontend--catálogo-de-labs-con-búsqueda-y-filtros)
16. [Backend — Endpoint de Logs de Contenedor](#16-backend--endpoint-de-logs-de-contenedor)

---

## 1. Diagrama de Servidor / Infraestructura

Representa el despliegue físico con Docker Compose: contenedores, redes, puertos y volúmenes.

```mermaid
graph TB
    subgraph CLIENT["🖥️ Cliente"]
        BROWSER["Navegador Web"]
        VPNCLIENT["Cliente OpenVPN"]
    end

    subgraph DOCKER["🐳 Docker Compose — app_network (bridge)"]
        direction TB

        subgraph FE["Frontend · puerto 3000"]
            NEXT["Next.js 14\n(React SSR)"]
        end

        subgraph BE["Backend · puerto 4000"]
            NEST["NestJS API\n(REST + WebSocket)"]
        end

        subgraph DB["Base de Datos · puerto 5432"]
            PG["PostgreSQL 16\n(ctf_platform)"]
        end

        subgraph VPN["OpenVPN · puerto 1194/udp"]
            OVPN["OpenVPN Server\n(easyrsa / PKI)"]
        end

        subgraph LABS["Contenedores de Labs (dinámicos)"]
            LAB1["lab_xxxx_1\n(ej: sql-injection)"]
            LAB2["lab_xxxx_2\n(ej: xss-attack)"]
            LABN["lab_xxxx_N\n..."]
        end
    end

    subgraph DOCKER2["🐳 vpn_network (10.8.0.0/24)"]
        VPN2["OpenVPN (enlace VPN)"]
        LABS2["Lab Containers (enlace VPN)"]
    end

    subgraph HOST["🖧 Host Docker"]
        SOCK["Docker Socket\n/var/run/docker.sock"]
        LABSVOL["/labs (read-only)\nDockerfiles de retos"]
    end

    BROWSER -->|"HTTP :3000"| NEXT
    BROWSER -->|"HTTP/WS :4000"| NEST
    VPNCLIENT -->|"UDP :1194"| OVPN

    NEXT -->|"API calls :4000"| NEST
    NEST -->|"TypeORM / SQL :5432"| PG
    NEST -->|"Docker API"| SOCK
    SOCK -->|"create/stop container"| LAB1
    SOCK -->|"create/stop container"| LAB2
    SOCK -->|"exec (VPN cert)"| OVPN
    NEST -->|"read Dockerfiles"| LABSVOL

    PG --- |"postgres_data (volume)"| PG
    OVPN --- |"openvpn_data (volume)"| OVPN

    OVPN -.->|"vpn_network"| VPN2
    LAB1 -.->|"vpn_network"| LABS2
    LAB2 -.->|"vpn_network"| LABS2

    style CLIENT fill:#e8f4fd,stroke:#2196F3
    style DOCKER fill:#f3e5f5,stroke:#9C27B0
    style DOCKER2 fill:#e8f5e9,stroke:#4CAF50
    style HOST fill:#fff3e0,stroke:#FF9800
```

### Resumen de puertos

| Servicio    | Puerto Host | Puerto Contenedor | Protocolo |
|-------------|-------------|-------------------|-----------|
| Frontend    | 3000        | 3000              | TCP/HTTP  |
| Backend     | 4000        | 4000              | TCP/HTTP+WS |
| PostgreSQL  | 5432        | 5432              | TCP       |
| OpenVPN     | 1194        | 1194              | TCP       |
| OpenVPN (2.ª entrada, `haproxy-alt`) | 443 (`VPN_ALT_HOST_PORT`) | 1194 | TCP |
| Labs (dinámico) | aleatorio | 80 / 22 / etc. | TCP     |

> El diagrama anterior es el diseño original. La topología de redes actual (infraestructura
> Docker endurecida) está en la sección 1.1.

### 1.1 Redes Docker (estado actual)

Detalle y evidencia: `docs/infra-docker/APP_SERVICES_HARDENING.md` y `docs/infra-docker/HARDENING_MATRIX.md`.

```mermaid
graph LR
    subgraph LAN["Red interna (LAN)"]
        BROWSER["Navegador"]
        VPNCLIENT["Cliente OpenVPN"]
    end

    subgraph APP["app_network · 172.30.0.0/24"]
        FE["frontend :3000<br/>(user node, read-only)"]
        BE["backend :4000 (127.0.0.1)"]
        LOGTO["logto :3001 (127.0.0.1)"]
        RW["review-worker"]
    end

    subgraph EDGE["vpn_edge · 172.31.3.0/24"]
        HAP["haproxy :1194<br/>haproxy-alt :443"]
    end

    subgraph VPNNET["vpn_network · 172.31.2.0/24 · internal<br/>(nodos y también los HAProxy)"]
        VPN["openvpn-node1..3"]
    end

    subgraph DATA["data_network · 172.31.0.0/24<br/>(internal en el servidor)"]
        PG["postgres"]
        MINIO["minio"]
        MQ["rabbitmq"]
    end

    subgraph CTRL["docker_control · 172.31.1.0/24 · internal"]
        PROXY["docker-socket-proxy"]
    end

    subgraph LABNETS["Redes de labs · 172.20.N.0/24 · internal (una por lab)"]
        LAB1["lab usuario A"]
        LAB2["lab usuario B"]
    end

    DAEMON["Docker daemon<br/>(socket montado en el proxy; el proxy permite<br/>contenedores, redes, imágenes, build y exec)"]

    BROWSER -->|":3000"| FE
    VPNCLIENT -->|":1194 / :443"| HAP --> VPN
    FE -->|"/api"| BE
    BE --> LOGTO
    BE --> PG
    BE --> MINIO
    BE --> MQ
    LOGTO --> PG
    RW --> MQ
    RW -->|"HTTPS (DeepSeek)"| INTERNET["Internet"]
    BE -->|"tcp :2375"| PROXY --> DAEMON
    DAEMON -.->|"crea / elimina"| LAB1
    DAEMON -.->|"crea / elimina"| LAB2
    VPN ---|"conectado a cada red de lab<br/>ACL por usuario (LAB_ACL)"| LAB1
    VPN --- LAB2
```

| Red | Subred | `internal` | Miembros |
|---|---|---|---|
| app_network (`ctf_app_network`) | 172.30.0.0/24 | no | frontend, backend, logto, review-worker |
| vpn_network (`ctf_vpn_network`) | 172.31.2.0/24 | sí | nodos VPN, haproxy, haproxy-alt, pki-init |
| vpn_edge (`ctf_vpn_edge`) | 172.31.3.0/24 | no | haproxy, haproxy-alt (publican los puertos de la VPN) |
| data_network (`ctf_data_network`) | 172.31.0.0/24 | no en local (puertos de depuración en 127.0.0.1); sí en el servidor (`docker-compose.server.yml`) | postgres, minio, rabbitmq, backend, logto, review-worker |
| docker_control (`ctf_docker_control`) | 172.31.1.0/24 | sí | docker-socket-proxy, backend |
| redes de labs (`lab_net_*`) | 172.20.N.0/24 | sí | un lab (o un lab compartido) + los tres nodos VPN |

Un nodo VPN no alcanza el backend, el frontend, Logto ni los datos: su red es `internal`. El backend lo gestiona con
`docker exec`, sin compartir red (comprobado en `scripts/vpn-tests/vpn-security-test.sh`, B8).

Puertos hacia la LAN en el servidor: solo 3000 (frontend), 1194 y 443 (VPN).

---

## 2. Diagrama de Dominio / Entidades

Modelo de datos completo con atributos, tipos y relaciones entre entidades.

```mermaid
classDiagram
    direction TB

    class User {
        +UUID id
        +string email  «unique»
        +string password_hash
        +UserRole role
        +boolean is_active
        +Date created_at
    }

    class UserRole {
        <<enumeration>>
        USER
        ADMIN
    }

    class LabTemplate {
        +UUID id
        +string name
        +string description
        +string docker_image
        +string docker_context
        +Difficulty difficulty
        +number max_time_minutes
        +float cpu_limit
        +string memory_limit
        +string ports
        +boolean is_active
    }

    class Difficulty {
        <<enumeration>>
        EASY
        MEDIUM
        HARD
        INSANE
    }

    class LabInstance {
        +UUID id
        +UUID user_id  «FK»
        +UUID template_id  «FK»
        +string container_id
        +string network_id
        +string vpn_ip
        +number host_port
        +Date started_at
        +Date expires_at
        +LabStatus status
    }

    class LabStatus {
        <<enumeration>>
        RUNNING
        STOPPED
        EXPIRED
        ERROR
    }

    class Flag {
        +UUID id
        +UUID template_id  «FK»
        +string flag_hash  «SHA-256»
        +number points
    }

    class UserFlag {
        +UUID id
        +UUID user_id  «FK»
        +UUID flag_id  «FK»
        +Date submitted_at
        «unique(user_id, flag_id)»
    }

    class AuditLog {
        +UUID id
        +UUID user_id  «FK, nullable»
        +string action
        +jsonb metadata
        +Date timestamp
    }

    User "1" --> "0..*" LabInstance       : owns
    User "1" --> "0..*" UserFlag          : submits
    User "1" --> "0..*" AuditLog          : generates

    LabTemplate "1" --> "0..*" LabInstance : spawns
    LabTemplate "1" --> "0..*" Flag        : contains

    Flag "1" --> "0..*" UserFlag           : captured by

    UserRole .. User
    Difficulty .. LabTemplate
    LabStatus .. LabInstance
```

---

## 3. Diagrama de Robustez

Muestra la separación por capas del sistema: **Frontera** (interfaz de usuario / API), **Controladores** (lógica de coordinación) y **Entidades** (dominio).

```mermaid
graph LR
    %% ── Boundaries (interfaces externas) ──────────────────
    subgraph BOUNDARY["🔲 Fronteras (Boundary)"]
        B_AUTH["AuthController\nPOST /auth/register\nPOST /auth/login\nGET  /auth/me"]
        B_LABS["LabsController\nGET  /labs/templates\nPOST /labs/start\nGET  /labs/active\nPOST /labs/stop/:id"]
        B_FLAGS["FlagsController\nPOST /flags/submit\nGET  /flags/progress"]
        B_RANK["RankingController\nGET  /ranking"]
        B_ADMIN["AdminController\n(solo ADMIN)\nCRUD templates\nCRUD flags\nGET users\nGET audit"]
        B_VPN["VpnController\nGET  /vpn/config\nPOST /vpn/generate"]
        B_TERM["TerminalGateway\nWebSocket /terminal\neventos: start/input/data"]
    end

    %% ── Controllers (servicios de aplicación) ──────────────
    subgraph CTRL["⚙️ Controladores (Controller / Service)"]
        S_AUTH["AuthService\n- register()\n- login()\n- getProfile()"]
        S_LABS["LabsService\n- startLab()\n- stopLab()\n- expireLabs() [cron]"]
        S_FLAGS["FlagsService\n- submitFlag()\n- getUserProgress()"]
        S_RANK["RankingService\n- getRanking()"]
        S_ADMIN["AdminService\n- CRUD templates & flags\n- manage users\n- getAuditLogs()"]
        S_AUDIT["AuditService\n- log(action)"]
        S_DOCKER["DockerService\n- createContainer()\n- removeContainer()\n- buildImage()"]
        S_VPN["VpnService\n- generateClientCert()\n- getOvpnConfig()\n- connectNetworkToVpn()"]
        S_SCAN["LabScannerService\n- syncLabs() [onInit]\n- parseDockerfile()"]
    end

    %% ── Entities (dominio) ─────────────────────────────────
    subgraph ENTITY["📦 Entidades (Entity)"]
        E_USER["User"]
        E_TMPL["LabTemplate"]
        E_INST["LabInstance"]
        E_FLAG["Flag"]
        E_UFLAG["UserFlag"]
        E_AUDIT["AuditLog"]
        E_DOCKER_EXT["Docker Engine\n(externo)"]
        E_VPN_EXT["OpenVPN Container\n(externo)"]
        E_PG["PostgreSQL\n(externo)"]
    end

    %% ── Flujos ─────────────────────────────────────────────
    B_AUTH --> S_AUTH
    B_LABS --> S_LABS
    B_FLAGS --> S_FLAGS
    B_RANK --> S_RANK
    B_ADMIN --> S_ADMIN
    B_VPN --> S_VPN
    B_TERM --> S_LABS
    B_TERM --> S_DOCKER

    S_AUTH --> E_USER
    S_AUTH --> S_VPN
    S_AUTH --> S_AUDIT

    S_LABS --> E_TMPL
    S_LABS --> E_INST
    S_LABS --> S_DOCKER
    S_LABS --> S_VPN
    S_LABS --> S_AUDIT

    S_FLAGS --> E_FLAG
    S_FLAGS --> E_UFLAG
    S_FLAGS --> S_AUDIT

    S_RANK --> E_UFLAG
    S_RANK --> E_USER

    S_ADMIN --> E_TMPL
    S_ADMIN --> E_FLAG
    S_ADMIN --> E_USER
    S_ADMIN --> E_INST
    S_ADMIN --> E_AUDIT

    S_AUDIT --> E_AUDIT

    S_DOCKER --> E_DOCKER_EXT
    S_VPN --> E_VPN_EXT
    E_USER --> E_PG
    E_TMPL --> E_PG
    E_INST --> E_PG
    E_FLAG --> E_PG
    E_UFLAG --> E_PG
    E_AUDIT --> E_PG

    S_SCAN --> E_TMPL
    S_SCAN --> E_FLAG

    style BOUNDARY fill:#dbeafe,stroke:#3B82F6
    style CTRL fill:#fef3c7,stroke:#F59E0B
    style ENTITY fill:#dcfce7,stroke:#22C55E
```

---

## 4. Lógica de Negocio — Registro de Usuario

```mermaid
sequenceDiagram
    actor U as Usuario
    participant AC as AuthController
    participant AS as AuthService
    participant DB as PostgreSQL
    participant VS as VpnService
    participant OV as OpenVPN Container

    U->>AC: POST /api/auth/register<br/>{ email, password }
    AC->>AS: register(dto)

    AS->>DB: SELECT * FROM users WHERE email = ?
    alt Email ya existe
        DB-->>AS: User found
        AS-->>AC: ConflictException 409
        AC-->>U: ❌ 409 Email already registered
    else Email disponible
        DB-->>AS: null
        AS->>AS: bcrypt.hash(password, 12)
        AS->>DB: INSERT INTO users (email, hash, role='user')
        DB-->>AS: User { id, email }

        AS-->>AC: { message: "Registration successful" }
        AC-->>U: ✅ 201 Created

        Note over AS,OV: Generación de certificado VPN (non-blocking)
        AS-)VS: generateClientCert(userId)
        VS->>OV: docker exec easyrsa build-client-full {userId}
        OV-->>VS: cert generado
        VS-->>AS: (async resolved)
    end
```

---

## 5. Lógica de Negocio — Login y Autenticación JWT

```mermaid
sequenceDiagram
    actor U as Usuario
    participant AC as AuthController
    participant AS as AuthService
    participant DB as PostgreSQL
    participant JG as JwtAuthGuard
    participant EP as Endpoint Protegido

    U->>AC: POST /api/auth/login<br/>{ email, password }
    AC->>AS: login(dto)

    AS->>DB: SELECT * FROM users WHERE email = ?

    alt Usuario no encontrado
        DB-->>AS: null
        AS-->>AC: UnauthorizedException 401
        AC-->>U: ❌ 401 Invalid credentials
    else Usuario encontrado
        DB-->>AS: User { id, hash, is_active }

        alt Cuenta desactivada
            AS-->>AC: UnauthorizedException 401
            AC-->>U: ❌ 401 Account deactivated
        else Cuenta activa
            AS->>AS: bcrypt.compare(password, hash)

            alt Contraseña incorrecta
                AS-->>AC: UnauthorizedException 401
                AC-->>U: ❌ 401 Invalid credentials
            else Contraseña correcta
                AS->>AS: jwtService.sign({ sub: id, email })
                AS-->>AC: { access_token, user: { id, email, role } }
                AC-->>U: ✅ 200 { access_token, user }
            end
        end
    end

    Note over U,EP: Llamadas autenticadas posteriores
    U->>JG: GET /api/... Authorization: Bearer <token>
    JG->>JG: jwt.verify(token)
    alt Token inválido / expirado
        JG-->>U: ❌ 401 Unauthorized
    else Token válido
        JG->>EP: req.user = { id, email, role }
        EP-->>U: ✅ Respuesta
    end
```

---

## 6. Lógica de Negocio — Iniciar un Laboratorio

Este es el flujo más complejo: orquesta Docker, VPN, base de datos y planificación de expiración.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant LC as LabsController
    participant LS as LabsService
    participant DS as DockerService
    participant VS as VpnService
    participant DB as PostgreSQL
    participant DK as Docker Engine
    participant OV as OpenVPN

    U->>LC: POST /api/labs/start<br/>{ templateId }
    LC->>LS: startLab(userId, templateId)

    LS->>DB: SELECT instance WHERE user_id=? AND status=RUNNING
    alt Ya tiene un lab activo
        DB-->>LS: LabInstance found
        LS-->>LC: BadRequestException 400
        LC-->>U: ❌ 400 You already have a running lab
    else Sin lab activo
        DB-->>LS: null

        LS->>DB: SELECT * FROM lab_templates WHERE id = ?
        DB-->>LS: LabTemplate { docker_image, docker_context, ports, ... }

        alt Tiene docker_context (build local)
            LS->>DS: buildImage(/labs/{context}, ctf-lab-{name}:latest)
            DS->>DK: docker build -t ctf-lab-{name} /labs/{context}
            DK-->>DS: Image built ✅
        else Sin context (pull de registry)
            LS->>DS: imageExists(docker_image)
            DS->>DK: docker image inspect
            alt No existe localmente
                DS->>DK: docker pull {image}
                DK-->>DS: Image pulled ✅
            end
        end

        LS->>DS: createNetwork(lab_net_{uid}_{ts})
        DS->>DK: docker network create
        DK-->>DS: networkId

        LS->>VS: connectNetworkToVpn(networkId)
        VS->>OV: docker network connect {networkId} ctf-openvpn
        OV-->>VS: ✅ (o warn si falla, no bloquea)

        LS->>DS: createContainer({ image, name, networkId, cpu, mem, ports })
        DS->>DK: docker create + start
        DK-->>DS: { containerId, ipAddress, hostPort }

        LS->>DB: INSERT INTO lab_instances<br/>{ user_id, template_id, container_id,<br/>network_id, vpn_ip, host_port, expires_at }
        DB-->>LS: LabInstance saved

        LS-->>LC: { id, vpn_ip, host_port, expires_at, status: RUNNING }
        LC-->>U: ✅ 201 Lab iniciado
    end
```

---

## 7. Lógica de Negocio — Envío de Flag

```mermaid
sequenceDiagram
    actor U as Usuario
    participant FC as FlagsController
    participant FS as FlagsService
    participant DB as PostgreSQL
    participant AS as AuditService

    U->>FC: POST /api/flags/submit<br/>{ templateId, flag: "CTF{...}" }
    FC->>FS: submitFlag(userId, templateId, rawFlag)

    FS->>FS: SHA-256(rawFlag.trim()) → flagHash

    FS->>DB: SELECT * FROM flags<br/>WHERE template_id=? AND flag_hash=?

    alt Flag hash no coincide
        DB-->>FS: null
        FS-->>FC: BadRequestException 400
        FC-->>U: ❌ 400 Incorrect flag
    else Flag válido
        DB-->>FS: Flag { id, points }

        FS->>DB: SELECT * FROM user_flags<br/>WHERE user_id=? AND flag_id=?

        alt Ya fue enviada antes
            DB-->>FS: UserFlag found
            FS-->>FC: BadRequestException 400
            FC-->>U: ❌ 400 Flag already submitted
        else Primera vez
            DB-->>FS: null
            FS->>DB: INSERT INTO user_flags (user_id, flag_id)
            DB-->>FS: UserFlag saved

            FS-->>FC: { message: "Correct flag!", points: N }
            FC-->>U: ✅ 200 { message, points }

            Note over FS,AS: El AuditInterceptor registra la acción
            AS->>DB: INSERT INTO audit_logs<br/>{ action: "POST /flags/submit", userId }
        end
    end
```

---

## 8. Lógica de Negocio — Terminal WebSocket

```mermaid
sequenceDiagram
    actor U as Usuario
    participant TG as TerminalGateway (WS)
    participant DB as PostgreSQL
    participant DK as Docker Engine

    Note over U,TG: Conexión WebSocket a ws://host:4000/terminal

    U->>TG: connect(auth: { token: "Bearer ..." })
    TG->>TG: jwtService.verify(token) → { sub: userId }
    alt Token inválido
        TG-->>U: disconnect ❌
    else Token válido
        TG-->>U: connected ✅
        Note over TG: client.userId = userId

        U->>TG: emit('start')
        TG->>DB: SELECT * FROM lab_instances<br/>WHERE user_id=? AND status=RUNNING
        alt No hay lab corriendo
            DB-->>TG: null
            TG-->>U: emit('err', 'No running lab')
        else Lab activo
            DB-->>TG: LabInstance { container_id }

            TG->>DK: container.exec({ cmd: ['/bin/sh'], tty: true, stdin: true })
            DK-->>TG: Exec handle

            TG->>DK: exec.start({ hijack: true, stdin: true })
            DK-->>TG: Stream bidireccional

            TG-->>U: emit('data', "# ") — prompt del shell

            loop Sesión activa
                U->>TG: emit('input', "ls -la\n")
                TG->>DK: stream.write("ls -la\n")
                DK-->>TG: stdout data (resultado)
                TG-->>U: emit('data', "total 48\n...")
            end

            U->>TG: disconnect
            TG->>TG: stream.end() — limpia sesión
        end
    end
```

---

## 9. Lógica de Negocio — Expiración Automática de Labs

Proceso programado (cron) que corre cada minuto para limpiar labs expirados.

```mermaid
sequenceDiagram
    participant CRON as @Cron (cada minuto)
    participant LS as LabsService
    participant DB as PostgreSQL
    participant DS as DockerService
    participant VS as VpnService
    participant DK as Docker Engine
    participant OV as OpenVPN

    CRON->>LS: expireOldInstances()

    LS->>DB: SELECT * FROM lab_instances<br/>WHERE status=RUNNING<br/>AND expires_at < NOW()

    loop Para cada instancia expirada
        DB-->>LS: LabInstance { container_id, network_id }

        LS->>DS: removeContainer(container_id)
        DS->>DK: docker stop + rm {container_id}
        DK-->>DS: ✅

        LS->>VS: disconnectNetworkFromVpn(network_id)
        VS->>OV: docker network disconnect {network_id}
        OV-->>VS: ✅

        LS->>DS: removeNetwork(network_id)
        DS->>DK: docker network rm {network_id}
        DK-->>DS: ✅

        LS->>DB: UPDATE lab_instances<br/>SET status = EXPIRED<br/>WHERE id = ?
        DB-->>LS: ✅
    end

    LS-->>CRON: N instancias expiradas procesadas
```

---

## 10. Flujo de Módulos NestJS

Mapa de dependencias entre todos los módulos de la aplicación.

```mermaid
graph TD
    subgraph CORE["Core / Global"]
        CFG["ConfigModule (global)"]
        ORM["TypeOrmModule"]
        THR["ThrottlerModule\n30 req / 60s"]
        SCH["ScheduleModule"]
    end

    subgraph INFRA["Infrastructure"]
        DM["DockerModule\nDockerService"]
        VM["VpnModule\nVpnService\nVpnController"]
        TM["TerminalModule\nTerminalGateway"]
        LSM["LabScannerModule\nLabScannerService (onInit)"]
    end

    subgraph APP["Application Modules"]
        AU["AuthModule\nAuthService\nAuthController\nJwtStrategy"]
        UM["UsersModule\nUsersService"]
        LM["LabsModule\nLabsService\nLabsController"]
        FM["FlagsModule\nFlagsService\nFlagsController"]
        RM["RankingModule\nRankingService\nRankingController"]
        ADM["AdminModule\nAdminService\nAdminController"]
        AUD["AuditModule\nAuditService\nAuditInterceptor"]
    end

    subgraph SHARED["Shared (Guards / Decorators)"]
        JWG["JwtAuthGuard"]
        RG["RolesGuard"]
        CUD["@CurrentUser()"]
        PUB["@Public()"]
        ROL["@Roles()"]
    end

    CFG --> ORM
    CFG --> AU
    CFG --> VM

    AU --> UM
    AU --> VM
    AU --> JWG

    LM --> DM
    LM --> VM
    LM --> ORM

    TM --> ORM

    FM --> ORM

    RM --> ORM

    ADM --> LM
    ADM --> FM
    ADM --> AUD

    LSM --> ORM

    JWG --> AU
    RG --> ROL

    LM --> SCH
    LM --> AUD

    FM --> AUD

    style CORE fill:#e0f2fe,stroke:#0284C7
    style INFRA fill:#fef9c3,stroke:#CA8A04
    style APP fill:#f0fdf4,stroke:#16A34A
    style SHARED fill:#fce7f3,stroke:#DB2777
```

---

## Resumen de la Arquitectura

| Capa | Tecnología | Responsabilidad |
|------|-----------|-----------------|
| **Frontend** | Next.js 14 + Tailwind | UI, SSR, cliente WS |
| **Backend API** | NestJS + TypeORM | REST API, WebSockets, lógica de negocio |
| **Base de Datos** | PostgreSQL 16 | Persistencia de entidades |
| **Orquestación** | Docker Engine API | Ciclo de vida de contenedores de labs |
| **VPN** | OpenVPN + EasyRSA | Acceso seguro a labs desde cliente |
| **Auth** | JWT + bcrypt | Autenticación sin estado |
| **Seguridad** | Helmet, Throttler, Guards | Rate-limiting, CORS, RBAC |
| **Observabilidad** | AuditLog (JSONB) | Registro de todas las acciones |
| **Automatización** | @nestjs/schedule (Cron) | Limpieza de labs expirados |
| **Discovery** | LabScannerService | Auto-registro de retos desde Dockerfiles |
| **IA Generadora** | OpenAI SDK + NVD API | Generación automática de retos CTF y máquinas |
| **Bitácora** | TypeORM + Markdown | Logbook de pentesting con auto-tracking |

---

## 17. Pipeline de Generación Automática con IA

Flujo completo: desde la investigación de CVEs hasta el despliegue del reto generado.

```mermaid
flowchart TD
    subgraph TRIGGERS["Triggers"]
        T1["Cron - Generación programada"]
        T2["Admin Dashboard - Manual"]
    end

    subgraph PHASE1["Fase 1 - Knowledge Base"]
        CVE["CveResearchService"]
        NVD["NVD API v2"]
        CVE --> NVD
        NVD --> CVE
    end

    subgraph PHASE2["Fase 2 - Generador LLM"]
        BP["Blueprint por Categoría"]
        LLM["LlmService - DeepSeek API"]
        BP --> LLM
        CVE --> LLM
    end

    subgraph PHASE3["Fase 3 - Builder + Validator"]
        GEN["ChallengeGeneratorService"]
        VAL{"Validación"}
        FILES["Escribir archivos"]
        RETRY["Retry con feedback"]
        LLM --> GEN
        GEN --> VAL
        VAL --> |OK| FILES
        VAL --> |Error| RETRY
        RETRY --> LLM
    end

    subgraph PHASE4["Fase 4 - Deploy"]
        LABS["labs/slug/"]
        SCAN["LabScannerService.syncLabs"]
        DB["PostgreSQL"]
        FE["Frontend"]
        FILES --> LABS
        LABS --> SCAN
        SCAN --> DB
        DB --> FE
    end

    T1 & T2 --> CVE

    style TRIGGERS fill:#fef3c7,stroke:#F59E0B
    style PHASE1 fill:#dbeafe,stroke:#3B82F6
    style PHASE2 fill:#f3e8ff,stroke:#9333EA
    style PHASE3 fill:#fce7f3,stroke:#DB2777
    style PHASE4 fill:#dcfce7,stroke:#16A34A
```

---

## 18. Lógica de Negocio — Generación AI de Reto CTF

```mermaid
sequenceDiagram
    actor A as Admin
    participant GC as GeneratorController
    participant GS as ChallengeGeneratorService
    participant CVE as CveResearchService
    participant NVD as NVD API v2
    participant LLM as LlmService
    participant AI as LLM Provider
    participant FS as FileSystem
    participant LS as LabScannerService
    participant DB as PostgreSQL

    A->>GC: POST /api/admin/generate/ctf
    GC->>GS: generate(opts)
    GS->>DB: INSERT generation_job PENDING
    GS-->>GC: 202 Accepted jobId

    Note over GS: Pipeline async
    GS->>CVE: searchByCategory
    CVE->>NVD: GET /cves/2.0?keyword=...
    NVD-->>CVE: CVEs
    GS->>GS: buildPrompt blueprint+cves
    GS->>LLM: chatJSON(prompt)
    LLM->>AI: POST /chat/completions
    AI-->>LLM: JSON generado
    LLM-->>GS: GeneratedChallenge
    GS->>GS: validate + SHA256 flag
    GS->>FS: write Dockerfile app.py SOLUTION.md
    GS->>DB: UPDATE job DEPLOYED
```

---

## 19. Módulo Bitácora — Logbook de Pentesting

```mermaid
flowchart LR
    subgraph ACTIONS["Acciones del Usuario"]
        A1["Inicia Lab"]
        A2["Ejecuta comandos"]
        A3["Captura Flag"]
        A4["Escribe notas"]
    end

    subgraph BIT["BitacoraService"]
        B1["createEntry"]
        B2["autoLogFlagCapture"]
        B3["getEntries"]
        B4["exportBitacora"]
    end

    subgraph STORE["Persistencia"]
        DB["PostgreSQL bitacora_entries"]
        MD["Export Markdown"]
    end

    A1 --> B1
    A2 --> B1
    A3 --> B2
    A4 --> B1
    B1 & B2 --> DB
    B3 --> DB
    B4 --> DB
    B4 --> MD

    style ACTIONS fill:#dbeafe,stroke:#3B82F6
    style BIT fill:#fef3c7,stroke:#F59E0B
    style STORE fill:#dcfce7,stroke:#16A34A
```

### Fases del Pentesting

```mermaid
flowchart LR
    R["Reconnaissance"] --> S["Scanning"]
    S --> G["Gaining Access"]
    G --> M["Maintaining Access"]
    M --> C["Covering Tracks"]
```

---

## 20. Diagrama de Dominio Actualizado

```mermaid
classDiagram
    direction TB

    class LabTemplate {
        +UUID id
        +string name
        +string category
        +string challenge_type
        +string generated_by
        +string os_type
        +string[] cve_references
        +string[] hints
        +string solution_md
        +Difficulty difficulty
        +boolean is_active
    }

    class GenerationJob {
        +UUID id
        +string category
        +string challenge_type
        +GenerationStatus status
        +string generated_slug
        +text llm_prompt
        +text llm_response
        +text cve_context
        +number retry_count
    }

    class BitacoraEntry {
        +UUID id
        +UUID user_id
        +UUID lab_template_id
        +EntryType entry_type
        +string title
        +text content
        +string[] tools_used
        +string[] commands_executed
        +PentestPhase phase
    }

    User "1" --> "0..*" BitacoraEntry : escribe
    LabTemplate "1" --> "0..*" BitacoraEntry : referencia
```

---

## 21. DeepSeek — Arquitectura del workflow agéntico

~~~mermaid
flowchart LR
    subgraph CONFIG["Secretos del despliegue"]
        KEY["DEEPSEEK_API_KEY"]
        MODELS["DEEPSEEK_GENERATOR_MODEL / DEEPSEEK_PROMPT_MODEL"]
    end

    subgraph BACKEND["Backend NestJS"]
        GEN["Generación + validación estructural"]
        PROMPT["Prompt Injection Arena"]
        SDK["OpenAI SDK compatible"]
    end

    API["DeepSeek API / HTTPS 443"]

    KEY --> SDK
    MODELS --> SDK
    GEN --> SDK
    PROMPT --> SDK
    SDK --> API
~~~

El backend usa exclusivamente DeepSeek. La generación y validación emplean
deepseek-v4-pro; el laboratorio interactivo usa deepseek-v4-flash. Ambos
comparten una sola credencial y no requieren un contenedor de modelos local.

---

## 22. Categorías CTF y Tipos de Máquina

```mermaid
mindmap
    root((CiberSistema))
        CTF Challenges
            web
            crypto
            forensics
            reversing
            pwn
            network
            cloud
            misc
        Machines
            boot2root
            web-machine
            active-directory
            raspberry-pi
            iot-machine
```

