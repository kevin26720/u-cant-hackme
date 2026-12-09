# HARDENING-PLAN — plan de implementación

Parte de: `run-1`, `run-2` (estático + sandbox) y `SCAN-RESULTS.md` (nmap, ZAP, punto 5). Es un **plan**: no se ha cambiado ningún archivo del proyecto.

## Reglas del plan

- `openvpn-cluster/` y `haproxy/` son de Kevin. Los ítems marcados **[K]** son propuestas; no se aplican sin su aprobación explícita.
- Ítems marcados **[OWNER]** son cambios o comprobaciones en el servidor Linux, no en el repo.
- Un PR por fase, con su prueba de regresión. Sin commits hasta que se pida.
- Orden: lo que cierra exposición real primero, luego lo que es barato, luego lo que necesita diseño.

## Estado de los datos de entrada

- Estático: 16 confirmados (6 medium, 10 low), 5 en `needs_validation`, 1 rechazado. Ninguno critical/high.
- ZAP activo: **no se exportó informe formal** (el controlador se detuvo por memoria al 55 %; 0 High, 7 Medium, 10 Low, 5 Info, sin alertas nuevas respecto al pasivo). Antes de cerrar la Fase 5 hay que exportar o repetir. No bloquea las Fases 0 a 4.
- Medición hecha en Docker Desktop, no en el servidor. Eso condiciona las Fases 0 y 1.

---

## Fase 0 — Despliegue y red (sin código de aplicación)

| # | Acción | Cierra | Dueño | Verificación |
|---|---|---|---|---|
| 0.1 | Desplegar siempre con `-f docker-compose.yml -f docker-compose.server.yml`. Dejarlo en el README y en el script de arranque. | N1, parte de `roundTrip-unauthenticated-broker-verdict` | Equipo | `nmap` desde `app_network`: 5432, 5672, 9000 filtrados (ya medido) |
| 0.2 | Regla `INPUT` del host: `172.20.0.0/16 -j DROP` persistente (reglas guardadas, no manual). Comprobar `iptables -S INPUT` en el servidor. | `lab-internal-network-gateway-host-reachable` | [OWNER] | Desde un lab: `172.20.N.1` da timeout, no RST |
| 0.3 | HAProxy con backends en `DOWN`: añadir `resolvers docker` (127.0.0.11) y `init-addr none` / `server-template`, o reiniciarlo tras recrear nodos. Comprobar primero con `docker restart cibersistema-haproxy-lb`. | Fallo operativo P5-4 | **[K]** | `show stat`: 3 backends UP; cliente VPN conecta por `:1194` |
| 0.4 | Reglas `INPUT` en los nodos para `tun+`: aceptar solo establecido/relacionado y DROP del resto. | P5-3 | **[K]** | Cliente VPN a `172.20.N.2-4` filtrado |
| 0.5 | Confirmar `crl.pem` legible por el usuario del nodo tras `gen-crl`; si no, `chmod 644` en el flujo de revocación. | `vpn-revoke-crl-unreadable-after-privdrop` (needs_validation) | **[K]** + [OWNER] | `ls -l` del CRL tras revocar un usuario; el cliente revocado no conecta |
| 0.6 | RabbitMQ 15672: confirmar que `guest/guest` está deshabilitado y las credenciales vienen de `.env`; desactivar el plugin de gestión si no se usa. | N7 | Equipo | Login por defecto rechazado |
| 0.7 | Sembrar `labs_data` en el despliegue (paso del compose o del script) o fallar con mensaje claro. | P5-6 | Equipo | `POST /api/labs/start` funciona en un volumen nuevo |
| 0.8 | Logto 3001/3002: limitar la consola de administración a loopback/VPN de admin; que solo 3001 sea alcanzable por el backend. | N2 | Equipo | nmap desde `app_network` sin 3002 |

## Fase 1 — Autenticación y cuentas (medium, prioridad alta)

| # | Cambio | Hallazgo | Prueba |
|---|---|---|---|
| 1.1 | Bootstrap admin: promover solo si la fila fue creada por el propio bootstrap o está verificada; nunca por coincidencia de email preexistente. Registro con `ADMIN_EMAIL` rechazado. | `bootstrap-admin-promotes-preexisting-email-row` | Registrar `ADMIN_EMAIL` antes del bootstrap y reiniciar: no hay rol admin |
| 1.2 | Auto-link en `provision`: exigir email verificado por Logto antes de enlazar una fila con `logto_id` NULL. | `provision-links-unverified-register-email-to-unlinked-row` | Registro con email de una fila heredada: no hereda rol |
| 1.3 | Limitador de login por (identificador + IP) además del global, con bloqueo creciente; no bloquear al dueño de la cuenta por intentos ajenos. | `login-limiter-keyed-only-on-identifier` | 11 intentos desde otra IP no bloquean al usuario real |
| 1.4 | Limitador de registro: tomar la IP cliente de `X-Forwarded-For` solo del proxy de confianza, no `host:port`. | `register-limiter-keyed-on-proxy-remoteaddr-hostport` | 30 peticiones rotando puertos sí reciben 429 |
| 1.5 | CSRF de login/registro: exigir `Content-Type: application/json` y comprobar `Origin`/`Sec-Fetch-Site`. | `login-csrf-text-plain-json` | POST `text/plain` cross-site: 415/403 |
| 1.6 | `sanitizeRedirect`: aceptar solo `^/[^/\\]` sin tabulaciones ni control; resolver con `new URL` y comparar origen. | `sanitizeRedirect:backslash-open-redirect` | `/\host`, `/\t/host`, `//host` rechazados |
| 1.7 | **[OWNER]** Consultar `users` con `logto_id IS NULL` y rol elevado. Si hay filas, 1.2 sube a high y se hace primero. | Nota del verificador | Resultado de la consulta |

## Fase 2 — Abuso de recursos (medium)

| # | Cambio | Hallazgo | Prueba |
|---|---|---|---|
| 2.1 | `GetLogs`: tope de `tail` (p. ej. 1000) y lectura con `io.LimitReader`. | `docker.go:GetLogs:unbounded-tail-readall` | `tail=99999999` devuelve el máximo y memoria acotada |
| 2.2 | Presupuesto de gasto LLM por usuario (no por socket) y tope de sockets concurrentes por usuario. | `ws.go:onPromptConnect:llm-spend-limit...` | Varios sockets del mismo usuario comparten límite |
| 2.3 | Subidas community: `memory_limit` obligatorio, mínimo y máximo, y tope de CPU y PIDs. Rechazar 0. | `community-memory-limit-unvalidated` | Subir con `0` falla en validación |
| 2.4 | `startMu` global: pasar a bloqueo por usuario/plantilla; construir imágenes fuera del candado. | `StartLab:global-startMu-held-across-image-build` | Un build lento no bloquea otros arranques |
| 2.5 | Inferencia de metadatos community dentro de la cuota del uploader. | `review/community.go:metadata:uncounted-llm-inference` | El contador sube con cada inferencia |
| 2.6 | Rutas con ID en el path: validar UUID y devolver 400, no 500. ZAP provocó `SQLSTATE 22P02` (UUID inválido) y `22021` (bytes NUL). | Observado en ZAP, low | `GET /api/…/not-a-uuid` → 400 |

## Fase 3 — Pipeline de retos community

| # | Cambio | Hallazgo | Prueba |
|---|---|---|---|
| 3.1 | `scanner.parseDockerfile`: ignorar `ctf.slug`, `flag_hash` y `points` salidos del LLM; asignarlos el servidor. Rechazar si el slug ya existe. | `llm-dockerfile-ctf-slug-label-overwrites-existing-template` | Subida con slug de plantilla existente no la sobrescribe |
| 3.2 | Allowlist de imágenes base: normalizar el Dockerfile antes de validar (directiva `escape`), bloquear `COPY --from=<imagen externa>` y exigir digest. | `checkDockerfile:build-input-allowlist-bypass` | Casos del run-2 rechazados |
| 3.3 | Bloquear `ADD <URL>` y `RUN curl/wget` hacia rangos privados en el build; construir con red restringida (`--network=none` cuando sea posible). | `BuildImage:add-remote-url-daemon-ssrf` (needs_validation) | Build con `ADD http://rabbitmq:15672/` falla |
| 3.4 | El veredicto de RabbitMQ no es autoridad de publicación: firmar el mensaje (HMAC) o validar contra el estado en BD. Usuario de broker con permisos mínimos. | `roundTrip-unauthenticated-broker-verdict` | Mensaje `verdict` sin firma ignorado |

## Fase 4 — Lógica de juego (low)

| # | Cambio | Hallazgo |
|---|---|---|
| 4.1 | KotH `accrue`/`claim`/`release`: una sola transacción con `SELECT … FOR UPDATE` y marca de último cálculo. | `koth.accrue/non-atomic-interval-award` |
| 4.2 | KotH `claim`: exigir prueba de control de la máquina (flag o token de la arena). | `koth/claim-without-control-proof` |
| 4.3 | ACL de VPN: reconciliar `LAB_ACL` con los contenedores vivos al arrancar y al hacer join; eliminar leases cuyo contenedor ya no existe. **[K]** si toca los nodos. | `SyncACL…`, `findSharedRuntime…` |

## Fase 5 — Cabeceras y exposición del frontend (ZAP)

| # | Cambio | Alerta |
|---|---|---|
| 5.1 | `Content-Security-Policy` (empezar en `Report-Only`, luego forzar). | CSP no definida |
| 5.2 | `frame-ancestors 'none'` y `X-Frame-Options: DENY`. | Anticlickjacking |
| 5.3 | `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`. | Low |
| 5.4 | `poweredByHeader: false` en `next.config`. | `X-Powered-By` |
| 5.5 | `/api/docs-json`: deshabilitar o proteger en producción. | Detalle de errores |
| 5.6 | Revisar la caché `s-maxage=31536000` de la portada si hay contenido por usuario. | N5 |

Verificación: repetir ZAP (pasivo y activo con el informe exportado) y comprobar que los Medium de cabeceras desaparecen.

---

## Orden de ejecución propuesto

1. **Fase 0** (0.1, 0.2, 0.6, 0.7 y 1.7 de inmediato; 0.3, 0.4, 0.5 cuando Kevin apruebe).
2. **Fase 1**, empezando por 1.1 y 1.2.
3. **Fase 5**: es barata y de bajo riesgo.
4. **Fase 2** y **Fase 3** (3.3 y 3.4 tras decidir el diseño).
5. **Fase 4**.
6. Repetir nmap y ZAP completos, con informe exportado, y actualizar `SCAN-RESULTS.md`.

## Criterio de cierre

- Cada ítem con prueba automatizada o medición registrada.
- 0 confirmados medium abiertos; los low abiertos con justificación.
- `needs_validation` resueltos o aceptados por escrito por el dueño.
- nmap y ZAP repetidos sobre el stack con el override, sin regresiones.

## Decisiones que necesito de ti

1. ¿Los ítems **[K]** (0.3, 0.4, 0.5, 4.3) se los pasamos a Kevin como lista, o los aplico cuando los apruebe uno a uno?
2. ¿Hay filas `users` con `logto_id` NULL en el servidor? Cambia la prioridad de 1.2.
3. ¿Empiezo por la Fase 0 + 1 en una rama nueva (`hardening/…`)?

## Lo que este plan no cubre

- Cobertura estática parcial: run-2 no buscó clases nuevas.
- Dependencias no observadas: Logto real, daemon Docker/BuildKit, RabbitMQ real, easyrsa/OpenVPN.
- Medición en el servidor Linux (P5-2 y reglas de `INPUT`).
