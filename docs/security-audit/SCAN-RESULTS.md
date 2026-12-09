# SCAN-RESULTS — nmap y OWASP ZAP (fase de Scan)

Documento independiente de la auditoría estática (`run-1`, `run-2`). Cubre solo lo medido sobre el stack en ejecución.

- **Fecha de medición:** 2026-12-07 a 2026-12-08
- **Entorno medido:** `docker-compose.yml` (dev) y, en una segunda pasada, `docker-compose.yml` + `docker-compose.server.yml`. Docker Desktop (WSL2), no el servidor Linux.
- **Redes:** `ctf_app_network` 172.30.0.0/24, `ctf_data_network` 172.31.0.0/24, `ctf_docker_control` 172.31.1.0/24 (internal).
- **Datos crudos:** `C:\Users\kevin\security-audit-skill\zzzizzztemazziberzeguridad\run-1\scan\nmap\` (`.nmap`, `.gnmap`, `.xml`, `.console.txt`).
- **Regla de trabajo:** el módulo `openvpn-cluster/` y `haproxy/` es de Kevin. Aquí solo se reporta; no se cambió nada.

## Estado de las pruebas

| Prueba | Estado | Comentario |
|---|---|---|
| nmap `-sV -sC` desde `app_network` y `data_network` | Hecha | Dev y con `docker-compose.server.yml` (sección 1.4) |
| ZAP pasivo, sin autenticar | Hecha (parcial) | Crawl superficial; ver límites |
| ZAP autenticado (usuario de prueba y admin) | Hecha | Con el stack del override |
| ZAP activo | **Incompleta** | Se detuvo al ~55 % (20 611 peticiones) por falta de memoria. **Sin informe formal exportado.** Alertas al corte: 0 High, 7 Medium, 10 Low, 5 Informational, sin alertas nuevas respecto al pasivo |
| Alcance desde un lab y desde un cliente VPN (punto 5) | Hecha | Sección 4 |
| Observaciones del dueño en el servidor Linux | **Pendiente** | Ver sección 3 |

## 1. nmap

Comando (resumen): `nmap -Pn -sV -sC -T4 -p 1194,3000,3001,3002,4000,5432,5672,9000,9001,15672,2375,2376 172.30.0.0/24 172.31.0.0/24 172.31.1.0/24`. No se usó `-A`. Se ejecutó desde un contenedor en cada red.

### 1.1 Puertos abiertos por host (desde `app_network`)

| Host | Puertos abiertos | Servicio |
|---|---|---|
| 172.30.0.1 (gateway) | 1194, 3000 | Puertos publicados del host (VPN y frontend) |
| 172.30.0.2 / .3 / .4 | 1194 | OpenVPN node1 / node3 / node2 |
| 172.30.0.5 | 3001, 3002 | Logto (API y consola de administración) |
| 172.30.0.7 | 4000 | Backend (HTTP) |
| 172.30.0.8 | 3000 | Frontend Next.js |
| 172.30.0.11 | 1194 | HAProxy |
| 172.31.0.1 / 172.31.1.1 (gateways) | 1194, 3000 | Puertos publicados del host |
| **172.31.0.2** | **5432** | **PostgreSQL** |
| **172.31.0.3** | **5672** | **RabbitMQ** |
| **172.31.0.4** | **9000, 9001** | **MinIO (API y consola)** |

`172.31.1.2:2375` (dockerproxy) aparece **filtrado**; no se alcanzó. 2375 y 2376 están cerrados en todos los hosts alcanzables.

### 1.2 Puertos abiertos por host (desde `data_network`)

Las mismas observaciones, más lo que es propio de esta red: postgres (.2), rabbitmq (.3), minio (.4), backend (172.31.0.7:4000) y Logto (172.31.0.5:3001/3002). Desde `data_network` también se alcanzan el frontend, HAProxy y Logto de `app_network`.

### 1.3 Observaciones

| # | Observación | Evidencia | Relación con la auditoría estática |
|---|---|---|---|
| N1 | Desde `app_network` se alcanzan postgres, rabbitmq y minio de `data_network`. En dev los dos bridges no son internos y el aislamiento no impide la ruta. | 172.31.0.2:5432, .3:5672, .4:9000/9001 abiertos desde el contenedor en `app_network` | Es el hecho que faltaba para `review.go:roundTrip-unauthenticated-broker-verdict` (run-2 lo mantiene en needs_validation porque **no** midió un principal de menor confianza). Cualquier nodo OpenVPN o contenedor de `app_network` llega al broker en dev. |
| N2 | La consola de administración de Logto (3001/3002) es alcanzable desde todo `app_network`, incluidos los nodos VPN y el review-worker. | 172.30.0.5:3001/3002 abiertos | Superficie adicional; no hay hallazgo de código asociado. |
| N3 | Los gateways `.1` de cada red exponen los puertos publicados del host (1194, 3000). | 172.30.0.1, 172.31.0.1 y 172.31.1.1 con 1194 y 3000 abiertos | Es el mecanismo de `lab-internal-network-gateway-host-reachable`. Falta medirlo desde una red de lab en el servidor Linux. |
| N4 | `docker_control` (internal) contiene el acceso al socket: el proxy no se alcanza desde las otras redes. | 172.31.1.2:2375 filtrado | Control que se sostiene. |
| N5 | El frontend responde con `X-Powered-By: Next.js` y usa caché `s-maxage=31536000` en la portada. | Salida `-sC` de 172.30.0.1:3000 | Menor: divulgación de tecnología. |
| N6 | Binds en el host: 1194 y 3000 en todas las interfaces; 3001, 3002, 4000, 5432, 5673, 9020, 9021 y 15673 en 127.0.0.1. | `docker ps` / `docker port` | Los datos y el backend no están expuestos fuera del host en dev. |

**Qué no demuestra este scan:** que un lab de usuario llegue a esos puertos. Los nmap salieron de contenedores propios en `app_network` y `data_network`, no de un contenedor de lab ni de un cliente VPN.

### 1.4 Repetición con `docker-compose.server.yml` (configuración de servidor)

Mismo comando y mismos puertos. Stack recreado con `-f docker-compose.yml -f docker-compose.server.yml`; `ctf_data_network` quedó `internal=true`. Datos crudos en `run-1/scan/nmap-server/`.

| Desde | Resultado |
|---|---|
| `app_network` | **No se alcanzan** postgres 5432, rabbitmq 5672/15672 ni minio 9000/9001. Siguen abiertos: frontend 3000, backend 4000, Logto 3001/3002, nodos OpenVPN y HAProxy 1194. Los gateways `.1` siguen mostrando 1194 y 3000 del host. |
| `data_network` | Solo se ven los miembros de la red: postgres 5432, rabbitmq 5672 y **15672** (consola de gestión HTTP), minio 9000/9001, backend 4000 y Logto 3001/3002. No se ve el resto de `app_network`. |

Conclusiones:
- **N1 queda cerrado para la configuración de servidor.** El broker, la base de datos y MinIO ya no son alcanzables desde `app_network`. Esto reduce el riesgo de `review.go:roundTrip-unauthenticated-broker-verdict` **si el despliegue real usa el override**. Sigue sin medirse desde un lab ni desde un cliente VPN, que es lo que mantiene ese hallazgo en `needs_validation`.
- **N2 sigue abierto:** Logto 3001/3002 se alcanza desde toda `app_network`, aunque el override deja de publicar 3002 en el host.
- **Nueva observación N7:** la consola de gestión de RabbitMQ (15672) responde dentro de `data_network`. Solo la alcanzan los contenedores adjuntos a esa red. Conviene confirmar que no use credenciales por defecto.
- Las IPs de `data_network` cambiaron respecto al scan de dev (rabbitmq .2, minio .3, postgres .4). Es solo reasignación al recrear la red.

## 2. OWASP ZAP (pasivo, sin autenticar)

- Objetivo: el frontend y su proxy `/api`, desde un contenedor ZAP en `app_network` (el host y el puerto exactos no quedaron registrados en el export; ver límites).
- Modo: daemon con spider y escaneo pasivo. Sin ataques.
- Resultado: **0 High, 21 Medium**, más hallazgos Low.

| Riesgo | Alerta | Alcance | Nota |
|---|---|---|---|
| Medium | Content Security Policy (CSP) Header Not Set | Frontend | Sin CSP en ninguna respuesta HTML |
| Medium | Missing Anti-clickjacking Header | Frontend | Sin `X-Frame-Options` ni `frame-ancestors` |
| Low | `X-Powered-By` revela Next.js | Frontend | Se corrige con `poweredByHeader: false` |
| Low | Falta `X-Content-Type-Options: nosniff` | Frontend | |
| Low | Divulgación de IP privada | Respuestas | |
| Low | Detalle de errores en `/api/docs-json` | Backend (por el proxy) | Revisar si debe publicarse en producción |

### Límites de esta medición (importante)

1. **El export crudo de alertas no se conservó.** En `run-1/scan/zap/` solo quedó el log del daemon y el directorio de datos de ZAP. Las cifras anteriores vienen del resumen que se registró en `run-1/REPORT.md`, no de un `.json` o `.html` re-exportable. La repetición generará el informe formal.
2. **El crawl fue superficial.** No había navegador para el AJAX spider, y el frontend es una SPA de Next.js. Rutas autenticadas y de administración no se recorrieron.
3. **El daemon de ZAP fue cerrado por el sistema por falta de memoria** y no se reinició. Hoy no hay ZAP corriendo.
4. Los 21 Medium son en su mayoría la misma alerta repetida por URL; el número de tipos distintos es menor.

## 3. Estado de cierre de la fase de análisis

| # | Punto | Estado |
|---|---|---|
| 1 | Repetir nmap y ZAP pasivo con `docker-compose.server.yml` | **Hecho** (N1 cerrado en la configuración de servidor) |
| 2 | ZAP con memoria suficiente y export formal | **Parcial**: el daemon corrió con `JAVA_TOOL_OPTIONS=-Xmx1500m`, pero el escaneo activo no terminó y no se exportó `zap-report.*` |
| 3 | ZAP autenticado | **Hecho** (usuario de prueba y admin) |
| 4 | ZAP active scan | **Parcial** (~55 %), aprobado por el usuario; ver fila 2 |
| 5 | Alcance desde un lab y desde un cliente VPN | **Hecho** (sección 4) |
| 6 | Observaciones del dueño en el servidor (`iptables -S INPUT`, `crl.pem`, filas `users` con `logto_id` nulo) | **Pendiente, del dueño.** `crl.pem` se midió en el stack local: ver `HARDENING-VPN.md` |
| 7 | Consolidar estático, run-2 y scan | **Hecho** en `HARDENING-PLAN.md` e `INFORME-VPN.md` |

**Conclusión:** el análisis estático y el dinámico pasivo, autenticado y de alcance están hechos. El escaneo activo de ZAP queda **incompleto y sin informe**, y las comprobaciones del servidor Linux siguen pendientes. Hay que repetir ZAP activo tras la remediación y exportar el informe.

**Observación adicional:** ZAP provocó respuestas 500 del backend con IDs que no son UUID (`SQLSTATE 22P02`) y con bytes NUL (`22021`). Severidad baja. Corregido en la rama `hardening/plataforma`: ahora devuelven 400.

## 4. Punto 5 — alcance medido desde un lab y desde un cliente VPN

Medido el 2026-12-08 sobre el stack con `docker-compose.server.yml`, en **Docker Desktop (WSL2)**. Datos crudos en `run-1/scan/point5/`.

**Montaje.** Usuario de prueba (creado por `/api/auth/register`, que emite su certificado VPN). Cliente `openvpn` en un contenedor con el perfil de ese usuario. Lab `Recon: Hidden Endpoints` (`basic-web`) levantado con `POST /api/labs/start`, red `172.20.1.0/24`, IP del lab `172.20.1.5`. Las pruebas desde el lab se hicieron con el `python3` del propio contenedor del lab.

### 4.1 Desde el contenedor del lab

| Destino | Resultado |
|---|---|
| `172.30.0.0/24` (Logto 3001/3002, backend 4000, frontend 3000, HAProxy, nodos VPN, gateway del host) | **Inalcanzable** (`errno 101`, sin ruta) |
| `172.31.0.0/24` y `172.31.1.0/24` (RabbitMQ 5672/15672, MinIO, Postgres, dockerproxy 2375, gateways) | **Inalcanzable** (`errno 101`) |
| `172.20.1.1` (IP del bridge en el host) | **El host responde:** puertos cerrados dan `refused` (RST), no `timeout`. Único listener abierto en 1-10000: `111/rpcbind`. 1194 y 3000 (publicados) dan `timeout` |

La red del lab es `internal=true` y no tiene ruta hacia las redes de la plataforma. **Esto responde a la hipótesis del broker para los labs:** un contenedor de lab no llega a RabbitMQ.

### 4.2 Desde el cliente VPN (túnel, `10.8.1.2`)

Se forzaron rutas `/32` por el túnel hacia Logto, backend, frontend y el gateway del host. Control: `10.8.1.1:1194` abierto.

| Destino | Resultado |
|---|---|
| Plataforma (`172.30.0.1/.5/.7/.8`, todos los puertos del stack) | **filtered** (`FORWARD DROP`, `tun+ → eth0 DROP`) |
| Lab propio `172.20.1.5:80` | **open** (regla `LAB_ACL` del usuario) |
| Gateway del lab `172.20.1.1` (111, 1194, 3000) | **filtered** |
| Otras redes `172.20.2.5`, `172.20.0.1`, `172.20.0.2` | **filtered** |
| `172.20.1.2` (IP del propio nodo VPN en la red del lab) | `closed`: llega al nodo, no se reenvía (ver P5-3) |

`LAB_ACL` mientras el lab estaba activo: una sola regla, `-s 10.8.1.2/32 -d 172.20.1.5/32 -j ACCEPT`. Tras `POST /api/labs/stop/{id}` quedó **vacía** en los tres nodos, sin contenedor ni red de lab restantes.

### 4.3 Conclusiones de la medición

| Id | Observación | Efecto en los hallazgos |
|---|---|---|
| P5-1 | Un lab no alcanza RabbitMQ, Logto, backend, dockerproxy ni los gateways de las redes de la plataforma. | `roundTrip-unauthenticated-broker-verdict`: el camino desde **labs y cliente VPN está cerrado** con el override. Queda el build de un reto comunitario (`docker build` usa la red del daemon) sin medir. |
| P5-2 | La IP del bridge del lab (`172.20.N.1`) contesta desde el lab: el host acepta tráfico de la red del lab. Solo hay un listener (`rpcbind`) y es del VM de Docker Desktop. | `lab-internal-network-gateway-host-reachable`: **mecanismo confirmado en Docker Desktop; sigue sin medir en el servidor Linux.** Depende de la regla manual `172.20.0.0/16 DROP` en `INPUT` del host. |
| P5-3 | Los nodos VPN tienen interfaz en cada red de lab (`eth1`), `INPUT ACCEPT` sin reglas, y solo escucha el 1194. Un cliente VPN llega a esa IP (`172.20.N.2-4`). | Hardening: hoy no expone nada más, pero cualquier servicio futuro en el nodo quedaría abierto a todos los clientes VPN. Añadir reglas `INPUT` para `tun+`. |
| P5-4 | **HAProxy tiene los tres backends en `DOWN`** (`Connection refused`) y corta las conexiones VPN que entran por `:1194`. Los nodos sí responden hoy: conectando directo al nodo 1 el túnel levanta. | **Hallazgo operativo nuevo, módulo de Kevin; no se tocó.** Hipótesis, no comprobada: HAProxy resuelve `openvpn-nodeN` solo al arrancar y los nodos se recrearon después con otras IPs. El `haproxy.cfg` no define `resolvers` ni `init-addr`. Para comprobarlo basta ver si `docker restart cibersistema-haproxy-lb` lo recupera. |
| P5-5 | El flujo normal conceder/revocar `LAB_ACL` funcionó en esta prueba. | No refuta los hallazgos de leases obsoletos (`SyncACL`, `findSharedRuntime`): eran carreras y reinicios, no el camino normal. |
| P5-6 | El volumen `labs_data` (`/labs` del backend) estaba **vacío**; sin sembrarlo, `POST /api/labs/start` devuelve 400 "No se pudieron preparar los ficheros". | Nota operativa. Para la prueba copié `labs/basic-web` al volumen; sigue ahí. |

### 4.4 Limitaciones

- Docker Desktop no es el servidor: P5-2 y la regla de `INPUT` del host necesitan la observación del dueño en Linux.
- Se midió un solo lab y un solo nodo VPN (el 1); el camino por HAProxy no funcionaba.
- Sin clientes en `docker build` de un reto comunitario.
