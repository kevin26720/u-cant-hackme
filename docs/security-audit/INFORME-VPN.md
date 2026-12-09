# Informe de seguridad — módulo OpenVPN + HAProxy

**Alcance:** `openvpn-cluster/`, `haproxy/` y el código del backend que los gobierna (`internal/vpn`, revocación en `internal/admin`).
**Responsable del componente:** Kevin.
**Fecha de las mediciones y de la remediación:** 2026-12-07 a 2026-12-09.
**Entorno:** stack con `docker-compose.yml` + `docker-compose.server.yml`, sobre Docker Desktop (WSL2). No se midió el servidor Linux de producción.
**Documentos relacionados:** `SCAN-RESULTS.md` (datos completos), `HARDENING-VPN.md` (detalle técnico de cada cambio), `run-1` y `run-2` (auditoría estática).

---

## 1. Resumen ejecutivo

- El aislamiento de red del módulo **se sostiene**: ningún lab ni cliente VPN llegó a Logto, backend, RabbitMQ, MinIO, Postgres ni al proxy del socket de Docker. Cada cliente alcanza solo su propio lab.
- Las pruebas encontraron **cuatro defectos reales del componente**, todos corregidos y verificados:
  1. HAProxy dejaba los tres nodos en `DOWN` y cortaba las conexiones VPN.
  2. **La revocación de certificados no tenía efecto** en los nodos en marcha (el CRL no se releía).
  3. **Desactivar un usuario no revocaba su certificado** (error 500 antes de llamar a la revocación).
  4. Un cliente ya conectado seguía activo después de revocarlo.
- Se endureció además la criptografía de los nodos y se cerró la exposición de servicios del propio nodo a los clientes VPN.
- **Ningún hallazgo crítico o alto** en el módulo. Quedan dos mejoras de bajo riesgo y una comprobación que solo puede hacerse en el servidor Linux.

| Estado | Cantidad |
|---|---|
| Corregidos y verificados | 7 cambios (V1, V2, V3, V7, V8, V9 + la propia causa de V4) |
| Pendientes de bajo riesgo | **V5** (límite de conexiones en HAProxy, a la espera de comprobar el origen real en el servidor) y **V6** (imagen del nodo por digest). También queda la parada de los labs al desactivar un usuario (parte de V9 no cubierta). |
| Requieren al dueño del servidor | regla `INPUT` del host Linux, comprobación del origen de HAProxy |

---

## 2. Metodología

| Herramienta | Qué se hizo | Límite |
|---|---|---|
| **nmap** `-sV -sC -T4` | Puertos del stack (1194, 3000-3002, 4000, 5432, 5672, 9000/9001, 15672, 2375/2376) sobre las tres redes, **desde un contenedor en `app_network` y otro en `data_network`**. Se repitió con `docker-compose.server.yml`. | No es un escaneo desde internet ni desde un lab; esa vista se midió aparte (§3.3). Solo TCP. |
| **OWASP ZAP** 2.17.1 | Crawl pasivo sin autenticar, luego autenticado (usuario de prueba y admin) y **escaneo activo** sobre el frontend y su proxy `/api`. | ZAP habla HTTP: **no puede analizar OpenVPN ni HAProxy en el puerto 1194**. El escaneo activo se detuvo al ~55 % por falta de memoria y **no se exportó un informe formal**. |
| Mediciones manuales | Cliente OpenVPN real y lab real para medir el alcance desde dentro del túnel y desde un lab. | Un solo usuario y labs de prueba. |
| Auditoría estática (`run-1`, `run-2`) | Revisión de código y reproducciones en sandbox. | Cobertura parcial en run-2. |

---

## 3. Resultados

### 3.1 nmap — lo que muestra sobre el componente

| Host | Puerto | Resultado | Lectura |
|---|---|---|---|
| Nodos OpenVPN (`.2`, `.3`, `.4` de `app_network`) | 1194/tcp | `open` (`openvpn?`) | Es el servicio esperado. nmap no lo reconoce con certeza porque `tls-crypt` oculta el protocolo: **el control del canal funciona como se diseñó** (no se puede fingerprintar). |
| HAProxy (`.11`) | 1194/tcp | `open` (`tcpwrapped`) | Punto de entrada único. Es el comportamiento esperado de un proxy TCP. |
| Gateways `.1` de cada red | 1194 y 3000 | `open` | Son los puertos publicados del host (N3). |
| Resto de puertos de los nodos | — | cerrados/filtrados | Los nodos no exponen nada más (confirmado en §3.3). |

Observaciones de nmap que afectan al módulo:
- **N3:** los gateways de las redes exponen los puertos publicados del host. Es el mecanismo de `lab-internal-network-gateway-host-reachable`. Depende de una regla del host Linux (§5).
- **N1/N7:** desde `app_network` (donde viven los nodos VPN) se alcanzaban Postgres, RabbitMQ y MinIO en el compose de desarrollo. Con `docker-compose.server.yml` **dejan de alcanzarse** (medido). Eso significa que un nodo VPN comprometido **no llega** a los datos si se despliega con el override.
- **N2:** la consola de Logto (3001/3002) es alcanzable desde todo `app_network`, incluidos los nodos. No es del módulo, pero un nodo comprometido la alcanzaría. Queda como recomendación de segmentación.

### 3.2 OWASP ZAP — lo que muestra sobre el componente

ZAP no analiza el túnel ni el balanceador. Su relación con el módulo es solo a través de los endpoints HTTP del backend que lo gobiernan: `/api/vpn`, `/api/vpn/config` y `/api/vpn/status`, que **sí entraron en el crawl autenticado**.

| Resultado ZAP | Relevancia para el módulo |
|---|---|
| 0 High en todo el escaneo; los 7 Medium y 10 Low son de cabeceras del frontend (CSP, anticlickjacking, `X-Powered-By`, `nosniff`, divulgación de IP privada) | **Ninguna alerta propia de los endpoints `/api/vpn/*`.** |
| Errores 500 inducidos por IDs inválidos (UUID, bytes NUL) en el backend | No afectan a los endpoints VPN, pero el mismo patrón de manejo de errores causó el defecto de §3.4-C. |

Límite importante: el escaneo activo terminó al 55 % y sin exportar; **la ausencia de alertas en `/api/vpn/*` es una observación parcial, no una garantía**. Hay que repetirlo y exportar el informe (§6).

### 3.3 Medición del aislamiento desde un lab y desde el túnel

| Desde | Hacia | Resultado |
|---|---|---|
| Contenedor de lab | Plataforma (`172.30.0.0/24`, `172.31.0.0/24`, `172.31.1.0/24`), incluido RabbitMQ y el proxy de Docker | **Inalcanzable** |
| Contenedor de lab | IP del bridge del host (`172.20.N.1`) | El host responde (solo `rpcbind` en Docker Desktop) |
| Cliente VPN | Plataforma completa | **Filtrado** (`FORWARD DROP`, `tun+→eth0 DROP`) |
| Cliente VPN | Su propio lab | **Abierto** (regla `LAB_ACL`) |
| Cliente VPN | Otros labs y otras redes de lab | **Filtrado** |
| Cliente VPN | Servicios del propio nodo | Abierto antes de la remediación; **bloqueado** después (V2) |

### 3.4 Hallazgos del componente

| Id | Hallazgo | Severidad | Origen | Estado |
|---|---|---|---|---|
| **A** | **HAProxy con los tres backends `DOWN`.** El `haproxy.cfg` resuelve los nombres de los nodos solo al arrancar y no define `resolvers`. Si un nodo se recrea con otra IP, HAProxy lo da por muerto y corta las conexiones VPN. | Media (disponibilidad) | Medición (cliente VPN real) | **Corregido (V1)** |
| **B** | **La revocación no tenía efecto en los nodos en marcha.** `/etc/openvpn` era `750 root`; tras `user nobody`, OpenVPN no podía leer `crl.pem` (`Failed to stat CRL file, not reloading CRL`). Un certificado revocado seguía pudiendo conectar. | **Alta** (control de acceso) | Medición (revocar y reconectar) | **Corregido (V7)** |
| **C** | **Desactivar un usuario no revocaba su certificado.** `ToggleResponse` carecía de etiquetas `db`; el `UPDATE` se aplicaba pero la función devolvía 500 antes de llamar a `RevokeCert`. | **Alta** (control de acceso) | Medición (API real) | **Corregido (V8)** |
| **D** | **Un túnel activo sobrevivía a la revocación.** OpenVPN solo comprueba el CRL al negociar. | Media | Medición | **Corregido (V9)** |
| **E** | **Los nodos aceptaban todo el tráfico entrante** (`INPUT ACCEPT`): un cliente VPN o un lab podía conectar al puerto 1194 del propio nodo por `tun0` o `eth1+`. Hoy solo escucha el 1194, pero cualquier servicio futuro habría quedado expuesto. | Baja (hardening) | nmap + medición (P5-3) | **Corregido (V2)** |
| **F** | **Cifrado mejorable:** sin `remote-cert-tls client` (un certificado de servidor podía usarse como cliente), sin fijar suites TLS 1.3 ni curva. | Baja | Revisión de configuración | **Corregido (V3)** |
| **G** | Sin límite de conexiones por origen en HAProxy. | Baja | Revisión | **Pendiente (V5)**: ver §5 |
| **H** | Imagen base `alpine:3.20` sin fijar por digest; `EXPOSE 1194/udp` innecesario. | Informativa | Revisión | **Pendiente (V6)** |
| **I** | `lab-internal-network-gateway-host-reachable`: un lab llega a servicios del host por la IP del bridge (`172.20.N.1`). Mecanismo confirmado en Docker Desktop. | Media condicional | nmap + medición | **Depende del servidor Linux** (§5) |

---

## 4. Remediación aplicada

Todos los cambios están **sin confirmar en git** (rama `hardening/fase-1-auth`), a la espera de decidir cómo se commitean. Cada uno se verificó contra el stack real antes de darse por cerrado.

| # | Hallazgo | Archivo | Cambio | Verificación |
|---|---|---|---|---|
| V1 | A | `haproxy/haproxy.cfg` | `resolvers docker` (DNS embebido 127.0.0.11), `resolvers docker init-addr libc,none maxconn 100` en cada servidor | Se recrearon los nodos en otro orden (node2 pasó de `.4` a `.5`); HAProxy siguió enrutando sin reiniciarse. Al parar el nodo 1, el cliente entró por el nodo 2. |
| V3 | F | `server-node{1,2,3}.conf` | `remote-cert-tls client`, `data-ciphers AES-256-GCM`, `tls-ciphersuites TLS_AES_256_GCM_SHA384`, `ecdh-curve secp384r1` | Cliente real: TLS 1.3 `TLS_AES_256_GCM_SHA384`, canal de datos `AES-256-GCM`. |
| V7 | B | `openvpn-cluster/Dockerfile` | `chmod 751 /etc/openvpn` (antes 750) | `Failed to stat CRL` desaparece; el certificado revocado es rechazado: `VERIFY ERROR: certificate revoked`. |
| V8 | C | `backend/internal/admin/admin.go` | Etiquetas `db:"id"` y `db:"is_active"` en `ToggleResponse` | `PATCH toggle-active` devuelve 200 (antes 500) y se dispara la revocación. |
| V9 | D | `server-node*.conf`, `backend/internal/vpn/vpn.go`, `vpn_kill_test.go` | `management 127.0.0.1 7505` (solo loopback del nodo) y `KillSessions`, que envía `kill <CN>` tras revocar. `validCN` admite solo caracteres de UUID. | Con un túnel activo, tras desactivar al usuario el ping cae a los 12 s y el cliente recibe `Connection reset`. Prueba unitaria incluida. |
| V2 | E | `openvpn-cluster/entrypoint.sh` | `INPUT` en `DROP` por defecto; se permite `lo`, respuestas establecidas, `eth0 tcp/1194` y ping desde `tun+` | Se probó en el nodo 1 y luego en los tres: ping al servidor OK, TCP al 1194 desde el túnel **bloqueado**, lab propio OK, `LAB_ACL` vacía al parar el lab. |

Medición de V4 (permisos de `crl.pem`): tras `revoke` + `gen-crl` el archivo queda en `644`, así que **no hace falta** el `chmod` previsto. La causa real era el directorio padre (hallazgo B).

---

## 5. Riesgo residual y pendientes

| Pendiente | Detalle | Quién |
|---|---|---|
| **V5, límite de conexiones por origen en HAProxy (PENDIENTE, no aplicado)** | Propuesta: `stick-table type ip size 20k expire 30m store conn_rate(10s),conn_cur` y `tcp-request connection reject if { src_conn_cur gt 20 }`, para que una sola IP no monopolice las 100 plazas de cada nodo. **Por qué no se aplicó:** en Docker Desktop todos los clientes llegan a HAProxy con el mismo origen (`172.30.0.1`); un límite por IP trataría a todos los usuarios como uno y los bloquearía al pasar de 20 (y `stick on src` fijaría a todos al mismo nodo). **Para desbloquearlo:** en el servidor Linux, conectar un cliente desde otra máquina y comprobar en `docker logs cibersistema-haproxy-lb` que `Connect from` muestra la IP real. Si es así, aplicar con umbral generoso; si no, usar `proxy_protocol`. **Mitigación actual:** `maxconn 100` por servidor (V1) impide saturar los nodos sin límite, pero no impide que una IP ocupe todas las plazas. | Kevin + dueño del servidor |
| **V6, imagen del nodo (PENDIENTE, no aplicado)** | Fijar `alpine:3.20` por digest en `openvpn-cluster/Dockerfile` para que la imagen sea reproducible y no cambie sin aviso, y quitar `EXPOSE 1194/udp` (los nodos solo usan `tcp-server`). Riesgo bajo; es informativo, sin explotación asociada. | Kevin |
| **V9, parte no cubierta (los labs del usuario desactivado)** | V9 **está aplicado**: la revocación corta el túnel activo. Queda pendiente solo que `ToggleUser` también pare los contenedores de lab del usuario; hoy siguen en marcha hasta caducar (sin túnel ni `LAB_ACL` no son alcanzables, solo consumen recursos). | Kevin / backend |
| **Regla `INPUT` del host Linux** (`172.20.0.0/16 -j DROP`) | Es lo único que impide que un lab llegue a servicios del host por `172.20.N.1`. Medido en Docker Desktop, no en el servidor. Debe quedar persistida y comprobarse con `iptables -S INPUT`. | Dueño del servidor |
| **Labs de un usuario desactivado** | El túnel y la ACL se cortan, pero los contenedores del lab siguen en marcha hasta su caducidad. Sin acceso, solo consumen recursos. | Kevin / backend |
| **Consola de Logto (N2)** | Alcanzable desde los nodos VPN. Fuera del módulo, pero amplía lo que ganaría quien comprometa un nodo. | Equipo |
| **Interfaz de gestión de OpenVPN** | Va sin contraseña, solo en el loopback del nodo. Solo la alcanza quien ya tenga `docker exec` en el contenedor. Riesgo aceptado. | — |
| **Build de retos comunitarios** | `docker build` usa la red del daemon; el alcance desde un `RUN` del Dockerfile no se midió. | Equipo |

---

## 6. Limitaciones de este informe

1. **Entorno Docker Desktop, no el servidor.** Las reglas del host y el origen que ve HAProxy deben repetirse en producción.
2. **ZAP:** el escaneo activo quedó al ~55 % y sin informe exportado. Para dar por cerrado el análisis dinámico hay que repetirlo y guardar `zap-report.json/.html`.
3. **nmap** se ejecutó desde contenedores internos, no desde internet. No hay medición del puerto 1194 publicado hacia el exterior.
4. **Un solo usuario y un solo tipo de lab** en las pruebas del túnel.
5. El estado de los usuarios de prueba: cuatro cuentas creadas durante las pruebas quedaron **inactivas y con el certificado revocado**; no se borraron.
6. Los cambios **no están confirmados en git** y no pasaron por una revisión de código independiente.

---

## 7. Recomendaciones de cierre

1. Decidir los commits (uno por cambio o por archivo), con una rama separada para tu módulo.
2. Aplicar V6 y, tras la comprobación en el servidor, V5.
3. En el servidor Linux: `iptables -S INPUT` (regla `172.20.0.0/16`), `docker logs` de HAProxy para ver el origen real de los clientes y `ls -l` de `crl.pem` tras una revocación.
4. Repetir ZAP activo con memoria suficiente y exportar el informe, y repetir nmap desde fuera del host sobre el puerto 1194.
5. Añadir pruebas automáticas de regresión: revocación (el certificado revocado no conecta), desactivación (responde 200 y corta el túnel) y `INPUT` (el túnel no llega al 1194 del nodo).
