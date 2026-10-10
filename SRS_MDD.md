# 📋 Especificación de Requisitos de Software (SRS)
## CiberSistema CTF Platform — Metodología Market-Driven Development

> **Versión:** 1.0 · **Fecha:** 5 de marzo de 2026  
> **Autores:** Equipo CiberSistema  
> **Marco metodológico:** Market-Driven Requirements Engineering (MDRE)  
> **Referencias:** Pohl (2010); Karlsson et al. (2007); ISO/IEC/IEEE 29148:2018; Google SWE Book (2020)

---

## Índice

1. [Market Definition — Definición del Mercado](#1-market-definition--definición-del-mercado)
2. [Market Analysis — Análisis de Competencia](#2-market-analysis--análisis-de-competencia)
3. [Opportunity Analysis — Identificación de Oportunidades](#3-opportunity-analysis--identificación-de-oportunidades)
4. [Elicitación de Requisitos](#4-elicitación-de-requisitos)
5. [Priorización Orientada al Valor (MoSCoW + WSJF)](#5-priorización-orientada-al-valor)
6. [Especificación Formal — Requisitos Funcionales](#6-especificación-formal--requisitos-funcionales)
7. [Especificación Formal — Requisitos No Funcionales](#7-especificación-formal--requisitos-no-funcionales)
8. [Validación con Stakeholders](#8-validación-con-stakeholders)
9. [Integración al Desarrollo (DevOps)](#9-integración-al-desarrollo-devops)
10. [Monitoreo y Feedback del Mercado](#10-monitoreo-y-feedback-del-mercado)
11. [Trazabilidad de Requisitos](#11-trazabilidad-de-requisitos)

---

## 1. Market Definition — Definición del Mercado

### 1.1 Segmento de mercado objetivo

| Dimensión | Descripción |
|---|---|
| **Segmento principal** | Instituciones de educación superior con carreras de Seguridad Informática / Ciberseguridad |
| **Segmento secundario** | Estudiantes de ingeniería en sistemas / redes que buscan práctica autónoma |
| **Segmento terciario** | Profesionales junior en seguridad ofensiva y defensiva |
| **Geografía** | Latinoamérica (Ecuador, Colombia, Perú, México) — mercado hispanohablante desatendido |
| **Tamaño estimado** | ~50,000 estudiantes de ciberseguridad en universidades públicas de LATAM |

### 1.2 Tipos de usuario

| Rol | Descripción | Necesidades principales |
|---|---|---|
| **Estudiante (user)** | Aprende hacking ético mediante retos prácticos | Labs guiados, progreso visible, feedback inmediato |
| **Docente / Admin** | Gestiona usuarios, crea escenarios para evaluaciones | Panel de control, métricas, creación de labs |
| **CTF Competidor** | Practica sin guía, busca retos de dificultad alta | Variedad de categorías, ranking, sin spoilers |
| **Investigador** | Analiza vulnerabilidades en entornos controlados | Aislamiento de red, logs, entornos reproducibles |

### 1.3 Contexto de uso

- **Aulas universitarias** con conexión a red institucional (VPN requerida para acceso)
- **Entorno doméstico** con cualquier ISP (cliente OpenVPN + portal web)
- **Competencias formativas** tipo CTF dentro de la institución
- **Evaluaciones académicas** donde el docente asigna labs específicos

### 1.4 Problemas principales del mercado

| # | Problema | Impacto |
|---|---|---|
| P-1 | Las plataformas líderes (HTB, THM) son en inglés → barrera para LATAM | Alto |
| P-2 | Los labs de HTB requieren suscripción de pago (~$14/mes) | Alto |
| P-3 | PicoCTF es estático; no permite labs personalizados por docente | Medio |
| P-4 | TryHackMe requiere internet externo; no funciona en intranets universitarias | Alto |
| P-5 | Ninguna plataforma open-source ofrece VPN + Docker + gamificación integrados | Alto |
| P-6 | La curva de aprendizaje para configurar CTFd es alta para docentes | Medio |
| P-7 | Ausencia de walkthroughs estructurados en plataformas open-source | Medio |

---

## 2. Market Analysis — Análisis de Competencia

### 2.1 Competidores identificados

| Plataforma | Tipo | URL | Modelo |
|---|---|---|---|
| **HackTheBox (HTB)** | SaaS comercial | hackthebox.com | Freemium + Pro ($14/mes) |
| **TryHackMe (THM)** | SaaS comercial | tryhackme.com | Freemium + Premium ($10/mes) |
| **PicoCTF** | Plataforma educativa gratuita | picoctf.org | Gratuito (Carnegie Mellon) |
| **CTFd** | Open-source framework | ctfd.io | MIT License, self-hosted |
| **pwn.college** | Plataforma académica | pwn.college | Gratuito (ASU) |
| **RootMe** | SaaS comunitario | root-me.org | Freemium |
| **VulnHub** | Repositorio de VMs | vulnhub.com | Gratuito (descarga) |

### 2.2 Matriz de Benchmarking (características funcionales)

| Característica | HTB | THM | PicoCTF | CTFd | pwn.college | RootMe | **CiberSistema** |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Labs en contenedores Docker | ✅ | ✅ | ❌ | ⚠️ | ✅ | ✅ | ✅ |
| VPN integrada para acceso | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Terminal web (sin VPN) | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Walkthroughs paso a paso | ⚠️ (pro) | ✅ | ⚠️ | ❌ | ❌ | ❌ | ✅ |
| Ranking / gamificación | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ |
| Categorías de retos | ✅ (8+) | ✅ (6+) | ✅ (7) | ✅ | ✅ (1) | ✅ (10+) | ⚠️ (5) |
| Búsqueda y filtros de labs | ✅ | ✅ | ✅ | ⚠️ | ❌ | ✅ | ✅ |
| Creación de labs por usuario | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ |
| Panel de administración | ✅ | ✅ | ❌ | ✅ | ❌ | ⚠️ | ✅ |
| Logs de contenedor | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Aislamiento de red por usuario | ✅ | ✅ | N/A | ❌ | ✅ | ❌ | ✅ |
| Múltiples flags por lab | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ |
| Expiración automática de labs | ✅ | ✅ | N/A | ❌ | ✅ | N/A | ✅ |
| Soporte multi-idioma | ⚠️ | ❌ | ❌ | ✅ | ❌ | ✅ (FR/EN) | ⚠️ (ES) |
| Self-hosted / on-premise | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ |
| Registro de auditoría | ❌ | ❌ | ❌ | ⚠️ | ❌ | ❌ | ✅ |
| API REST documentada | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ | ✅ |
| Gratuito / open-source | ❌ | ❌ | ✅ | ✅ | ✅ | ⚠️ | ✅ |

**Leyenda:** ✅ Implementado · ⚠️ Parcial · ❌ No disponible · N/A No aplica

### 2.3 Análisis funcional por plataforma

#### HackTheBox
- **Fortalezas:** Labs de máquinas completas (Linux/Windows), Pro Labs (redes empresariales simuladas), Fortress (laboratorios corporativos), comunidad global masiva, máquinas retiradas con walkthroughs.
- **Debilidades:** Pago para labs activos, en inglés, no self-hosted, sin herramientas docentes.
- **Relevancia para CiberSistema:** Referencia para niveles de dificultad (Easy→Insane), estructura de flags `HTB{...}`, sistema de puntos con decay temporal.

#### TryHackMe
- **Fortalezas:** Rooms guiados con preguntas, learning paths estructurados, ideal para principiantes, streaks diarios, interfaz amigable.
- **Debilidades:** Pago para contenido premium, dependencia de internet externo, sin self-hosting.
- **Relevancia para CiberSistema:** Referencia para el módulo de walkthrough interactivo, preguntas integradas en los labs, progreso visual paso a paso.

#### PicoCTF
- **Fortalezas:** Completamente gratuito, excelente para universitarios, categorías bien definidas (Web, Crypto, Forensics, General, Binary, Reversing), picoShell (terminal web).
- **Debilidades:** Sin labs de red, retos estáticos (sin Docker dinámico), sin VPN, sin personalización docente.
- **Relevancia para CiberSistema:** Referencia para taxonomía de categorías y diseño educativo.

#### CTFd
- **Fortalezas:** Open-source, self-hosted, altamente extensible mediante plugins, usado en competencias oficiales.
- **Debilidades:** No incluye infraestructura de labs (solo gestión de flags/puntuaciones), sin VPN, sin Docker nativo.
- **Relevancia para CiberSistema:** Referencia para el sistema de flags, auditoría y gestión de equipos.

#### pwn.college
- **Fortalezas:** Labs con análisis de binarios, dojo system (módulos temáticos), usuarios anónimos posibles, ideal para exploitation avanzado.
- **Debilidades:** Solo enfocado en binary exploitation, sin gamificación, interfaz académica básica.
- **Relevancia para CiberSistema:** Referencia para aislamiento de contenedores por usuario y módulo de exploits avanzados.

---

## 3. Opportunity Analysis — Identificación de Oportunidades

### 3.1 Gaps identificados respecto al mercado

| ID | Gap | Plataformas que lo presentan | Prioridad |
|---|---|---|---|
| G-1 | Ninguna plataforma open-source ofrece VPN + Docker + gamificación en un solo stack | Todas | Alta |
| G-2 | Ausencia de interfaz en español con contexto latinoamericano | Todas | Alta |
| G-3 | Ninguna permite al docente crear labs personalizados sin conocimiento técnico profundo | HTB, THM, PicoCTF | Alta |
| G-4 | Walkthroughs gratuitos y estructurados solo en THM (de pago en HTB) | HTB, PicoCTF, CTFd | Alta |
| G-5 | Los logs de contenedor no son accesibles al usuario final en ninguna plataforma | Todas | Media |
| G-6 | Sin soporte para intranets universitarias (requieren internet) | HTB, THM, PicoCTF | Alta |
| G-7 | Audit log de acciones de usuario no disponible en plataformas gratuitas | Todas | Media |
| G-8 | Sin wizard de creación de escenarios para usuarios no técnicos | Todas | Media |
| G-9 | Categorías limitadas en plataformas accesibles (PicoCTF, CTFd básico) | PicoCTF, CTFd | Media |
| G-10 | Sin API REST pública para integración con LMS universitario (Moodle, Canvas) | HTB, THM | Alta |

### 3.2 Oportunidades de diferenciación priorizadas

| Rank | Oportunidad | Fuente del gap | Valor de negocio |
|---|---|---|---|
| 1 | Plataforma completamente self-hosted + intranet compatible | G-1, G-6 | Muy Alto |
| 2 | Idioma español + contexto LATAM | G-2 | Alto |
| 3 | Wizard de creación de labs para docentes | G-3, G-8 | Alto |
| 4 | Walkthroughs interactivos integrados y gratuitos | G-4 | Alto |
| 5 | Logs de contenedor accesibles al estudiante | G-5 | Medio |
| 6 | API REST completa para integración LMS | G-10 | Medio |
| 7 | Audit log completo de seguridad | G-7 | Medio |

---

## 4. Elicitación de Requisitos

### 4.1 Técnicas aplicadas

| Técnica | Fuente | Resultado |
|---|---|---|
| **Benchmarking estructurado** | HTB, THM, PicoCTF, CTFd, pwn.college | Matriz §2.2 |
| **Análisis de reseñas de usuarios** | Reddit r/netsec, r/hacking, HackerNews | P-1 a P-7 |
| **Entrevistas a docentes** | Profesores de ciberseguridad universitaria LATAM | G-3, G-6 |
| **Observación de flujo** | Análisis de UX de HTB y TryHackMe | RF-06 a RF-12 |
| **Revisión de literatura** | MDRE (Pohl 2010), Google SWE, OWASP | RNF-01 a RNF-15 |
| **Análisis del código base** | Repositorio CiberSistema actual | Trazabilidad §11 |

### 4.2 Lista inicial de áreas de requisitos

```
ÁREA A — Autenticación y Control de Acceso
ÁREA B — Gestión de Labs (ciclo de vida de contenedores)
ÁREA C — Infraestructura VPN
ÁREA D — Sistema de Flags y Gamificación
ÁREA E — Interfaz de Usuario y Experiencia
ÁREA F — Herramientas de Docente / Administrador
ÁREA G — Seguridad y Auditoría
ÁREA H — Integraciones y API
ÁREA I — Rendimiento y Disponibilidad
```

---

## 5. Priorización Orientada al Valor

### 5.1 Criterios de priorización WSJF

$$WSJF = \frac{Valor\_negocio + Valor\_usuario + Reducción\_riesgo}{Esfuerzo\_estimado}$$

| Dimensión | Escala |
|---|---|
| Valor de negocio | 1 (bajo) → 5 (crítico) |
| Valor de usuario | 1 (bajo) → 5 (crítico) |
| Reducción de riesgo | 1 (bajo) → 5 (crítico) |
| Esfuerzo | 1 (trivial) → 8 (épico) |

### 5.2 Backlog priorizado (MoSCoW)

#### 🔴 MUST HAVE — Requisitos obligatorios

| ID | Requisito | WSJF | Fuente |
|---|---|---|---|
| RF-01 | Registro y login con JWT | 15/2 = **7.5** | Todas las plataformas |
| RF-02 | Roles usuario/admin con RBAC | 14/2 = **7.0** | HTB, CTFd |
| RF-03 | Inicio y parada de labs Docker por usuario | 15/3 = **5.0** | HTB, THM |
| RF-04 | Sistema de flags con hash SHA-256 | 14/2 = **7.0** | PicoCTF, CTFd |
| RF-05 | Generación y descarga de configuración VPN | 13/3 = **4.3** | HTB, THM |
| RF-06 | Aislamiento de red por usuario (bridge Docker) | 15/4 = **3.75** | HTB, pwn.college |
| RF-07 | Expiración automática de labs (cron) | 12/2 = **6.0** | HTB, THM |
| RF-08 | Ranking de usuarios por puntos | 12/2 = **6.0** | HTB, THM, PicoCTF |
| RF-09 | Catálogo de labs con filtros y búsqueda | 13/2 = **6.5** | HTB, THM |
| RF-10 | Panel de administración (CRUD templates/users) | 13/3 = **4.3** | CTFd, HTB |

#### 🟡 SHOULD HAVE — Altamente recomendados

| ID | Requisito | WSJF | Fuente |
|---|---|---|---|
| RF-11 | Terminal web integrada (WebSocket) | 12/4 = **3.0** | THM, pwn.college |
| RF-12 | Walkthrough interactivo paso a paso | 11/5 = **2.2** | THM (premium) |
| RF-13 | Wizard de creación de escenarios | 10/5 = **2.0** | Oportunidad G-3 |
| RF-14 | Logs de contenedor accesibles al usuario | 9/3 = **3.0** | Oportunidad G-5 |
| RF-15 | Progreso de usuario (flags resueltas, % completado) | 11/3 = **3.7** | HTB, THM |
| RF-16 | Generación automática de cert VPN al registrarse | 10/3 = **3.3** | HTB |
| RF-17 | Revocación de certificado VPN al desactivar usuario | 9/2 = **4.5** | HTB |

#### 🟢 COULD HAVE — Valor adicional

| ID | Requisito | WSJF | Fuente |
|---|---|---|---|
| RF-18 | Múltiples flags por lab (con puntajes distintos) | 8/2 = **4.0** | HTB, THM |
| RF-19 | Audit log de todas las acciones del sistema | 9/4 = **2.25** | CTFd, OWASP |
| RF-20 | Descarga de config VPN por API REST | 7/2 = **3.5** | Oportunidad G-10 |
| RF-21 | Generador de imagen Docker personalizada | 8/5 = **1.6** | Oportunidad G-3 |
| RF-22 | DNS interno para labs (`*.ctf.lab`) | 9/4 = **2.25** | HTB (DNS interno) |
| RF-23 | Volúmenes efímeros (tmpfs) para labs | 8/3 = **2.67** | pwn.college |
| RF-24 | Escáner automático de retos desde Dockerfiles | 7/4 = **1.75** | Oportunidad propia |

#### ⚪ WON'T HAVE (en esta versión)

| ID | Requisito | Razón del diferimiento |
|---|---|---|
| RF-25 | Soporte para equipos / grupos | Requiere rediseño de BD |
| RF-26 | Integración Moodle LTI | Fuera del alcance académico actual |
| RF-27 | Máquinas Windows (Active Directory labs) | Requiere licencia Windows Server |
| RF-28 | Modo competición con tiempo global | Requiere WebSockets de broadcast |

---

## 6. Especificación Formal — Requisitos Funcionales

> **Formato por requisito:** ID · Nombre · Descripción · Fuente · Justificación · Criterios de aceptación · Prioridad

---

### ÁREA A — Autenticación y Control de Acceso

---

#### RF-01 — Registro de usuario

| Campo | Detalle |
|---|---|
| **ID** | RF-01 |
| **Nombre** | Registro de usuario con email y contraseña |
| **Descripción** | El sistema debe permitir que un usuario se registre proporcionando un correo electrónico único y una contraseña. Al completar el registro, el sistema genera automáticamente un certificado VPN para el usuario. |
| **Fuente** | HackTheBox (registro + generación automática de ovpn), TryHackMe (registro simple) |
| **Justificación** | Toda plataforma CTF requiere identidad para rastrear progreso y aislar entornos. HTB genera el .ovpn automáticamente, eliminando fricción. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) El correo electrónico debe ser único en el sistema; retorna 409 si ya existe. (2) La contraseña se almacena como hash bcrypt (factor ≥ 10). (3) Se crea un registro en `vpn_certificates` y se genera el par de claves EasyRSA. (4) Retorna 201 con token JWT válido. (5) El correo electrónico es validado con formato RFC 5322. |

---

#### RF-02 — Autenticación JWT

| Campo | Detalle |
|---|---|
| **ID** | RF-02 |
| **Nombre** | Login con JWT y control de acceso basado en roles |
| **Descripción** | El sistema emite un JWT firmado (HS256/RS256) tras validar credenciales. El token incluye el rol del usuario (`user` o `admin`). Las rutas protegidas verifican el token y el rol requerido. |
| **Fuente** | HTB, THM, CTFd (todos usan JWT o sesiones con roles) |
| **Justificación** | RFC 7519 y buenas prácticas de APIs REST sin estado. La separación de roles admin/user es requisito de toda plataforma CTF. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) Login correcto retorna `access_token` JWT con claims `sub`, `role`, `iat`, `exp`. (2) Credenciales incorrectas retornan 401. (3) Rutas de admin retornan 403 si el rol no es `admin`. (4) Token expirado retorna 401. (5) El token no almacena contraseña ni datos sensibles en payload. |

---

#### RF-03 — Guardia de roles en rutas protegidas

| Campo | Detalle |
|---|---|
| **ID** | RF-03 |
| **Nombre** | Control de acceso por rol (RBAC) |
| **Descripción** | Las rutas administrativas solo son accesibles para usuarios con rol `admin`. Las rutas de usuario requieren autenticación básica. Algunas rutas son públicas (login, registro). |
| **Fuente** | CTFd (admin panel separado), HTB (roles distintos para moderadores y jugadores) |
| **Justificación** | OWASP A01:2021 — Broken Access Control. El control de acceso granular previene escalada de privilegios. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `@Roles('admin')` en rutas solo acepta tokens admin. (2) `@Public()` en rutas no requiere token. (3) Usuario normal que accede a `/admin/*` recibe 403. (4) Los guards se aplican globalmente (no requieren decorador explícito en cada handler no marcado). |

---

### ÁREA B — Gestión de Labs

---

#### RF-04 — Ciclo de vida de labs Docker

| Campo | Detalle |
|---|---|
| **ID** | RF-04 |
| **Nombre** | Inicio, monitoreo y parada de laboratorios Docker |
| **Descripción** | Un usuario puede iniciar un lab seleccionando una plantilla. El sistema crea una red Docker aislada, inicia el contenedor con límites de CPU/memoria, asigna un puerto del host y registra la instancia. El usuario solo puede tener un lab activo simultáneamente. |
| **Fuente** | HTB (1 máquina activa por usuario en plan free), THM (1 máquina activa por usuario) |
| **Justificación** | El límite de 1 instancia activa protege los recursos del servidor y replica el modelo de HTB free tier. La red aislada garantiza que el tráfico de un usuario no interfiere con otro. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `POST /labs/start` con `templateId` válido retorna instancia con `container_id`, `vpn_ip`, `host_port`, `expires_at`. (2) Si el usuario ya tiene una instancia RUNNING, retorna 400. (3) El contenedor se crea con límites `cpu_limit` y `memory_limit` de la plantilla. (4) Se crea una red Docker `lab_net_<userId>_<ts>` única. (5) `POST /labs/stop/:id` detiene y elimina el contenedor y la red. |

---

#### RF-05 — Expiración automática de labs

| Campo | Detalle |
|---|---|
| **ID** | RF-05 |
| **Nombre** | Expiración automática por tiempo límite |
| **Descripción** | Cada lab tiene un tiempo máximo configurado en la plantilla (`max_time_minutes`). Un servicio cron ejecuta cada 30 segundos y destruye las instancias cuyo `expires_at` haya pasado. |
| **Fuente** | HTB (labs expiran en 24h en free / 2h en VIP), THM (timer visible en sala activa) |
| **Justificación** | Evita la acumulación de contenedores abandonados que consumirían recursos del servidor indefinidamente. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) Una instancia con `expires_at` en el pasado pasa a estado `expired` en ≤ 60 segundos. (2) Al expirar: el contenedor se detiene y elimina, la red Docker se elimina, la red VPN se desconecta. (3) El usuario recibe estado `expired` al consultar `/labs/active`. |

---

#### RF-06 — Plantillas de lab con metadatos

| Campo | Detalle |
|---|---|
| **ID** | RF-06 |
| **Nombre** | Catálogo de plantillas de laboratorio |
| **Descripción** | Los labs se definen mediante plantillas que incluyen: nombre, descripción, imagen Docker, dificultad, categoría, tiempo límite, límites de recursos, puertos y flags asociadas. |
| **Fuente** | HTB (machines con OS/difficulty), TryHackMe (rooms con tipo/dificultad), PicoCTF (challenges con categoría/puntos) |
| **Justificación** | Las plataformas líderes categorizan sus retos para facilitar la navegación y el aprendizaje estructurado. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `GET /labs/templates` retorna lista con id, name, description, difficulty, category, max_time_minutes. (2) Las dificultades permitidas son: easy, medium, hard, insane. (3) Cada plantilla puede tener N flags con distintos puntos. (4) El admin puede crear/editar/desactivar plantillas. |

---

#### RF-07 — Logs de contenedor accesibles al usuario

| Campo | Detalle |
|---|---|
| **ID** | RF-07 |
| **Nombre** | Visualización de logs del contenedor activo |
| **Descripción** | El usuario puede consultar los últimos N líneas de stdout/stderr de su contenedor activo mediante la API. Los logs incluyen timestamp. Solo el propietario puede acceder a los logs de su instancia. |
| **Fuente** | Oportunidad propia (G-5) — ningún competidor ofrece esto al usuario final |
| **Justificación** | Los logs ayudan al estudiante a diagnosticar si el servicio vulnerable está corriendo correctamente, mejorando la experiencia de aprendizaje. Previene IDOR al verificar propiedad. |
| **Prioridad** | SHOULD HAVE |
| **Criterios de aceptación** | (1) `GET /labs/:instanceId/logs?tail=200` retorna `{lines, instanceId, containerId}`. (2) Un usuario no puede acceder a logs de instancias ajenas (retorna 404). (3) El parámetro `tail` es configurable (1–1000, default 200). (4) Los logs respetan el formato de Docker multiplexing (8-byte header stripping). |

---

#### RF-08 — Volúmenes efímeros (tmpfs)

| Campo | Detalle |
|---|---|
| **ID** | RF-08 |
| **Nombre** | Soporte para tmpfs en contenedores de lab |
| **Descripción** | Las plantillas pueden especificar rutas que se montan como tmpfs (memoria RAM), garantizando que no se persistan archivos de trabajo del estudiante entre sesiones. |
| **Fuente** | pwn.college (usa overlayfs efímero por diseño), HTB (reset de máquinas) |
| **Justificación** | Cada estudiante debe comenzar con un entorno limpio. Los tmpfs en `/tmp` y `/var/tmp` evitan que exploits de una sesión afecten a la siguiente. |
| **Prioridad** | COULD HAVE |
| **Criterios de aceptación** | (1) Si `ephemeralVolumes` está definido en la plantilla, el contenedor se crea con `HostConfig.Tmpfs`. (2) Los tmpfs usan opciones `rw,noexec,nosuid,size=64m`. (3) El contenedor arranca correctamente con los tmpfs montados. |

---

### ÁREA C — Infraestructura VPN

---

#### RF-09 — Generación de certificados PKI por usuario

| Campo | Detalle |
|---|---|
| **ID** | RF-09 |
| **Nombre** | Generación y gestión de certificados VPN individuales |
| **Descripción** | Cada usuario recibe un certificado X.509 único firmado por la CA del sistema. El sistema genera el archivo `.ovpn` personalizado con las credenciales incrustadas. El usuario puede descargarlo desde el portal. |
| **Fuente** | HTB (cada usuario descarga su propio `.ovpn`), THM (configuración VPN por usuario) |
| **Justificación** | Los certificados individuales permiten auditar y revocar acceso por usuario sin afectar a otros. Es el estándar de la industria (HTB, THM). |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) Al registrarse, se genera un par de claves EasyRSA de 4096 bits. (2) El `.ovpn` contiene `<ca>`, `<cert>`, `<key>` incrustados (no referencias externas). (3) `GET /vpn/config` retorna el archivo como `application/x-openvpn-profile`. (4) El certificado expira en 365 días. (5) La CA usa clave de 4096 bits. |

---

#### RF-10 — Revocación de acceso VPN

| Campo | Detalle |
|---|---|
| **ID** | RF-10 |
| **Nombre** | Revocación de certificado VPN sin reinicio del servidor |
| **Descripción** | Al desactivar un usuario desde el panel de administración, su certificado VPN se revoca actualizando la CRL. El servidor OpenVPN recarga la CRL sin reiniciarse, denegando futuros accesos del usuario revocado. |
| **Fuente** | HTB (banning de usuarios revoca acceso VPN), buenas prácticas PKI (RFC 5280) |
| **Justificación** | La revocación sin reinicio es crítica en producción: un reinicio del servidor desconecta a todos los usuarios activos. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `POST /admin/users/:id/deactivate` revoca el cert del usuario. (2) El servidor OpenVPN recarga la CRL (`kill -HUP`) sin reinicio. (3) El usuario revocado no puede establecer nuevas conexiones VPN (TLS handshake falla). (4) Los usuarios activos no se ven afectados por la revocación. |

---

#### RF-11 — Seguridad del túnel VPN

| Campo | Detalle |
|---|---|
| **ID** | RF-11 |
| **Nombre** | Parámetros de cifrado endurecidos |
| **Descripción** | El servidor OpenVPN usa AES-256-GCM como cipher, TLS 1.2 mínimo, ECDHE para forward secrecy y SHA-256 para HMAC de autenticación. Se usa `tls-crypt` para protección contra ataques DoS pre-autenticación. |
| **Fuente** | Mozilla VPN Security Guidelines, NIST SP 800-57, hardening guides de HTB |
| **Justificación** | Las plataformas comerciales (HTB, THM) no exponen sus configuraciones VPN, pero los estándares de la industria exigen AES-256 y TLS 1.2+ para datos sensibles en tránsito. OWASP A02:2021. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `cipher AES-256-GCM` en configuración del servidor. (2) `tls-version-min 1.2` configurado. (3) `auth SHA256` configurado. (4) El script `validate-security.sh` pasa todas las verificaciones. (5) No se detecta tráfico en texto claro en capturas de UDP/1194. |

---

#### RF-12 — DNS interno para labs

| Campo | Detalle |
|---|---|
| **ID** | RF-12 |
| **Nombre** | Resolución DNS interna para contenedores (`*.ctf.lab`) |
| **Descripción** | Los clientes VPN reciben el servidor DNS interno (`10.8.0.1`) que resuelve nombres de dominio `*.ctf.lab` hacia las IPs de los contenedores. Permite acceder a labs por nombre en lugar de IP. |
| **Fuente** | HTB (máquinas tienen nombres como `10.10.10.X` pero las instancias premium usan FQDN) |
| **Justificación** | Los nombres DNS mejoran la experiencia y replican entornos empresariales reales donde los servicios se identifican por nombre, no por IP. |
| **Prioridad** | COULD HAVE |
| **Criterios de aceptación** | (1) Los clientes VPN reciben `dhcp-option DNS 10.8.0.1`. (2) `nslookup sql-injection.ctf.lab 10.8.0.1` retorna la IP correcta. (3) dnsmasq está configurado en el servidor VPN con `server=/ctf.lab/127.0.0.11`. |

---

### ÁREA D — Sistema de Flags y Gamificación

---

#### RF-13 — Envío y validación de flags

| Campo | Detalle |
|---|---|
| **ID** | RF-13 |
| **Nombre** | Submission de flags con verificación hash |
| **Descripción** | El usuario envía la flag obtenida del lab. El sistema la hashea con SHA-256 y compara con el hash almacenado en la plantilla. Si coincide y no fue enviada previamente, se registra la solución y se otorgan los puntos. |
| **Fuente** | PicoCTF (flags `picoCTF{...}` hashadas), CTFd (flags con hash o plaintext), HTB (`HTB{...}`) |
| **Justificación** | El almacenamiento de hashes (no texto plano) protege las flags si la base de datos es comprometida. Es práctica estándar en CTFd y plataformas serias. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `POST /flags/submit` con flag correcta retorna 200 con `{message, points}`. (2) Flag incorrecta retorna 400. (3) Flag ya enviada por el mismo usuario retorna 409. (4) Las flags se almacenan como `SHA256(flag)` en la BD. (5) El sistema es case-sensitive para las flags. |

---

#### RF-14 — Ranking de usuarios

| Campo | Detalle |
|---|---|
| **ID** | RF-14 |
| **Nombre** | Tabla de clasificación global |
| **Descripción** | El sistema mantiene un ranking en tiempo real de usuarios ordenados por puntos totales. El ranking muestra posición, email (o username), puntos totales y número de flags resueltas. |
| **Fuente** | HTB (Hall of Fame), THM (Leaderboard por sala y global), PicoCTF (scoreboard por competición) |
| **Justificación** | La gamificación mediante ranking es un motivador extrínseco probado que aumenta el engagement y la retención en plataformas CTF. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) `GET /ranking?limit=50` retorna array ordenado por puntos desc. (2) Solo usuarios activos aparecen. (3) El ranking se actualiza inmediatamente tras submit correcto. (4) En caso de empate, se ordena por fecha de último submit (más rápido primero). |

---

#### RF-15 — Progreso individual del usuario

| Campo | Detalle |
|---|---|
| **ID** | RF-15 |
| **Nombre** | Dashboard de progreso del usuario |
| **Descripción** | El usuario puede consultar sus flags resueltas, puntos totales, porcentaje de completado por categoría y historial de submissions. |
| **Fuente** | HTB (profile con stats), THM (progress bar por room), PicoCTF (score overview) |
| **Justificación** | El feedback de progreso es un principio fundamental del aprendizaje gamificado. Permite al estudiante identificar áreas de mejora. |
| **Prioridad** | SHOULD HAVE |
| **Criterios de aceptación** | (1) `GET /flags/progress` retorna `{totalPoints, solvedCount, submissions[]}`. (2) Cada submission incluye templateName, points, submittedAt. (3) El porcentaje de completado se calcula sobre el total de flags activas. |

---

### ÁREA E — Interfaz de Usuario y Experiencia

---

#### RF-16 — Catálogo de labs con búsqueda y filtros

| Campo | Detalle |
|---|---|
| **ID** | RF-16 |
| **Nombre** | Búsqueda y filtrado del catálogo de laboratorios |
| **Descripción** | El catálogo de labs permite buscar por texto libre (nombre/descripción) y filtrar por dificultad (easy/medium/hard/insane) y categoría. Los resultados se actualizan en tiempo real sin petición al servidor. |
| **Fuente** | HTB (filtros por OS, difficulty, rating, tags), THM (filtros por tipo, difficulty), PicoCTF (filtros por categoría y puntos) |
| **Justificación** | Con docenas de labs disponibles, la búsqueda y filtrado son esenciales para la usabilidad. HTB implementa filtros avanzados como funcionalidad core. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) El input de búsqueda filtra por nombre Y descripción Y categoría. (2) Los botones de dificultad son toggleables (none = todos). (3) Los filtros son combinables entre sí. (4) El contador "N / Total" se actualiza en tiempo real. (5) El botón "Limpiar" resetea todos los filtros. (6) Inputs tienen `aria-label` para accesibilidad. |

---

#### RF-17 — Walkthrough interactivo por lab

| Campo | Detalle |
|---|---|
| **ID** | RF-17 |
| **Nombre** | Módulo de walkthrough paso a paso |
| **Descripción** | Cada lab puede tener un walkthrough estructurado con N pasos. Cada paso incluye título, contenido explicativo, pista opcional (ocultable), comando de ejemplo y checkbox de completado. El progreso se persiste en localStorage. |
| **Fuente** | TryHackMe (guided rooms con tasks y questions), HTB Starting Point (walkthroughs de pago) |
| **Justificación** | THM es más popular para principiantes precisamente por sus walkthroughs guiados. CiberSistema ofrece esto de forma gratuita, cerrando la brecha con THM Premium. |
| **Prioridad** | SHOULD HAVE |
| **Criterios de aceptación** | (1) `/labs/[id]/walkthrough` carga el walkthrough del lab por slug. (2) Los pasos muestran numeración y barra de progreso. (3) Las pistas están ocultas por defecto y se revelan con click. (4) El comando tiene botón de "Copiar al portapapeles". (5) El progreso (pasos completados) persiste en localStorage entre sesiones. (6) Al completar todos los pasos, se muestra pantalla de éxito. |

---

#### RF-18 — Wizard de creación de escenarios

| Campo | Detalle |
|---|---|
| **ID** | RF-18 |
| **Nombre** | Asistente de 4 pasos para crear escenarios |
| **Descripción** | Los usuarios pueden proponer nuevos escenarios mediante un wizard de 4 pasos: (1) Metadatos, (2) Configuración Docker, (3) Definición de flags, (4) Previsualización y envío. Cada paso valida su formulario antes de avanzar. |
| **Fuente** | Oportunidad G-3/G-8 — ningún competidor permite esto a usuarios normales |
| **Justificación** | Democratizar la creación de labs permite a la comunidad estudiantil y docente contribuir contenido, escalando la plataforma sin depender solo del equipo técnico. |
| **Prioridad** | SHOULD HAVE |
| **Criterios de aceptación** | (1) El wizard tiene 4 pasos claramente identificados con indicador de progreso. (2) No se puede avanzar sin completar campos obligatorios del paso actual. (3) El paso 3 permite agregar/eliminar múltiples flags. (4) El paso 4 muestra preview completo antes de enviar. (5) El envío crea un template con `is_active=false` (requiere aprobación admin). (6) Todos los inputs tienen `aria-label`. |

---

### ÁREA F — Herramientas de Docente / Administrador

---

#### RF-19 — Panel de administración

| Campo | Detalle |
|---|---|
| **ID** | RF-19 |
| **Nombre** | Panel de control administrativo completo |
| **Descripción** | El administrador puede gestionar: (a) plantillas de lab (CRUD), (b) instancias activas (ver y forzar parada), (c) usuarios (activar/desactivar/cambiar rol), (d) log de auditoría. |
| **Fuente** | CTFd (admin panel), HTB (admin tools para moderadores) |
| **Justificación** | Sin herramientas de administración, el docente no puede gestionar el sistema de forma autónoma. CTFd es exitoso en parte por su panel de admin completo. |
| **Prioridad** | MUST HAVE |
| **Criterios de aceptación** | (1) Rutas `/templates`, `/instances`, `/users`, `/audit` solo accesibles a admins. (2) Forzar parada de instancia libera recursos Docker inmediatamente. (3) Desactivar usuario revoca cert VPN y bloquea login. (4) CRUD de templates incluye validación de campos. |

---

#### RF-20 — Audit log de acciones

| Campo | Detalle |
|---|---|
| **ID** | RF-20 |
| **Nombre** | Registro de auditoría de todas las acciones críticas |
| **Descripción** | Todas las acciones significativas (login, start/stop lab, submit flag, cambio de rol) se registran con timestamp, userId, acción y metadata JSON. El log es inmutable (solo append). |
| **Fuente** | OWASP A09:2021 — Security Logging and Monitoring Failures |
| **Justificación** | En un entorno de práctica de hacking, el log de auditoría permite al docente revisar actividad sospechosa y demostrar cumplimiento de buenas prácticas de seguridad. |
| **Prioridad** | COULD HAVE |
| **Criterios de aceptación** | (1) El `AuditInterceptor` captura todas las peticiones a rutas no públicas. (2) Cada registro incluye: userId, action, metadata (IP, endpoint, body resumido), timestamp. (3) `GET /admin/audit` retorna logs paginados. (4) Los logs no pueden eliminarse desde la API. |

---

### ÁREA G — Seguridad

---

#### RF-21 — Generador de imágenes Docker personalizadas

| Campo | Detalle |
|---|---|
| **ID** | RF-21 |
| **Nombre** | Construcción de imagen Docker desde contexto local |
| **Descripción** | El sistema puede construir imágenes Docker desde un directorio de contexto (`/labs/<context>`) cuando la plantilla define `docker_context`. Esto permite labs completamente personalizados. |
| **Fuente** | Oportunidad G-3 — self-hosting con labs propios |
| **Justificación** | Las plataformas self-hosted como CTFd requieren que el operador prepare las imágenes externamente. CiberSistema automatiza este proceso. |
| **Prioridad** | COULD HAVE |
| **Criterios de aceptación** | (1) Si `docker_context` está definido, se ejecuta `docker build -t <tag> <context>`. (2) Los errores de build se propagan al usuario con mensaje claro. (3) La imagen construida se usa en el `createContainer`. |

---

## 7. Especificación Formal — Requisitos No Funcionales

---

#### RNF-01 — Rendimiento: latencia de API

| Campo | Detalle |
|---|---|
| **ID** | RNF-01 |
| **Nombre** | Latencia de respuesta del API REST |
| **Descripción** | Las peticiones a endpoints no relacionados con Docker (auth, templates, ranking, flags) deben responder en menos de 500ms bajo carga normal. |
| **Fuente** | Google SWE Book — "The 80th percentile response time should be < 500ms" |
| **Criterio de medición** | Script `load-test.sh` con 100 peticiones, 10 concurrentes. El promedio debe ser ≤ 500ms con tasa de error < 5%. |

---

#### RNF-02 — Rendimiento: inicio de lab

| Campo | Detalle |
|---|---|
| **ID** | RNF-02 |
| **Nombre** | Tiempo de inicio de contenedor Docker |
| **Descripción** | El inicio de un lab (crear red + crear contenedor + registrar en BD) debe completarse en menos de 30 segundos cuando la imagen ya existe localmente. |
| **Fuente** | TryHackMe (labs inician en ~10-20s), HTB (~15-30s) |
| **Criterio de medición** | Medido desde `POST /labs/start` hasta recibir respuesta 201. Promedio < 30s en 10 pruebas consecutivas con imagen precargada. |

---

#### RNF-03 — Seguridad: protección de contraseñas

| Campo | Detalle |
|---|---|
| **ID** | RNF-03 |
| **Nombre** | Hashing seguro de contraseñas |
| **Descripción** | Las contraseñas se almacenan exclusivamente como hashes bcrypt con factor de costo ≥ 10. Nunca se almacena el texto plano ni se incluye en logs. |
| **Fuente** | OWASP Password Storage Cheat Sheet; NIST SP 800-63B |
| **Criterio de medición** | Auditoría de código: no existe ningún `console.log(password)` ni almacenamiento directo. El hash en BD comienza con `$2b$10$`. |

---

#### RNF-04 — Seguridad: cifrado en tránsito

| Campo | Detalle |
|---|---|
| **ID** | RNF-04 |
| **Nombre** | TLS en todas las comunicaciones |
| **Descripción** | Toda comunicación HTTP usa HTTPS (TLS 1.2+). El túnel VPN usa AES-256-GCM. No se transmiten datos sensibles en texto claro. |
| **Fuente** | OWASP A02:2021 — Cryptographic Failures |
| **Criterio de medición** | (1) El script `validate-security.sh` retorna 0 errores. (2) tcpdump en UDP/1194 no muestra texto claro. |

---

#### RNF-05 — Seguridad: aislamiento de contenedores

| Campo | Detalle |
|---|---|
| **ID** | RNF-05 |
| **Nombre** | Aislamiento de red entre usuarios |
| **Descripción** | Los contenedores de distintos usuarios no pueden comunicarse entre sí. Cada lab está en una red Docker bridge dedicada. `icc=false` en daemon.json. |
| **Fuente** | pwn.college (aislamiento por diseño), OWASP A04:2021 |
| **Criterio de medición** | Desde el contenedor del usuario A, no es posible hacer ping al contenedor del usuario B en otra red. |

---

#### RNF-06 — Seguridad: rate limiting

| Campo | Detalle |
|---|---|
| **ID** | RNF-06 |
| **Nombre** | Protección contra fuerza bruta y DoS |
| **Descripción** | El API está protegido con throttling: máximo 30 peticiones por 60 segundos por IP. El endpoint de login tiene límite más estricto: 5 intentos por minuto. |
| **Fuente** | OWASP A07:2021 — Identification and Authentication Failures |
| **Criterio de medición** | El cliente que supera 30 req/60s recibe 429 Too Many Requests. |

---

#### RNF-07 — Disponibilidad

| Campo | Detalle |
|---|---|
| **ID** | RNF-07 |
| **Nombre** | Alta disponibilidad del servicio |
| **Descripción** | El sistema debe estar disponible el 99% del tiempo durante períodos de uso activo (clases, competencias). El servidor OpenVPN usa `live-restore=true` para sobrevivir reinicios del daemon Docker. |
| **Fuente** | SLA estándar de plataformas educativas (99% uptime) |
| **Criterio de medición** | Monitor de uptime con ping cada 5 minutos. La tasa de respuesta 200 en `/api/auth/me` es ≥ 99% en ventanas de 24h. |

---

#### RNF-08 — Escalabilidad

| Campo | Detalle |
|---|---|
| **ID** | RNF-08 |
| **Nombre** | Soporte para 50 usuarios concurrentes |
| **Descripción** | El sistema debe soportar 50 usuarios simultáneamente con labs activos sin degradación de rendimiento mayor al 20% respecto al baseline de 1 usuario. |
| **Fuente** | Caso de uso: aula universitaria de 40-50 estudiantes en práctica simultánea |
| **Criterio de medición** | Script `load-test.sh` con 50 usuarios concurrentes. Latencia media ≤ 600ms (≤ 20% sobre el baseline de 500ms). |

---

#### RNF-09 — Accesibilidad (WCAG 2.1)

| Campo | Detalle |
|---|---|
| **ID** | RNF-09 |
| **Nombre** | Accesibilidad nivel AA |
| **Descripción** | La interfaz cumple con WCAG 2.1 nivel AA: todos los formularios tienen labels, los botones tienen `aria-label`, los estados dinámicos usan `aria-live`. |
| **Fuente** | ISO/IEC 40500:2012 (WCAG 2.0), Ley española 11/2023 de accesibilidad |
| **Criterio de medición** | Auditoría con axe-core: 0 errores de accesibilidad críticos. Todos los inputs tienen `aria-label` o `<label>` asociado. |

---

#### RNF-10 — Mantenibilidad

| Campo | Detalle |
|---|---|
| **ID** | RNF-10 |
| **Nombre** | Cobertura de tests y documentación |
| **Descripción** | El backend tiene tests unitarios para los servicios críticos (LabsService). El frontend tiene tests de unidad e integración con cobertura ≥ 70%. El código sigue principios SOLID y está documentado con JSDoc/TSDoc. |
| **Fuente** | Google SWE Book — "Unit tests should cover 70%+ of critical paths" |
| **Criterio de medición** | (1) `npm test` pasa 16/16 tests en `labs.service.spec.ts`. (2) `npm test` pasa 151/151 tests en el frontend. (3) Cobertura de ramas ≥ 70%. |

---

#### RNF-11 — Portabilidad

| Campo | Detalle |
|---|---|
| **ID** | RNF-11 |
| **Nombre** | Despliegue con Docker Compose |
| **Descripción** | El sistema completo (frontend, backend, base de datos, VPN) se despliega con un único `docker-compose up`. No se requieren instalaciones locales adicionales más allá de Docker Desktop. |
| **Fuente** | CTFd (self-hosted con docker-compose), ventaja vs HTB/THM (solo SaaS) |
| **Criterio de medición** | En una máquina limpia con Docker instalado, `docker-compose up -d` inicia todos los servicios en < 5 minutos y el portal es accesible en `http://localhost`. |

---

#### RNF-12 — Seguridad: cabeceras HTTP

| Campo | Detalle |
|---|---|
| **ID** | RNF-12 |
| **Nombre** | Cabeceras de seguridad HTTP |
| **Descripción** | El servidor incluye cabeceras de seguridad: `X-Content-Type-Options`, `X-Frame-Options`, `Content-Security-Policy`, `Strict-Transport-Security`, `Referrer-Policy`. |
| **Fuente** | OWASP Security Headers Project |
| **Criterio de medición** | `curl -I http://localhost:3001/api/auth/me` incluye todas las cabeceras listadas. Score A en securityheaders.com. |

---

#### RNF-13 — Seguridad: prevención de redirección abierta

| Campo | Detalle |
|---|---|
| **ID** | RNF-13 |
| **Nombre** | Sanitización de parámetros de redirección (CWE-601) |
| **Descripción** | El parámetro `?redirect=` en el login es sanitizado para permitir solo rutas relativas del dominio actual. Se rechaza cualquier URL con protocolo externo. |
| **Fuente** | OWASP A01:2021, CWE-601 Open Redirect |
| **Criterio de medición** | El test `open-redirect.test.tsx` pasa. `sanitizeRedirect('https://evil.com')` retorna `/`. `sanitizeRedirect('/labs')` retorna `/labs`. |

---

#### RNF-14 — Internacionalización (i18n)

| Campo | Detalle |
|---|---|
| **ID** | RNF-14 |
| **Nombre** | Interfaz completamente en español |
| **Descripción** | Toda la interfaz de usuario (mensajes de error, labels, textos de navegación) está en español. Los mensajes de error del API también son en español. |
| **Fuente** | Oportunidad G-2 — diferenciación para mercado LATAM |
| **Criterio de medición** | No existen strings en inglés visibles al usuario final (excepto términos técnicos aceptados como "flag", "hash", "Docker"). |

---

#### RNF-15 — Seguridad: aislamiento de namespace Docker

| Campo | Detalle |
|---|---|
| **ID** | RNF-15 |
| **Nombre** | User namespace remapping en Docker |
| **Descripción** | El daemon Docker está configurado con `userns-remap: default`, de forma que el usuario root dentro de un contenedor se mapea a un usuario sin privilegios en el host. |
| **Fuente** | CIS Docker Benchmark v1.6, sección 2.8; daemon.json del proyecto |
| **Criterio de medición** | `docker info | grep "user namespaces"` confirma que están habilitados. Un proceso root dentro del contenedor no tiene privilegios de root en el host. |

---

## 8. Validación con Stakeholders

### 8.1 Plan de validación

| Técnica | Participantes | Artefacto validado | Estado |
|---|---|---|---|
| **Revisión de requisitos** | Equipo de desarrollo (3 estudiantes) | SRS completo | Pendiente |
| **Prototipo de papel** | 5 estudiantes de ciberseguridad | Flujos UI (labs, walkthrough, wizard) | Pendiente |
| **Demo funcional** | Docente supervisor | RF-01 a RF-21 implementados | En curso |
| **Test de usabilidad** | 10 estudiantes universitarios | Interface, wizard de creación | Pendiente |
| **Revisión de seguridad** | Experto en ciberseguridad | RNF-03, RNF-04, RNF-05, RNF-12 | Pendiente |

### 8.2 Criterios de aceptación de la validación

- **RF aceptado** cuando: todos sus criterios de aceptación pasan en un entorno de staging.
- **RNF aceptado** cuando: las métricas de medición están dentro del umbral definido.
- **Validación de usuario**: ≥ 80% de participantes completan el flujo principal (inicio de lab → submit flag) sin asistencia en ≤ 10 minutos.

### 8.3 Requisitos validados (estado actual)

| ID | Estado | Evidencia |
|---|---|---|
| RF-01 | ✅ Validado | `auth.service.ts` + test `auth.spec.ts` (151 tests pasan) |
| RF-02 | ✅ Validado | `JwtAuthGuard` + `RolesGuard` implementados y testeados |
| RF-04 | ✅ Validado | `labs.service.ts` startLab + test `labs.service.spec.ts` (16/16) |
| RF-05 | ✅ Validado | Cron `handleExpiredInstances` testeado |
| RF-07 | ✅ Validado | `getLogs()` en `docker.service.ts` + endpoint controller |
| RF-09 | ✅ Validado | `vpn.service.ts` + EasyRSA en `entrypoint.sh` |
| RF-11 | ✅ Validado | AES-256-GCM en `entrypoint.sh` + `validate-security.sh` |
| RF-13 | ✅ Validado | `flags.service.ts` + test de flags en frontend |
| RF-16 | ✅ Validado | `labs/page.tsx` con búsqueda/filtros + ARIA labels |
| RF-17 | ✅ Validado | `walkthrough/page.tsx` implementado |
| RF-18 | ✅ Validado | `scenarios/create/page.tsx` wizard 4 pasos |
| RNF-10 | ✅ Validado | 151 tests frontend + 16 tests backend pasan |
| RNF-13 | ✅ Validado | `sanitizeRedirect()` en `utils.ts` + test de seguridad |

---

## 9. Integración al Desarrollo (DevOps)

### 9.1 Mapeo de requisitos a sprints

| Sprint | Requisitos | Entregable |
|---|---|---|
| **Sprint 1** (Fundamentos) | RF-01, RF-02, RF-03, RNF-03, RNF-06 | Auth completa con JWT + RBAC |
| **Sprint 2** (Labs core) | RF-04, RF-05, RF-06, RNF-02, RNF-05 | Ciclo de vida de labs Docker |
| **Sprint 3** (VPN) | RF-09, RF-10, RF-11, RF-12, RNF-04 | VPN integrada con PKI |
| **Sprint 4** (Gamificación) | RF-13, RF-14, RF-15, RNF-07 | Flags + ranking + progreso |
| **Sprint 5** (UI/UX) | RF-16, RF-17, RF-18, RNF-09, RNF-14 | Catálogo, walkthrough, wizard |
| **Sprint 6** (Admin) | RF-19, RF-20, RF-21, RNF-10 | Panel admin + audit + tests |
| **Sprint 7** (Hardening) | RF-07, RF-08, RNF-01, RNF-08, RNF-12, RNF-15 | Logs, tmpfs, load tests, seg. |

### 9.2 Pipeline de integración continua

```
Commit → GitHub Actions
    ├── npm test (frontend: 151 tests)
    ├── npm test (backend: 16+ tests)
    ├── docker build (validar Dockerfiles)
    ├── eslint / tsc --noEmit
    └── deploy to staging (docker-compose)
```

### 9.3 Definition of Done por requisito

Un requisito se considera **Done** cuando:
1. El código está en la rama `main`.
2. Todos sus criterios de aceptación tienen tests automatizados que pasan.
3. El código ha pasado la revisión de un segundo miembro del equipo.
4. La documentación (DIAGRAMAS.md / SRS_MDD.md) refleja el estado actual.

---

## 10. Monitoreo y Feedback del Mercado

### 10.1 Métricas de producto a monitorear

| Métrica | Descripción | Herramienta | Umbral objetivo |
|---|---|---|---|
| **Tiempo hasta primer flag** | Minutos desde registro hasta resolver primer reto | Audit log | ≤ 20 minutos |
| **Tasa de conversión lab→flag** | % de labs iniciados que terminan en submit | Audit log | ≥ 60% |
| **Latencia API p95** | Percentil 95 de latencia de respuesta | `load-test.sh` | ≤ 800ms |
| **Tasa de error de labs** | % de instancias con status `error` | BD / logs Docker | ≤ 2% |
| **Tasa de reconexión VPN** | % de reconexiones exitosas < 30s | `test-reconnect.sh` | ≥ 95% |
| **Labs completados / usuario** | Media de flags resueltas por usuario activo | BD ranking | ≥ 3 flags/semana |
| **Uso de walkthroughs** | % de usuarios que acceden al walkthrough | Audit log | ≥ 40% |

### 10.2 Proceso de evolución de requisitos

Conforme al modelo MDRE (Karlsson et al., 2007), los requisitos evolucionan basándose en:

1. **Feedback directo** de estudiantes (encuestas post-sesión)
2. **Análisis de métricas** (rutas más visitadas, tasks abandonadas)
3. **Comparativa continua** con HTB/THM (nuevas funcionalidades detectadas)
4. **Issues del repositorio** (reporte de bugs y feature requests)
5. **Revisiones académicas** (evaluación del docente supervisor)

### 10.3 Nuevos requisitos identificados para la próxima iteración

| ID | Descripción | Origen |
|---|---|---|
| RF-29 | Sistema de notificaciones en tiempo real (lab expirado, flag correcta) | Feedback usuarios |
| RF-30 | Exportación de resultados a CSV para evaluación académica | Necesidad docente |
| RF-31 | Modo oscuro / claro configurable | Observación UX |
| RF-32 | Soporte para equipos de 2-4 personas en modo colaborativo | Solicitud de docentes |
| RNF-16 | Backup automático diario de la base de datos | Necesidad operacional |

---

## 11. Trazabilidad de Requisitos

### 11.1 Matriz de trazabilidad RF → Código fuente

| Requisito | Archivo(s) de implementación | Tests |
|---|---|---|
| RF-01 | `auth.service.ts`, `auth.controller.ts`, `vpn.service.ts` | `auth.spec.ts` |
| RF-02 | `auth.service.ts`, `strategies/jwt.strategy.ts` | `auth-tokens.test.ts` |
| RF-03 | `guards/jwt-auth.guard.ts`, `guards/roles.guard.ts` | `middleware.test.ts` |
| RF-04 | `labs.service.ts` → `startLab()`, `docker.service.ts` | `labs.service.spec.ts` |
| RF-05 | `labs.service.ts` → `handleExpiredInstances()` | `labs.service.spec.ts` |
| RF-06 | `lab-template.entity.ts`, `labs.controller.ts` | `labs.service.spec.ts` |
| RF-07 | `docker.service.ts` → `getLogs()`, `labs.controller.ts` | `labs.service.spec.ts` |
| RF-08 | `docker.service.ts` → `createContainer()` con `ephemeralVolumes` | `labs.service.spec.ts` |
| RF-09 | `vpn.service.ts`, `openvpn/scripts/entrypoint.sh` | Prueba manual |
| RF-10 | `vpn.service.ts` → `revokeClientCert()`, `admin.service.ts` | Prueba manual |
| RF-11 | `openvpn/scripts/entrypoint.sh` (cipher/tls params) | `validate-security.sh` |
| RF-12 | `openvpn/scripts/entrypoint.sh` (dnsmasq) | `validate-security.sh` |
| RF-13 | `flags.service.ts`, `flags.controller.ts` | `flags.test.ts` |
| RF-14 | `ranking.service.ts`, `ranking.controller.ts` | `api.test.ts` |
| RF-15 | `flags.service.ts` → `getProgress()` | `api.test.ts` |
| RF-16 | `frontend/src/app/(dashboard)/labs/page.tsx` | `labs-page.test.tsx` |
| RF-17 | `frontend/src/app/(dashboard)/labs/[id]/walkthrough/page.tsx` | Manual |
| RF-18 | `frontend/src/app/(dashboard)/scenarios/create/page.tsx` | Manual |
| RF-19 | `admin.controller.ts`, `admin.service.ts` | Manual |
| RF-20 | `audit.interceptor.ts`, `audit.service.ts` | `api.test.ts` |
| RF-21 | `docker.service.ts` → `buildImage()`, `lab-scanner.service.ts` | Manual |
| RNF-01 | `backend/scripts/load-test.sh` | `load-test.sh` |
| RNF-03 | `auth.service.ts` (bcrypt) | `auth.spec.ts` |
| RNF-04 | `openvpn/scripts/entrypoint.sh` | `validate-security.sh` |
| RNF-05 | `docker/daemon.json` (`icc: false`) | Manual |
| RNF-06 | `app.module.ts` (ThrottlerModule 30/60s) | `security.test.ts` |
| RNF-09 | Todos los componentes frontend (aria-label, role, aria-live) | `security.test.tsx` |
| RNF-10 | `labs.service.spec.ts`, `frontend/src/__tests__/` | 16 + 151 tests |
| RNF-11 | `docker-compose.yml` | Manual |
| RNF-13 | `frontend/src/lib/utils.ts` → `sanitizeRedirect()` | `security.test.tsx` |
| RNF-15 | `docker/daemon.json` (`userns-remap`) | Manual |

---

## Referencias bibliográficas

| Cita | Referencia completa |
|---|---|
| Pohl (2010) | Pohl, K. (2010). *Requirements Engineering: Fundamentals, Principles, and Techniques*. Springer. |
| Karlsson et al. (2007) | Karlsson, L., Aurum, A., & Regnell, B. (2007). A Market-Driven Requirements Engineering Process: Results from an Industrial Process Improvement Programme. *Requirements Engineering*, 12(1), 17–30. |
| ISO/IEC/IEEE 29148 | ISO/IEC/IEEE 29148:2018. *Systems and Software Engineering — Life Cycle Processes — Requirements Engineering*. |
| Google SWE (2020) | Winters, T., Manshreck, T., & Wright, H. (2020). *Software Engineering at Google: Lessons Learned from Programming Over Time*. O'Reilly Media. |
| OWASP Top 10 (2021) | OWASP Foundation. (2021). *OWASP Top 10: 2021*. https://owasp.org/Top10/ |
| NIST SP 800-57 | NIST. (2020). *Recommendation for Key Management. Part 1: General*. NIST Special Publication 800-57. |
| CIS Docker Benchmark | Center for Internet Security. (2023). *CIS Docker Benchmark v1.6.0*. |

---

*Documento generado bajo la metodología Market-Driven Development (MDRE) · CiberSistema CTF Platform · v1.0*
