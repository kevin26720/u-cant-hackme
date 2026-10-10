# Evaluación de Criterios de Aceptación — CiberSistema CTF Platform

> **Fecha de evaluación:** 5 de marzo de 2026  
> **Método:** Auditoría directa del código fuente en el repositorio `d:\cibersistema`  
> **Leyenda:** ✅ Cumple · ⚠️ Cumple parcialmente · ❌ No implementado

---

## Resumen Ejecutivo

| Estudiante | Componente | Actividades cumplidas | Parciales | No implementadas | % Estimado |
|---|---|---|---|---|---|
| **Estudiante A** — Kevin Villacís | OpenVPN Infrastructure | 7 / 18 | 4 / 18 | 7 / 18 | ~50 % |
| **Estudiante B** — Martín Posso | Docker Infrastructure | 9 / 19 | 1 / 19 | 9 / 19 | ~52 % |
| **Estudiante C** — Erick Midereos | Frontend | 8 / 13 | 3 / 13 | 2 / 13 | ~73 % |

---

## Estudiante A — Kevin Joel Villacís Mafla · Infraestructura OpenVPN

### Archivos relevantes auditados
| Archivo | Descripción |
|---|---|
| `openvpn/Dockerfile` | Imagen del servidor VPN |
| `openvpn/scripts/entrypoint.sh` | Inicialización de PKI y configuración |
| `backend/src/infrastructure/vpn/vpn.service.ts` | Lógica de generación, revocación y descarga de certificados |
| `backend/src/infrastructure/vpn/vpn.controller.ts` | Endpoints REST para el cliente VPN |
| `backend/src/modules/auth/auth.service.ts` | Generación automática de cert en registro |
| `backend/src/modules/admin/admin.service.ts` | Revocación de cert al desactivar usuario |
| `docker-compose.yml` | Servicio `openvpn`, puerto 1194/UDP, volúmenes PKI |

---

### Evaluación por actividad

| N° | Actividad | Estado | Evidencia en código |
|---|---|---|---|
| 1 | Investigación técnica de protocolos y selección del estándar | ✅ | Puerto 1194 UDP en `docker-compose.yml`; protocolo OpenVPN (UDP) seleccionado en `ovpn_genconfig -u udp://...` |
| 2 | Selección y especificación técnica de algoritmos de cifrado | ⚠️ | Se delega a los defaults de `kylemanna/openvpn` (AES-256-CBC, TLS 1.2+). No hay configuración explícita de cipher ni TLS-auth en `entrypoint.sh` |
| 3 | Definición de requerimientos de seguridad y parámetros de endurecimiento | ⚠️ | Se habilita IP forwarding y NAT (`-N`). No se configura `tls-auth`, `cipher` forzado, ni límite de clientes concurrentes explícito |
| 4 | Diseño del esquema de direccionamiento IP y segmentación de red | ✅ | `ovpn_genconfig` con `-p "route 172.20.0.0 255.255.0.0"` empuja ruta al cliente; redes Docker Bridge aisladas por usuario en `docker.service.ts` |
| 5 | Diseño de reglas de control de acceso y políticas de firewall | ⚠️ | NAT/MASQUERADE habilitado con flag `-N`. No hay reglas `iptables` explícitas más allá de lo automático de la imagen base |
| 6 | Diseño de topología de ruteo lógico entre subred VPN y redes Docker | ✅ | `vpn.service.ts` → `connectNetworkToVpn(networkId)` / `disconnectNetworkFromVpn(networkId)` conectan/desconectan dinámicamente las redes de laboratorio al contenedor VPN |
| 7 | Implantar una autoridad de certificación (CA/PKI) | ✅ | `entrypoint.sh` llama `ovpn_initpki nopass` con `EASYRSA_BATCH=1`. La CA se persiste en volumen `openvpn_data` |
| 8 | Generación de llaves maestras para intercambio seguro servidor–cliente | ✅ | `vpn.service.ts::generateClientCert()` ejecuta `easyrsa build-client-full <userId> nopass` vía `docker exec` en el contenedor VPN |
| 9 | Renovación/revocación de certificados sin reiniciar el servidor | ✅ | `vpn.service.ts::revokeCert()` ejecuta `ovpn_revokeclient <userId> remove`. Se llama automáticamente desde `admin.service.ts::toggleUserActive()` al desactivar un usuario |
| 10 | Scripts para generación automatizada de archivos `.ovpn` todo-en-uno | ✅ | `vpn.service.ts::getOvpnConfig()` ejecuta `ovpn_getclient <userId>` que retorna el archivo `.ovpn` con certificado, clave y CA embebidos en un solo blob |
| 11 | Scripts para distribución segura de certificados | ✅ | `vpn.controller.ts` expone `GET /vpn/config` (descarga como attachment `ctf-<userId>.ovpn`) y `POST /vpn/generate`. Autenticado con `JwtAuthGuard` |
| 12 | Interfaz de línea de comandos para administradores | ⚠️ | No hay CLI standalone. La gestión se realiza vía API REST (`/admin/users/:id/toggle-active`) y el panel web de administración |
| 13 | Configurar servicio DNS interno para resolución de nombres de contenedores | ❌ | No encontrado. No hay configuración de DNS interno en `entrypoint.sh`, `docker-compose.yml`, ni en el servicio VPN |
| 14 | Integración técnica y configuración de interfaces de red entre VPN y Docker | ✅ | `labs.service.ts::startLab()` llama `vpnService.connectNetworkToVpn(networkId)` al crear el laboratorio y `vpnService.disconnectNetworkFromVpn(networkId)` al destruirlo |
| 15 | Pruebas para medir latencia y consumo de recursos bajo conexiones concurrentes | ❌ | No encontrado. No hay scripts de prueba de rendimiento ni resultados de benchmarks en el repositorio |
| 16 | Validación de seguridad: cifrado de extremo a extremo y prevención de fugas | ❌ | No encontrado. No hay scripts de validación de cifrado ni pruebas de penetración documentadas |
| 17 | Validación de protocolos de persistencia y reconexión automática | ❌ | No encontrado. No hay configuración de `persist-key`, `persist-tun` ni pruebas de reconexión en el repositorio |
| 18 | Guía de usuario para instalación de clientes y conexión | ⚠️ | La página de perfil del frontend (`profile/page.tsx`) incluye botones de descarga `.ovpn` y generación de cert con mensajes de toast. No hay documento guía independiente |

### Producto esperado
- ✅ **Prototipo funcional de infraestructura VPN** — El servidor OpenVPN arranca, genera PKI, emite certificados por usuario, conecta redes de laboratorio al túnel y permite revocación.
- ❌ **Documentación técnica formal** — No se encontró memoria técnica, manual de instalación ni guía de usuario como documentos independientes en el repositorio.

---

## Estudiante B — Martín Alejandro Posso Carrasquilla · Infraestructura Docker

### Archivos relevantes auditados
| Archivo | Descripción |
|---|---|
| `backend/src/infrastructure/docker/docker.service.ts` | Orquestador Docker: redes, contenedores, imágenes |
| `backend/src/modules/labs/labs.service.ts` | Lógica de negocio: start/stop, cron de expiración |
| `backend/src/infrastructure/lab-scanner/lab-scanner.service.ts` | Parser de Dockerfiles con metadatos `ctf.*` |
| `backend/src/modules/flags/flags.service.ts` | Validación de flags con SHA-256 |
| `labs/*/Dockerfile` | Imágenes de retos individuales |
| `docker-compose.yml` | Orquestación completa de servicios |
| `backend/src/modules/admin/admin.service.ts` | Panel de administración con gestión de instancias |

---

### Evaluación por actividad

| N° | Actividad | Estado | Evidencia en código |
|---|---|---|---|
| 1 | Diseñar diagramas de despliegue y componentes | ❌ | No encontrado. No hay archivos de diseño (.drawio, .puml, diagramas Mermaid) para la arquitectura Docker en el repositorio |
| 2 | Analizar riesgos y definir políticas de aislamiento | ✅ | `docker.service.ts::createContainer()`: `Privileged: false`, `ReadonlyRootfs: false`, red Bridge aislada por usuario (`lab_net_<userId>_<ts>`), sin `NetworkMode: host` |
| 3 | Diseñar la API RESTful para el orquestador | ✅ | Endpoints implementados: `POST /labs/start`, `POST /labs/stop/:id`, `GET /labs/templates`, `GET /labs/active`, `GET /labs/templates/:id`, `DELETE /admin/instances/:id` |
| 4 | Configurar `daemon.json` para remapeo de usuarios y restricciones | ❌ | No encontrado. No hay `daemon.json` ni configuración de `userns-remap` en el repositorio |
| 5 | Scripts para creación automática de redes Bridge e IPs dinámicas | ✅ | `docker.service.ts::createNetwork()` crea redes bridge aisladas. IP asignada por DHCP del daemon Docker; `HostPort: '0'` auto-asigna puertos del host |
| 6 | Codificar Dockerfile base para imagen "Víctima" | ✅ | 7 Dockerfiles de retos víctima implementados: `sql-injection`, `xss-attack`, `jwt-bypass`, `command-injection`, `file-upload`, `basic-web`, `priv-escalation` |
| 7 | Codificar Dockerfile base para imagen "Atacante" | ❌ | No encontrado. No hay imagen de atacante (Kali, ParrotOS o similar) en el repositorio |
| 8 | Refactorizar Dockerfiles con Multi-stage builds | ❌ | No implementado. Todos los Dockerfiles son single-stage |
| 9 | Función lógica de inicio con gestión de concurrencia y puertos dinámicos | ✅ | `labs.service.ts::startLab()`: verifica que el usuario no tenga lab activo, asigna `HostPort: '0'` para auto-puerto, construye o descarga imagen, crea red y contenedor |
| 10 | Función de detención con eliminación forzada y manejo de errores | ✅ | `labs.service.ts::destroyInstance()`: `container.stop({ t: 5 })` + `container.remove({ force: true })`, desconecta red VPN, elimina red Docker |
| 11 | Servicio en segundo plano para monitorear y eliminar contenedores expirados | ✅ | `labs.service.ts::handleExpiredInstances()` con decorador `@Cron(CronExpression.EVERY_30_SECONDS)` — detecta instancias con `expires_at < now()` y las destruye |
| 12 | Endpoint para capturar y exponer logs del contenedor | ❌ | No encontrado. No hay endpoint `GET /labs/:id/logs` ni llamada a `container.logs()` en el codebase |
| 13 | Script de Entrypoint que recibe flag como variable de entorno | ✅ | Cada Dockerfile tiene su propio entrypoint con la flag embebida o inyectada: `/root/flag.txt` en `priv-escalation`, BD SQLite en `sql-injection`, código Python en otros |
| 14 | Lógica para inyectar flag en sistema de archivos y retornar hash para validación | ✅ | `flags.service.ts::submitFlag()` calcula SHA-256 del flag enviado y lo compara con `flag_hash` almacenado. `lab-scanner.service.ts` lee `ctf.flag_hash` del `LABEL` del Dockerfile |
| 15 | Lógica de montaje de volúmenes efímeros para persistencia temporal | ❌ | No implementado. No hay `Binds` ni `Volumes` en `createContainer()` |
| 16 | Parser que valide archivos de configuración de escenarios | ✅ | `lab-scanner.service.ts::parseDockerfile()` valida y extrae labels `ctf.*` (nombre, dificultad, puntos, hash, puertos, límites de recursos). Ignora Dockerfiles sin labels obligatorias |
| 17 | Script constructor que ensamble contenedores con configuración personalizada | ✅ | `labs.service.ts::startLab()` selecciona entre `buildImage()` (desde contexto local `/labs/<slug>`) o `pullImage()` según `template.docker_context`. `createContainer()` aplica CPU/memoria/puertos del template |
| 18 | Pruebas unitarias para las funciones críticas del controlador | ❌ | No encontrado. No hay archivos de test en el directorio `backend/`. El único conjunto de tests es para el frontend |
| 19 | Scripts de pruebas de carga con múltiples contenedores simultáneos | ❌ | No encontrado. No hay scripts de stress testing o benchmarks de Docker en el repositorio |

### Producto esperado
- ✅ **Prototipo funcional de infraestructura Docker** — El sistema puede iniciar/detener contenedores de retos, asignar redes aisladas, escanear imágenes y gestionar el ciclo de vida de los laboratorios.
- ❌ **Memoria técnica** — No se encontró documento de memoria técnica, diagramas de arquitectura ni análisis de riesgos como archivos independientes.

---

## Estudiante C — Erick Nicolas Midereos Olovacha · Frontend

### Archivos relevantes auditados
| Archivo | Descripción |
|---|---|
| `frontend/src/middleware.ts` | Protección de rutas (redirect no autenticado) |
| `frontend/src/lib/auth.ts` | Store Zustand: setAuth, clearAuth, loadUser |
| `frontend/src/lib/api.ts` | Cliente HTTP con JWT en cookie |
| `frontend/src/lib/utils.ts` | cn(), formatTimeRemaining(), sanitizeRedirect() |
| `frontend/src/app/(auth)/login/page.tsx` | Formulario de login |
| `frontend/src/app/(auth)/register/page.tsx` | Formulario de registro |
| `frontend/src/app/(dashboard)/labs/page.tsx` | Catálogo de escenarios (cards + mapa) |
| `frontend/src/app/(dashboard)/labs/[id]/page.tsx` | Detalle de lab: start/stop, flag, VPN, terminal |
| `frontend/src/app/(dashboard)/profile/page.tsx` | Dashboard de progreso y configuración VPN |
| `frontend/src/app/(dashboard)/ranking/page.tsx` | Tabla de clasificación |
| `frontend/src/app/(admin)/templates/page.tsx` | Admin: gestión de plantillas y flags |
| `frontend/src/app/(admin)/instances/page.tsx` | Admin: instancias activas |
| `frontend/src/app/(admin)/users/page.tsx` | Admin: usuarios y toggle activo |
| `frontend/src/app/(admin)/audit/page.tsx` | Admin: registro de auditoría |
| `frontend/src/components/layout/sidebar.tsx` | Navegación con diferenciación de rol |
| `frontend/__tests__/**` | 151 pruebas Jest TDD + seguridad |
| `frontend/TESTS_DOCUMENTATION.md` | Documentación completa de pruebas |

---

### Evaluación por actividad

| N° | Actividad | Estado | Evidencia en código |
|---|---|---|---|
| 1 | Diseño de arquitectura frontend y sistema de diseño (UI kit) | ✅ | Next.js 14 App Router con grupos de rutas `(auth)`, `(dashboard)`, `(admin)`. UI kit completo en `src/components/ui/` (button, card, badge, dialog, table, input, label, skeleton, separator). Layout base en `components/layout/` |
| 2 | Implementación de interfaces de autenticación y gestión de usuarios | ✅ | `login/page.tsx` y `register/page.tsx` con validación de formularios, feedback de errores, redirección post-login. `admin/users/page.tsx` con listado y toggle de estado |
| 3 | Lógica de diferenciación de perfiles y roles (guards, permisos por vista) | ✅ | `middleware.ts` redirige rutas protegidas sin token. `sidebar.tsx` muestra sección Admin solo si `user.role === 'admin'`. Cada API call incluye `Authorization: Bearer <token>` |
| 4 | Dashboard con progreso del usuario (completados, puntuación, nivel, recomendaciones) | ✅ | `profile/page.tsx`: puntos totales, retos resueltos, rango (PRIVATE→MASTER SERGEANT), barra de XP progresiva, lista de flags capturados. Descarga de config VPN integrada |
| 5 | Visualización y exploración de catálogo de escenarios con filtros y búsqueda | ⚠️ | `labs/page.tsx` muestra todos los escenarios con indicador visual de dificultad, dos vistas (tarjetas / mapa de red). **No hay barra de búsqueda, filtros por categoría ni por etiquetas** |
| 6 | Lógica para iniciar/detener laboratorios con info guía (IP, pasos, errores) | ✅ | `labs/[id]/page.tsx`: botones Start/Stop con estados de carga, panel de conexión con IP, puerto, comando de acceso, countdown de tiempo restante, integración terminal WebSocket y descarga `.ovpn` |
| 7 | Módulo de walkthroughs interactivos | ❌ | No implementado. No hay componente de walkthrough paso a paso en el repositorio |
| 8 | Gamificación: puntos, niveles, logros y ranking | ✅ | `profile/page.tsx`: sistema de 5 niveles con nombres militares y umbrales de puntos. `ranking/page.tsx`: tabla top-50 con medallas para top-3 y posiciones relativas |
| 9 | Módulo para creación/configuración/publicación de escenarios por usuarios | ❌ | No implementado. La creación de templates solo está disponible para administradores (`admin/templates/page.tsx`). No hay wizard de creación para usuarios regulares |
| 10 | Panel de administración para supervisión global | ✅ | 4 páginas admin completas: **Templates** (CRUD + creación de flags), **Instances** (monitoreo + destroy forzado), **Users** (toggle activo/inactivo), **Audit Log** (historial de acciones) |
| 11 | Principios de usabilidad y accesibilidad | ⚠️ | Diseño responsivo con Tailwind CSS, estados de carga (Skeleton), feedback visual (toast notifications con `sonner`). **No hay atributos ARIA explícitos, no hay pruebas de accesibilidad (a11y) ni soporte de modo alto contraste** |
| 12 | Mecanismos básicos de seguridad a nivel de interfaz | ✅ | `sanitizeRedirect()` en `utils.ts` protege contra Open Redirect (CWE-601). Token JWT en cookie `sameSite: lax` (no localStorage). Middleware de protección de rutas. Corrección verificada en `open-redirect.security.test.ts` |
| 13 | Pruebas y validación del frontend: flujos críticos, regresión, UX | ✅ | **151 tests en 10 suites** — todos pasando. TDD: utils, api, auth store, middleware, login, registro. Seguridad: XSS, Open Redirect, auth tokens, validación de inputs. Documentado en `TESTS_DOCUMENTATION.md` |

### Producto esperado
- ✅ **Prototipo funcional de interfaz gráfica** — El frontend cubre autenticación, exploración de retos, gestión de laboratorios activos, gamificación, ranking y panel de administración completo.
- ✅ **Memoria técnica parcial** — `TESTS_DOCUMENTATION.md` documenta la suite de pruebas con diagramas Mermaid, stack tecnológico, cobertura y vulnerabilidades corregidas. **Falta memoria técnica global del módulo frontend** (decisiones de diseño, arquitectura de componentes, flujos de navegación).

---

## Análisis Transversal de Brechas

### Funcionalidades críticas no implementadas en ningún componente

| Brecha | Componente responsable | Impacto |
|---|---|---|
| DNS interno para resolución de contenedores por nombre | Estudiante A | Los usuarios deben conectarse por IP, no por hostname |
| Imagen Docker de atacante (Kali/ParrotOS) | Estudiante B | Impide escenarios donde el estudiante usa herramientas de ataque preinstaladas |
| Logs de contenedor expuestos vía API | Estudiante B | Sin debug el estudiante no puede diagnosticar errores en el reto |
| Walkthroughs interactivos | Estudiante C | Funcionalidad de alto valor pedagógico ausente |
| Creación de escenarios por usuarios regulares | Estudiante C | El wizard de usuario es un entregable clave del componente C |
| Filtros y búsqueda en el catálogo de labs | Estudiante C | Escalabilidad limitada al crecer el número de retos |

### Funcionalidades bien integradas entre componentes

```
Registro de usuario
  → auth.service.ts genera cert VPN (Estudiante A)
  → Frontend muestra descarga en profile (Estudiante C)

Inicio de laboratorio
  → labs.service.ts crea red Bridge (Estudiante B)
  → vpnService.connectNetworkToVpn() conecta al túnel (Estudiante A)
  → Frontend muestra IP/puerto/terminal (Estudiante C)

Desactivación de usuario (admin)
  → adminService.toggleUserActive() revoca cert VPN (Estudiante A)
  → Instancias activas destruidas (Estudiante B)
  → Panel admin Frontend ejecuta la acción (Estudiante C)
```

---

## Conclusiones por Estudiante

### Estudiante A — Kevin Villacís · OpenVPN ⚠️ Cumple parcialmente

**Fortalezas:** La infraestructura VPN funciona como un sistema integrado: PKI automatizada, generación y revocación de certificados por usuario, integración dinámica con redes Docker, distribución segura de `.ovpn`.

**Brechas principales:**
- Falta DNS interno (actividad 13) — impacto directo en la experiencia del usuario
- No hay validación de seguridad del cifrado (actividades 15, 16, 17)
- Parámetros de endurecimiento no explícitos (actividades 2, 3, 5)
- Sin documentación técnica ni guía de usuario como documentos formales

---

### Estudiante B — Martín Posso · Docker ⚠️ Cumple parcialmente

**Fortalezas:** El orquestador Docker implementa correctamente el ciclo de vida completo de los contenedores (inicio, expiración automática, detención forzada). El parser de Dockerfiles y el sistema de validación de flags con hash SHA-256 son sólidos.

**Brechas principales:**
- Ausencia total de pruebas unitarias en el backend (actividad 18) — considerada crítica
- Sin imagen de atacante (actividad 7) — limita los escenarios posibles
- Sin logs de contenedor expuestos (actividad 12) — dificulta el debugging del estudiante
- Sin Multi-stage builds (actividad 8) ni diagramas de diseño (actividad 1)
- Sin memoria técnica como documento independiente

---

### Estudiante C — Erick Midereos · Frontend ✅ Cumple en mayor medida

**Fortalezas:** El frontend cubre la mayoría de los flujos críticos: autenticación completa, diferenciación de roles, dashboard de gamificación, gestión de laboratorios con terminal embebida, panel de administración de 4 módulos, y una suite de pruebas robusta de 151 tests completamente verde.

**Brechas principales:**
- Módulo de walkthroughs interactivos (actividad 7) — no implementado
- Wizard de creación de escenarios por usuarios regulares (actividad 9) — no implementado
- Filtros y búsqueda en el catálogo (actividad 5) — parcial
- Atributos de accesibilidad ARIA (actividad 11) — no implementados
- Memoria técnica del módulo como documento formal — pendiente

---

*Evaluación generada por auditoría automatizada de código fuente — CiberSistema CTF Platform*
