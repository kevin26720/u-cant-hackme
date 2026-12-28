# Resultados de las pruebas del módulo VPN

Entorno: Docker local. Código: commit `c38f97b`. Salidas completas en `resultados/c38f97b/`.

## Corrida del 27/12/2026

Local: Docker Desktop, commit `c38f97b`. Servidor de la FIS: código de `2d40a9c` ya desplegado, las pruebas en serie sin usuarios conectados.

| Tipo | Prueba | Local | Servidor |
|---|---|---|---|
| Unitarias | paquetes `internal/vpn` e `internal/admin` | Correctas | No se ejecutan |
| Integración | isolation-revocation | 13/13 | 13/13 |
| Integración | revoke-api | 12/12 | 12/12 |
| Integración | disable-stops-lab | 6/6 | 6/6 |
| Integración | lab-access | 6/6 | 6/6 |
| Integración | multilab | 7/7 | 7/7 |
| Integración | admin-sessions | 15/15 | 15/15 |
| Integración | session-visibility | 10/10 | 10/10 |
| Integración | crl-renewal (añadida después) | 9/9 | 9/9 |
| Conexión | reconnect (caída de nodo) | 39,4 a 44,7 s | 44,3 a 44,5 s |
| Conexión | alt-remote | 7/7 | 7/7 |
| Conexión | persistence | 4/4 | 4/4 |
| Conexión | internet | 6/6 | 6/6 |
| Conexión | splittunnel | 10/10 | 10/10 |
| Disponibilidad | availability (dos nodos caídos) | 41,0 y 44,5 s | 44,3 y 42,8 s |
| Disponibilidad | components | 8/8 | 8/8 |
| Disponibilidad | fault-isolation | 10/10 | 10/10 |
| Disponibilidad | haproxy-hang, cliente nuevo y conectado | 62,3 y 184,4 s | 62,6 y 181,9 s |
| Disponibilidad | iface-order | 4/4 | 4/4 |
| Seguridad | security | 44/44 | 44/44 |
| Seguridad | secrets | 20/20 | 20/20 |
| Seguridad | capture | 6/6 | 6/6 |
| Seguridad | capture-lab | 7/7 | 7/7 |
| Seguridad | node-pki | 18/18 | 18/18 |
| Carga | load (hasta 50 túneles) | Todos establecidos (15/12) | 50/50 |
| Carga | load-100 (30 min) | 100/100 (17/12) | 100/100 |
| Carga | load-fault | 6/6 (17/12) | 6/6 |
| Carga | lab-rtt | 5/5 (15/12) | 5/5 |
| Carga | origin-limit | 5/5 (14/12) | 5/5 |

**No cumple:** con HAProxy colgado se superan los 60 s en los dos entornos. La dirección de túnel cambia al reiniciar el nodo.

Las cargas en local son corridas anteriores (commits `16dada6`, `817bd57` y `e5ebc09`). Las salidas del servidor no se versionan.

## Notas

- Diez pruebas (isolation-revocation, revoke-api, lab-access, multilab, admin-sessions, reconnect, alt-remote, availability, security y secrets) se ejecutaron por la tarde, antes de registrar el commit `c38f97b` y antes de reconstruir las imágenes de los nodos.
- `internet` se repitió: en el primer intento el cliente no resolvía nombres y no llegó a evaluar.
- `capture-lab` se repitió con un reto que devuelve HTML: con el reto por defecto el control L0 falló (6/7).
- En el servidor, `node-pki` y `components` se repitieron desde una copia con permiso de ejecución: `init-pki.sh` no lo tenía en el repositorio y la prueba fallaba con código 126 (corregido después de la corrida).
