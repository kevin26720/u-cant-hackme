# Resultados crudos de las pruebas del módulo VPN


> Salidas históricas, anteriores a la corrida vigente (`../c38f97b/`). Las corridas nuevas de un script suelto escriben en la carpeta superior.
Salida cruda (texto) de cada script de `scripts/vpn-tests/`; es el destino por defecto de `OUT`. Solo están las ejecuciones válidas; las descartadas y sus motivos están en `Documentacion-VPN/08-Historico/anexos-pruebas/datos-crudos/`. Informe consolidado: `Documentacion-VPN/06-Pruebas/INFORME-CONSOLIDADO-PRUEBAS-VPN.md`. Se revisó que no contienen claves, tokens ni contraseñas.

| Script | Salida |
|---|---|
| `vpn-reconnect-test.sh` | `salida-cruda-reconexion.txt` |
| `vpn-load-test.sh` | `salida-cruda-carga.txt` (13/12), `salida-cruda-carga-tras-endurecimiento.txt` (15/12) |
| `vpn-load-100-test.sh` | `salida-cruda-carga-100.txt` (13/12), `salida-cruda-carga-100-tras-endurecimiento.txt` (15/12) |
| `vpn-isolation-revocation-test.sh` | `salida-cruda-integracion-aislamiento.txt` (+ `-mutacion`, `-mutacion-t4`) |
| `vpn-security-test.sh` | `salida-cruda-seguridad-tunel.txt` (ejecución del 14/12/2026, 44/44, tras el endurecimiento) |
| `vpn-splittunnel-test.sh` | `salida-cruda-splittunnel.txt`, `salida-cruda-splittunnel-tras-endurecimiento.txt` |
| `vpn-persistence-test.sh` | `salida-cruda-persistencia.txt` |
| `vpn-availability-test.sh` | `salida-cruda-disponibilidad-ronda1-1rep.txt`, `-ronda3-c1b-sin-medir.txt`, `-ronda4-c2-backoff.txt`, `-mitigacion-connect-retry.txt`, `-c2-perfil-con-connect-retry.txt` (perfil de producción, 14/12/2026) |
| `vpn-capture-test.sh` | `salida-cruda-captura-trafico.txt` |
| `vpn-origin-limit-test.sh` | `salida-cruda-limite-por-origen.txt` (+ `-mutacion-sin-limite`) |
| `vpn-session-visibility-test.sh` | `salida-cruda-visibilidad-sesiones.txt` (+ `-mutacion-umbral-3s`) |
| `vpn-disable-stops-lab-test.sh` | `salida-cruda-desactivar-detiene-labs.txt` (6/6; el contenedor del usuario desactivado desaparece en 3 s, el de otro usuario sigue) |
| `vpn-admin-sessions-test.sh` | `salida-cruda-sesiones-admin.txt` (15/15; `GET /admin/vpn/sessions` con 3 túneles reales, 17/12/2026) |
| `vpn-components-test.sh` | `salida-cruda-componentes-backend-pki.txt` (+ `-mutacion-script-anterior`) |
| `vpn-internet-test.sh` | `salida-cruda-salida-internet.txt` (+ `-mutacion-tunel-completo`) |
| `vpn-lab-rtt-test.sh` | `salida-cruda-rtt-laboratorio.txt` (+ `-1a-ejecucion-sin-verificar-carga`, que no comprobaba que la carga circulara) |
| `vpn-alt-remote-test.sh` | `salida-cruda-remote-alterno.txt`, `salida-cruda-remote-alterno-nombres-de-contenedor.txt` (topología de nombres, que reproduce el artefacto del tiempo de espera de TCP) |
| `vpn-fault-isolation-test.sh` | `salida-cruda-fallos-aislados.txt` (+ `-mutacion-haproxy`) |
| `vpn-secrets-test.sh` | `salida-cruda-secretos.txt`, `salida-cruda-secretos-mutacion.txt` (MUTATE=1; contenedor con la PKI completa, debe fallar S4b) |
| `vpn-node-pki-test.sh` | `salida-cruda-pki-por-nodo-alpine320.txt` (18/18, imagen de despliegue Alpine 3.20.10), `salida-cruda-pki-por-nodo.txt` (16/18: primera ejecución con la imagen local Alpine 3.24, donde fallaban N0d y N0e por la versión de easy-rsa; ver consolidado §6.1), `salida-cruda-pki-por-nodo-mutacion.txt` (sin copiar la CRL: el revocado vuelve a entrar) |
| `vpn-lab-access-test.sh` | `salida-cruda-acceso-laboratorio.txt` (kill -9), `salida-cruda-acceso-laboratorio-salto-de-nodo.txt` (JUMP=1), y tras la PKI por nodo y las imagenes reconstruidas: `salida-cruda-acceso-laboratorio-tras-pki-por-nodo.txt`, `salida-cruda-acceso-laboratorio-salto-de-nodo-tras-pki-por-nodo.txt` |
| `vpn-revoke-api-test.sh` | `salida-cruda-revocacion-api.txt` (12/12; necesita `LAB_ADMIN_USER` y `LAB_ADMIN_PASS` en el entorno) |
| `vpn-iface-order-test.sh` | `salida-cruda-orden-interfaces-sin-correccion.txt` (reproduce el fallo: 3 de 10 reinicios), `salida-cruda-orden-interfaces.txt` (con la correccion), `salida-cruda-orden-interfaces-mutacion.txt` (entrypoint anterior: falla) |
| (16/12/2026, tras la PKI por nodo y la correccion del orden de interfaces) | `salida-cruda-reconexion-tras-pki-por-nodo.txt`, `salida-cruda-carga-100-tras-pki-por-nodo.txt` |
| (16/12/2026, con la imagen de despliegue: Alpine 3.20.10, OpenVPN 2.6.20) | `salida-cruda-*-alpine320.txt`: componentes, PKI por nodo, seguridad, aislamiento, secretos, orden de interfaces, revocacion por la API, acceso a laboratorio (y salto de nodo), reconexion y carga de 100 tuneles (17/12/2026) |
| `vpn-haproxy-hang-test.sh` | `salida-cruda-haproxy-colgado.txt` (8/8; con HAProxy colgado: 183 s conectado y 63 s nuevo) |
| `vpn-multilab-test.sh` | `salida-cruda-laboratorios-simultaneos.txt` (7/7), `salida-cruda-laboratorios-simultaneos-mutacion.txt` (MUTATE=1: ACL abierta, M2 falla) |
| `vpn-load-fault-test.sh` | `salida-cruda-caida-nodo-bajo-carga.txt` (6/6; 100 tuneles, nodo caido: 19 a 21 s) |
