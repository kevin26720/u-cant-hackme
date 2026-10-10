# Guia de Inicio y Ejecucion - CiberSistema CTF

Guia paso a paso para levantar toda la plataforma CTF desde cero.

---

## 1. Requisitos Previos

| Herramienta       | Version minima | Para que se usa                          |
|-------------------|----------------|------------------------------------------|
| Docker            | 24+            | Contenedores (DB, VPN, labs)             |
| Docker Compose    | v2+            | Orquestacion de servicios                |
| Node.js           | 20+            | Backend (NestJS) y Frontend (Next.js)    |
| npm               | 10+            | Gestor de paquetes                       |
| Git               | cualquiera     | Control de versiones (opcional)           |

Verifica que esten instalados:

```bash
docker --version
docker compose version
node --version
npm --version
```

---

## 2. Estructura del Proyecto

```
cibersistema/
├── backend/           API REST (NestJS + TypeORM)
│   └── src/
│       ├── modules/       auth, labs, flags, ranking, admin, audit, users
│       ├── domain/        entidades de base de datos (TypeORM)
│       ├── infrastructure/  docker adapter, vpn adapter
│       └── shared/        guards, decorators, filters
├── frontend/          Aplicacion web (Next.js 14 + Tailwind)
│   └── src/
│       ├── app/           paginas (login, register, labs, ranking, admin)
│       ├── components/    componentes UI (shadcn/ui)
│       └── lib/           api client, auth store, utilidades
├── openvpn/           Imagen Docker personalizada de OpenVPN
│   ├── Dockerfile
│   └── scripts/       entrypoint con auto-init de PKI
├── labs/              Imagenes Docker de laboratorios vulnerables
│   └── basic-web/     Ejemplo: servidor web con flag oculta
├── docker-compose.yml Definicion de todos los servicios
├── .env               Variables de entorno
└── .env.example       Plantilla de variables
```

---

## 3. Configuracion Inicial

### 3.1 Crear archivo .env

```bash
cp .env.example .env
```

Contenido del `.env` (ajusta segun tu entorno):

```env
# Base de datos
POSTGRES_DB=ctf_platform
POSTGRES_USER=ctf_user
POSTGRES_PASSWORD=ctf_secret

# Conexion backend -> DB
DATABASE_HOST=localhost          # cambiar a "postgres" si usas Docker Compose completo
DATABASE_PORT=5432
DATABASE_NAME=ctf_platform
DATABASE_USER=ctf_user
DATABASE_PASSWORD=ctf_secret

# JWT
JWT_SECRET=cambia-esto-en-produccion
JWT_EXPIRATION=1h

# Entorno
NODE_ENV=development

# Frontend
NEXT_PUBLIC_API_URL=http://localhost:4000

# VPN
VPN_SERVER_URL=udp://localhost       # en produccion: udp://tu-ip-publica
VPN_CONTAINER_NAME=ctf-openvpn
```

### 3.2 Instalar dependencias

```bash
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
```

---

## 4. Modos de Ejecucion

### Opcion A: Todo con Docker Compose (recomendado para produccion)

Un solo comando levanta todo:

```bash
docker compose up --build -d
```

Esto inicia 4 servicios **en orden de dependencia**:

```
1. postgres       (primero, el backend lo necesita)
2. openvpn        (segundo, se construye y auto-inicializa)
3. backend        (tercero, espera a que postgres y openvpn esten sanos)
4. frontend       (ultimo, espera al backend)
```

| Servicio   | Puerto      | Imagen base              | Descripcion                              |
|------------|-------------|--------------------------|------------------------------------------|
| postgres   | 5432        | `postgres:16-alpine`     | Base de datos PostgreSQL 16              |
| openvpn    | 1194/udp    | `kylemanna/openvpn`      | Servidor VPN (auto-init PKI en primer arranque) |
| backend    | 4000        | `node:20-alpine`         | API REST NestJS                          |
| frontend   | 3000        | `node:20-alpine`         | Aplicacion web Next.js                   |

**Que pasa con OpenVPN durante `docker compose up --build`:**

1. Docker lee `openvpn/Dockerfile`
2. Descarga automaticamente `kylemanna/openvpn` desde Docker Hub (solo la primera vez, despues usa cache)
3. Copia nuestro `scripts/entrypoint.sh` dentro de la imagen
4. Al arrancar el contenedor por primera vez:
   - Ejecuta `ovpn_genconfig` (configura el servidor con NAT + rutas a las redes de labs)
   - Ejecuta `ovpn_initpki nopass` (genera la CA y certificado del servidor, sin contraseña)
   - Los certificados se guardan en el volumen `openvpn_data` (persisten entre reinicios)
5. Inicia el servidor OpenVPN con `ovpn_run`
6. El healthcheck (`pgrep openvpn`) confirma que esta listo
7. Solo entonces arranca el backend

Verificar que todo esta corriendo:

```bash
docker compose ps
docker compose logs -f          # ver todos los logs
docker compose logs -f openvpn  # ver solo logs de OpenVPN
```

### Opcion B: Desarrollo local (backend + frontend fuera de Docker)

Ideal para desarrollo con hot-reload:

**Paso 1 - Levantar solo PostgreSQL y OpenVPN:**

```bash
docker compose up postgres openvpn -d
```

**Paso 2 - Asegurar que .env tiene `DATABASE_HOST=localhost`:**

```env
DATABASE_HOST=localhost
```

**Paso 3 - Iniciar el backend (terminal 1):**

```bash
cd backend
npm run start:dev
```

El backend arranca en `http://localhost:4000` con hot-reload.
Swagger UI disponible en `http://localhost:4000/api/docs`.

**Paso 4 - Iniciar el frontend (terminal 2):**

```bash
cd frontend
npm run dev
```

El frontend arranca en `http://localhost:3000` con hot-reload.

---

## 5. Primer Uso - Paso a Paso

### 5.1 Crear la imagen del laboratorio de ejemplo

```bash
cd labs/basic-web
docker build -t ctf/basic-web:latest .
cd ../..
```

### 5.2 Registrar un usuario

Abre `http://localhost:3000/register` y crea una cuenta.

O via API:

```bash
curl -X POST http://localhost:4000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@ctf.local", "password": "Admin1234!"}'
```

### 5.3 Promover el usuario a administrador

Conectate a PostgreSQL y ejecuta:

```bash
# Si usas Docker Compose:
docker compose exec postgres psql -U ctf_user -d ctf_platform

# Dentro de psql:
UPDATE users SET role = 'admin' WHERE email = 'admin@ctf.local';
\q
```

### 5.4 Iniciar sesion

Abre `http://localhost:3000/login` con las credenciales del admin.

### 5.5 Crear un template de laboratorio (panel admin)

1. Ve a la seccion **Admin > Templates** en el sidebar
2. Click en **New Template**
3. Llena el formulario:
   - Name: `Basic Web Challenge`
   - Docker Image: `ctf/basic-web:latest`
   - Difficulty: `easy`
   - Max Time: `60` (minutos)
   - CPU Limit: `0.5`
   - Memory Limit: `256m`
4. Click en **Create Template**

### 5.6 Agregar una flag al template

1. En la tabla de templates, click en **Add Flag** junto al template creado
2. Llena:
   - Flag Value: `CTF{w3lcome_to_cibersistema}`
   - Points: `100`
3. Click en **Add Flag**

### 5.7 Iniciar un laboratorio (como usuario)

1. Ve a **Dashboard > Labs**
2. Click en el card del laboratorio
3. Click en **Start Lab**
4. Espera a que aparezca la IP del contenedor y el timer de cuenta regresiva
5. Conectate via VPN (ver seccion 6) y accede a la IP del lab
6. Encuentra la flag y envialas en el formulario de la pagina del lab

### 5.8 Enviar la flag

En la pagina del lab activo, escribe `CTF{w3lcome_to_cibersistema}` en el campo de flag y haz click en **Submit Flag**.

---

## 6. OpenVPN - Como Funciona

### 6.1 Arquitectura del contenedor VPN

```
openvpn/
├── Dockerfile              Imagen basada en kylemanna/openvpn
└── scripts/
    └── entrypoint.sh       Auto-init de PKI en primer arranque
```

El Dockerfile:

```dockerfile
FROM kylemanna/openvpn              <-- descarga la imagen base desde Docker Hub
COPY scripts/entrypoint.sh ...      <-- agrega nuestro script de auto-init
ENTRYPOINT ["ctf-entrypoint.sh"]    <-- reemplaza el entrypoint original
CMD ["ovpn_run"]                    <-- comando para iniciar OpenVPN
```

### 6.2 Que pasa en el primer arranque

```
Contenedor openvpn inicia
    |
    v
entrypoint.sh detecta que /etc/openvpn/pki/ca.crt NO existe
    |
    v
Ejecuta ovpn_genconfig:
  - URL del servidor: VPN_SERVER_URL (ej: udp://tu-ip)
  - Habilita NAT (-N) para que el trafico VPN salga a las redes Docker
  - Push route 172.20.0.0/16 para que los clientes alcancen las redes de labs
    |
    v
Ejecuta ovpn_initpki nopass (modo batch, sin preguntas interactivas):
  - Genera Certificate Authority (CA)
  - Genera certificado del servidor
  - Genera parametros Diffie-Hellman
    |
    v
Todo se guarda en el volumen openvpn_data (/etc/openvpn/)
    |
    v
Habilita IP forwarding (net.ipv4.ip_forward = 1)
    |
    v
Ejecuta ovpn_run -> OpenVPN escucha en puerto 1194/udp
```

En arranques siguientes, detecta que `ca.crt` ya existe y salta directamente a `ovpn_run`.

### 6.3 Ciclo de vida de los certificados VPN

```
Usuario se registra
    |
    v
Backend llama vpnService.generateClientCert(userId)
    |
    v
Ejecuta dentro del contenedor ctf-openvpn:
  easyrsa build-client-full <userId> nopass
    |
    v
Se genera el certificado del cliente en /etc/openvpn/pki/
    |
    v
Usuario va a Profile > "Download .ovpn"
    |
    v
Backend llama vpnService.getOvpnConfig(userId)
    |
    v
Ejecuta dentro del contenedor:
  ovpn_getclient <userId>
    |
    v
Devuelve el archivo .ovpn con CA + cert + key incluidos
```

Si un admin desactiva al usuario:

```
Admin -> toggle user inactive
    |
    v
Backend llama vpnService.revokeCert(userId)
    |
    v
Ejecuta dentro del contenedor:
  ovpn_revokeclient <userId> remove
    |
    v
Certificado revocado, usuario ya no puede conectarse
```

### 6.4 Descargar archivo .ovpn

1. Ve a **Dashboard > Profile**
2. Click en **Download .ovpn**
3. Si falla, click primero en **Regenerate Certificate** y luego descarga

### 6.5 Conectarse con OpenVPN

```bash
# Linux/Mac:
sudo openvpn --config ctf-vpn.ovpn

# Windows:
# Importar el archivo .ovpn en OpenVPN Connect o OpenVPN GUI
```

### 6.6 Acceder al laboratorio

Una vez conectado a la VPN, accede a la IP que muestra la pagina del lab:

```bash
curl http://172.20.0.2
```

### 6.7 Como se conecta la VPN con cada laboratorio

Cuando un usuario inicia un lab, el backend hace esto:

```
1. Crea red Docker aislada:    lab_net_<userId>_<timestamp>
2. Crea contenedor del lab:    conectado a esa red
3. Conecta ctf-openvpn a la red:  network.connect({ Container: "ctf-openvpn" })
4. Ahora el trafico VPN puede llegar al contenedor del lab

Cuando el lab se detiene/expira:
5. Desconecta ctf-openvpn de la red
6. Elimina el contenedor
7. Elimina la red
```

### 6.8 Persistencia

Los certificados se guardan en el volumen Docker `openvpn_data`:

```bash
# Ver el volumen
docker volume inspect cibersistema_openvpn_data

# Si necesitas resetear OpenVPN por completo:
docker compose down
docker volume rm cibersistema_openvpn_data
docker compose up --build -d
# (la PKI se regenera desde cero, todos los certs de usuarios se pierden)
```

---

## 7. Panel de Administracion

Accesible solo para usuarios con rol `admin`. Incluye:

| Seccion              | Ruta                | Que hace                                   |
|----------------------|---------------------|--------------------------------------------|
| Templates            | `/admin/templates`  | Crear/editar plantillas de labs             |
| Active Instances     | `/admin/instances`  | Ver instancias activas, forzar destruccion  |
| Users                | `/admin/users`      | Activar/desactivar usuarios                 |
| Audit Log            | `/admin/audit`      | Ver registro de todas las acciones          |

---

## 8. Comandos Utiles

### Docker Compose

```bash
# Levantar todo
docker compose up --build -d

# Ver logs de un servicio
docker compose logs -f backend
docker compose logs -f openvpn

# Detener todo
docker compose down

# Detener y eliminar volumenes (reset completo)
docker compose down -v

# Reconstruir un servicio
docker compose up --build backend -d
```

### Backend

```bash
cd backend

npm run start:dev     # desarrollo con hot-reload
npm run build         # compilar a produccion
npm run start:prod    # ejecutar build de produccion
```

### Frontend

```bash
cd frontend

npm run dev           # desarrollo con hot-reload
npm run build         # compilar a produccion
npm run start         # servir build de produccion
```

### Base de Datos

```bash
# Conectarse a PostgreSQL
docker compose exec postgres psql -U ctf_user -d ctf_platform

# Consultas utiles:
SELECT id, email, role, is_active FROM users;
SELECT * FROM lab_templates;
SELECT * FROM lab_instances WHERE status = 'running';
SELECT u.email, SUM(f.points) as total FROM user_flags uf JOIN users u ON u.id = uf.user_id JOIN flags f ON f.id = uf.flag_id GROUP BY u.email ORDER BY total DESC;
```

### Laboratorios

```bash
# Construir imagen de lab
cd labs/basic-web
docker build -t ctf/basic-web:latest .

# Ver contenedores de labs activos
docker ps --filter "name=lab_"

# Forzar eliminacion de un lab (emergencia)
docker rm -f <container_id>
```

---

## 9. Puertos y URLs

| Recurso                  | URL                                      |
|--------------------------|------------------------------------------|
| Frontend                 | http://localhost:3000                     |
| Backend API              | http://localhost:4000                     |
| Swagger Docs             | http://localhost:4000/api/docs            |
| PostgreSQL               | localhost:5432                            |
| OpenVPN                  | localhost:1194/udp                        |

---

## 10. Solucion de Problemas

### El backend no conecta a PostgreSQL

- Verifica que PostgreSQL esta corriendo: `docker compose ps postgres`
- Si ejecutas el backend local, asegurate que `DATABASE_HOST=localhost` en `.env`
- Si ejecutas todo en Docker, debe ser `DATABASE_HOST=postgres`

### No se puede iniciar un laboratorio

- Verifica que la imagen Docker del lab existe: `docker images | grep ctf`
- Si no existe, construyela: `docker build -t ctf/basic-web:latest labs/basic-web/`
- Verifica que el backend tiene acceso al Docker socket (solo aplica en Docker Compose)

### La descarga de .ovpn falla

- El servidor OpenVPN debe estar corriendo: `docker compose ps openvpn`
- Genera el certificado manualmente: click en **Regenerate Certificate** en Profile
- Revisa logs: `docker compose logs openvpn`

### El lab expiro antes de tiempo

- El cron del backend revisa instancias expiradas cada 30 segundos
- Verifica el `max_time_minutes` del template
- Puedes aumentarlo editando el template desde el panel admin

### Resetear todo desde cero

```bash
docker compose down -v
rm -rf backend/dist frontend/.next
docker compose up --build -d
```

---

## 11. Flujo Completo (Diagrama)

```
[Usuario] --> [Frontend :3000]
                  |
                  | API calls (JWT)
                  v
            [Backend :4000]
                  |
       +----------+-----------+
       |          |           |
       v          v           v
 [PostgreSQL]  [Docker     [OpenVPN
   :5432]     Engine]     :1194/udp]
                  |           |
                  v           |
            [Lab Container] <--+-- VPN tunnel
            (172.20.x.x)
```

1. El usuario se registra y obtiene un JWT + certificado VPN
2. El admin crea templates de laboratorio con imagenes Docker
3. El usuario inicia un lab -> se crea red aislada + contenedor
4. El contenedor OpenVPN se conecta a la red del lab
5. El usuario se conecta por VPN y accede al lab por su IP
6. El usuario encuentra la flag y la envia por la web
7. Al expirar el tiempo, el contenedor y la red se destruyen automaticamente
