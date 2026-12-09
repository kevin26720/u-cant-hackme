# HARDENING-VPN — módulo OpenVPN + HAProxy (propuesta, nada aplicado)

Alcance: `openvpn-cluster/` (Dockerfile, `entrypoint.sh`, `init-pki.sh`, `server-node{1,2,3}.conf`, `client.ovpn.template`) y `haproxy/haproxy.cfg`. Más la parte del backend que toca el módulo (`vpn.go`: revocar y regenerar CRL).

**Estado:** solo lectura. No se modificó ningún archivo del módulo ni se reinició ningún contenedor. Cada cambio de abajo espera tu aprobación explícita.

## Lo medido que motiva los cambios

| Hecho | Fuente |
|---|---|
| HAProxy tuvo los 3 backends `DOWN` y cortaba las conexiones por `:1194`. El `haproxy.cfg` no define `resolvers` ni `init-addr`. | SCAN-RESULTS P5-4 |
| Los nodos tienen `INPUT ACCEPT` sin reglas y `eth1+` en cada red de lab. Hoy solo escucha el 1194. | P5-3; releído hoy en node1: `-P INPUT ACCEPT` y nada más |
| El FORWARD está bien: `DROP` por defecto, `tun+→eth0` y `tun+→tun+` bloqueados, `LAB_ACL` por usuario. Se midió que un cliente solo llega a su lab. | P5-5, sección 4.2 |
| `crl.pem` es `644` tras `init-pki`. **No se ha medido tras `RevokeCert`** (`easyrsa gen-crl` en el backend). | `ls -l` hoy; `vpn.go:RevokeCert` |
| En los logs de HAProxy, las conexiones de clientes de la máquina entran con origen `172.30.0.1` (gateway). | `docker logs` |

## Cambios propuestos, por prioridad

### V1 — HAProxy: resolver los nodos de forma dinámica (arregla P5-4)
`haproxy/haproxy.cfg`:
```
resolvers docker
    nameserver dns 127.0.0.11:53
    resolve_retries 3
    timeout resolve 1s
    timeout retry   1s
    hold valid 10s

backend openvpn_backend
    server node1 openvpn-node1:1194 check inter 5s fall 3 rise 2 resolvers docker init-addr libc,none maxconn 100
    (idem node2 y node3)
```
- Efecto: HAProxy arranca aunque un nodo no exista aún y re-resuelve cuando un nodo se recrea con otra IP. `maxconn 100` iguala `max-clients 100` de los nodos.
- Riesgo: bajo. Requiere recrear el contenedor `haproxy` (corte de los túneles activos).
- Prueba: recrear un nodo y comprobar que HAProxy lo vuelve a marcar `UP` sin reiniciarlo.

### V2 — Nodos: cortafuegos `INPUT` por defecto denegar
`openvpn-cluster/entrypoint.sh`, tras el bloque de FORWARD:
```
iptables -F INPUT
iptables -A INPUT -i lo -j ACCEPT
iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A INPUT -i eth0 -p tcp --dport 1194 -j ACCEPT
iptables -A INPUT -i tun+ -p icmp --icmp-type echo-request -j ACCEPT
iptables -P INPUT DROP
```
- Efecto: ni un cliente VPN (`tun+`) ni un contenedor de lab (`eth1+`) alcanzan servicios del propio nodo. Cierra P5-3.
- Riesgo: medio. Si el nodo necesitara otro puerto entrante (hoy no hay), dejaría de responder. El `HEALTHCHECK` usa `pgrep`, no la red.
- Prueba: cliente VPN → `172.20.N.2-4` y `10.8.x.1:22` filtrados; `10.8.x.1` responde ping; VPN y labs siguen funcionando.

### V3 — Nodos: endurecer TLS y cliente
`server-node{1,2,3}.conf` (los tres, iguales):
```
remote-cert-tls client
data-ciphers AES-256-GCM
tls-ciphersuites TLS_AES_256_GCM_SHA384
ecdh-curve secp384r1
```
- `remote-cert-tls client` evita que un certificado de servidor se use como cliente. Es el cambio con más valor de los cuatro.
- `data-ciphers` sustituye al `cipher` obsoleto (OpenVPN 2.6 en alpine 3.20).
- Riesgo: bajo, pero los clientes ya emitidos deben aceptar `AES-256-GCM` (lo negocian hoy). Probar con un perfil real antes de aplicarlo a los tres.

### V4 — CRL: asegurar permisos tras revocar (needs_validation)
Hoy `crl.pem` es `644`, pero tras `RevokeCert` no está medido. Opciones:
- **a)** En `vpn.go:RevokeCert`, `chmod 644` del `crl.pem` después de `gen-crl`. Es código del backend dentro de tu módulo.
- **b)** Primero medirlo: revocar un usuario de prueba y ejecutar `ls -l crl.pem` en un nodo. Si sigue en `644`, no hace falta cambio.
- Recomiendo **b)** antes de tocar nada.

### V5 — Límite de conexiones en HAProxy (con cautela)
```
stick-table type ip size 20k expire 30m store conn_rate(10s),conn_cur
tcp-request connection reject if { src_conn_cur gt 20 }
```
- **Cuidado:** en Docker Desktop todos los clientes salen con el mismo origen (`172.30.0.1`) y un límite por IP bloquearía a todos. En el servidor Linux el origen real suele conservarse, pero hay que confirmarlo. No lo aplico sin esa comprobación. Por la misma razón, `stick on src` puede fijar a todos al mismo nodo.

### V6 — Imagen del nodo (bajo)
- Fijar `alpine:3.20` por digest.
- Quitar `EXPOSE 1194/udp` (los nodos usan solo `tcp-server`).
- Revisar que `tmp_pki_build/` (raíz del repo, no rastreado) no contenga claves y quede en `.gitignore`.

## Orden recomendado

1. **V1** (resuelve el fallo operativo real) y **V4-b** (solo medir).
2. **V3**, probando con un perfil de cliente.
3. **V2** (más riesgo; probar en un nodo antes de los tres).
4. **V5** tras observar los orígenes reales en el servidor Linux.
5. **V6**.

Tras cada cambio: repetir la medición del punto 5 (un lab y un cliente VPN) para comprobar que no hay regresión y que el aislamiento sigue igual.

## Qué necesito de ti

- Aprobación explícita, ítem por ítem, para editar los archivos del módulo.
- Permiso para recrear el contenedor `haproxy` (V1) y los nodos (V2, V3). Cortan las sesiones VPN activas.
- Permiso para revocar un usuario de prueba (V4-b).
- Que alguien compruebe en el servidor Linux el origen de las conexiones que ve HAProxy (V5).

---

# Resultados de la aplicación (2026-12-09)

## Aplicado y verificado

| Ítem | Qué se hizo | Verificación |
|---|---|---|
| V1 | `haproxy/haproxy.cfg`: bloque `resolvers docker`, `resolvers docker init-addr libc,none maxconn 100` en los 3 servidores. `haproxy -c` valida la config. Contenedor `haproxy` recreado. | Un cliente VPN real conectó **por HAProxy**. Tras recrear los nodos 3, 2 y 1 en ese orden, node2 pasó de `172.30.0.4` a `.5` sin reiniciar HAProxy. Al parar node1, el cliente entró por node2 (la IP nueva). |
| V3 | `server-node{1,2,3}.conf`: `data-ciphers AES-256-GCM`, `remote-cert-tls client`, `tls-ciphersuites TLS_AES_256_GCM_SHA384`, `ecdh-curve secp384r1`. Nodos recreados. | El cliente negoció TLS 1.3 `TLS_AES_256_GCM_SHA384` y canal de datos `AES-256-GCM`. Los 3 nodos `healthy`. |

Nota: `ecdh-curve` solo afecta a TLS 1.2. En TLS 1.3 la clave efímera es X25519 (253 bits).
Efectos colaterales: la IP de HAProxy pasó de `172.30.0.11` a `172.30.0.7` al recrearlo (los nodos 2 y 3 también cambiaron de IP). Cualquier perfil o prueba con la IP fija `.11` debe usar el nombre de servicio o la IP nueva.

## V4 medido: el permiso del archivo `crl.pem` no es el problema, pero hay un fallo mayor

- Tras `easyrsa revoke` + `gen-crl` (los mismos comandos de `RevokeCert`), `crl.pem` queda en **`644`**. Legible. No hace falta el `chmod` de la opción a).
- **Sin embargo, la revocación no surte efecto en los nodos en marcha.** El cliente revocado volvió a conectar y los tres nodos registran `WARNING: Failed to stat CRL file, not reloading CRL`.
- **Causa:** `/etc/openvpn` es `drwxr-x--- root:root` (el `Dockerfile` hace `chmod 750 /etc/openvpn`). Tras `user nobody`, OpenVPN no puede recorrer `/etc/openvpn` y no relee el CRL. `su nobody -c "stat /etc/openvpn/pki/crl.pem"` → *Permission denied*. El CRL solo se carga al arrancar, como root.
- Esto confirma la hipótesis de `vpn-revoke-crl-unreadable-after-privdrop` por otra vía: el bloqueo es el directorio padre, no el modo del archivo.

## Hallazgo nuevo (H-V1): desactivar un usuario no revoca su VPN

`backend/internal/admin/admin.go:ToggleUser` hace `GetContext` sobre `ToggleResponse`, que no tiene tags `db`. El log del backend dice `missing destination name is_active in *admin.ToggleResponse`. Resultado:
- El `UPDATE users SET is_active = NOT is_active` **sí se ejecuta** (el usuario queda inactivo).
- La función devuelve un **500** antes de llegar a `go s.vpn.RevokeCert(...)`. **Nunca se revoca el certificado** al desactivar desde la API.
- Reproducido el 2026-12-09 con el usuario de prueba (PATCH `toggle-active` → 500; el CRL no cambió).

## Cambios propuestos (no aplicados, esperan tu aprobación)

| # | Cambio | Archivo |
|---|---|---|
| V7 | `chmod 751 /etc/openvpn` en vez de `750` (los demás pueden recorrer, no listar). Requiere reconstruir la imagen y recrear los 3 nodos. | `openvpn-cluster/Dockerfile` |
| V8 | Añadir `db:"id"` y `db:"is_active"` a `ToggleResponse` para que la revocación se ejecute. | `backend/internal/admin/admin.go` |

Ambos son necesarios: sin V8 no se pide la revocación, y sin V7 los nodos no la leen. Prueba tras aplicarlos: desactivar el usuario de prueba y comprobar que un cliente con su certificado no conecta, y que un cliente ya conectado cae (hoy no cae: falta `disconnect` o reinicio de la sesión).

## Estado de la prueba

- Usuario de prueba: **inactivo y con certificado revocado** en la PKI (queda así).
- Cliente VPN de prueba: contenedor eliminado.
- Sin cambios en el repo fuera de `haproxy.cfg` y los tres `server-node*.conf`.

---

# V7 y V8 aplicados (2026-12-09)

| Ítem | Cambio | Verificación |
|---|---|---|
| V7 | `openvpn-cluster/Dockerfile`: `chmod 751 /etc/openvpn`. Imagen reconstruida y 3 nodos recreados (`drwxr-x--x`). | Los nodos relevan el CRL: ya no aparece `Failed to stat CRL file`. |
| V8 | `backend/internal/admin/admin.go`: tags `db:"id"` y `db:"is_active"` en `ToggleResponse`. Backend reconstruido y recreado. | `PATCH /api/admin/users/{id}/toggle-active` devuelve **200** `{"is_active":false}` (antes 500). |

**Prueba de punta a punta con un usuario nuevo:**
1. Cliente con su perfil conecta por HAProxy (TLS 1.3, AES-256-GCM): OK.
2. Se desactiva por la API: 200; `crl.pem` pasa a 759 bytes en los 3 nodos, modo 644.
3. Reconexión con ese certificado: **rechazada**. `VERIFY ERROR: depth=0, error=certificate revoked`, `Sent fatal SSL alert: certificate revoked`.

**Pendiente (V9):** un túnel que ya estaba conectado **sigue activo** tras revocar (el ping al servidor VPN respondió). OpenVPN solo comprueba el CRL al negociar. La revocación impide reconectar, no expulsa la sesión viva (hasta `keepalive`/renegociación TLS, 1 h por defecto). Propuesta: tras `RevokeCert`, que el backend corte las sesiones de ese usuario (p. ej. `kill <CN>` por la interfaz de gestión de OpenVPN o reinicio del cliente) y revoque su `LAB_ACL`. Hoy los labs del usuario también quedan en pie al desactivarlo.

Usuarios de prueba (2): ambos inactivos, con certificado revocado. Cliente VPN de prueba eliminado.

---

# V9 aplicado (2026-12-09): desactivar un usuario corta su túnel

| Archivo | Cambio |
|---|---|
| `openvpn-cluster/config/server-node{1,2,3}.conf` | `management 127.0.0.1 7505`: solo en el loopback del propio nodo; no lo alcanzan clientes VPN ni labs. OpenVPN avisa de que no lleva contraseña; el riesgo es solo para quien ya tenga `docker exec` en el nodo. |
| `backend/internal/vpn/vpn.go` | `KillSessions`: tras `gen-crl`, envía `kill <CN>` a cada nodo por `docker exec … nc 127.0.0.1 7505`. `validCN` solo admite caracteres de UUID, para no inyectar comandos de gestión. `RevokeCert` lo llama al final. |
| `backend/internal/vpn/vpn_kill_test.go` | Prueba unitaria de `validCN` (pasa). |

**Prueba de punta a punta (usuario nuevo):** conectado y con ping al servidor VPN → `PATCH toggle-active` = 200 → 12 s después el ping falla y el cliente recibe `Connection reset` al intentar reconectar (certificado revocado).

**No cubierto:** los contenedores de lab del usuario desactivado siguen en marcha hasta su caducidad normal; sin túnel ni `LAB_ACL` no son alcanzables, pero consumen recursos. Si se quiere, `ToggleUser` debería llamar también a la parada de sus labs.

---

# V2 aplicado (2026-12-09): `INPUT` en denegar por defecto en los nodos

`openvpn-cluster/entrypoint.sh` ahora fija: aceptar `lo`, `ESTABLISHED,RELATED`, `eth0 tcp/1194` e `icmp echo-request` desde `tun+`; política `INPUT DROP`. Imagen reconstruida y 3 nodos recreados (`-P INPUT DROP` en los tres, `healthy`).

Se probó primero en vivo en el nodo 1 y luego, ya persistido, en los tres a través de HAProxy:

| Comprobación (cliente VPN) | Resultado |
|---|---|
| Conexión por HAProxy | OK |
| Ping al servidor VPN (`10.8.N.1`) | OK |
| TCP `10.8.N.1:1194` desde el túnel | **bloqueado** (antes lo aceptaba: OpenVPN escucha en `0.0.0.0`) |
| TCP `172.20.N.2:1194` (el nodo en la red del lab) | **bloqueado** |
| Lab propio (`172.20.2.5:80`) | OK |
| `LAB_ACL` tras parar el lab y desactivar al usuario | vacía en los 3 nodos |
| Gestión de OpenVPN en `127.0.0.1:7505` (backend) | sigue funcionando (`lo` aceptado) |

Cierra P5-3. Usuario de prueba desactivado y revocado; cliente VPN de prueba eliminado; ningún lab en marcha.
