# Resultados de las pruebas del módulo VPN

Entorno: Docker local. Código: commit `c38f97b`. Salidas completas en `resultados/c38f97b/`.

## Corrida del 27/12/2026

| Tipo | Prueba | Resultado |
|---|---|---|
| Unitarias | paquetes `internal/vpn` e `internal/admin` | Correctas |
| Integración | isolation-revocation | 13/13 |
| Integración | revoke-api | 12/12 |
| Integración | disable-stops-lab | 6/6 |
| Integración | lab-access | 6/6 |
| Integración | multilab | 7/7 |
| Integración | admin-sessions | 15/15 |
| Integración | session-visibility | 10/10 |
| Conexión | reconnect | Sin fallos: caída de nodo 39,4 a 44,7 s; corte de 60 s, 0,2 a 0,3 s |
| Conexión | alt-remote | 7/7 |
| Conexión | persistence | 4/4. La IP se conserva al reconectar (3/3) y **cambia al reiniciar el nodo** |
| Conexión | internet | 6/6 |
| Conexión | splittunnel | 10/10 |
| Disponibilidad | availability | Recuperaciones entre 3,0 y 44,5 s (límite 60 s) |
| Disponibilidad | components | 8/8 |
| Disponibilidad | fault-isolation | 10/10 |
| Disponibilidad | haproxy-hang | 8/8 comprobaciones, pero **no cumple los 60 s**: 62,3 s (cliente nuevo) y 184,4 s (conectado). Limitación aceptada |
| Disponibilidad | iface-order | 4/4 |
| Seguridad | security | 44/44 |
| Seguridad | secrets | 20/20 |
| Seguridad | capture | 6/6 |
| Seguridad | capture-lab | 7/7 |
| Seguridad | node-pki | 18/18 |

## Carga (corridas anteriores, no repetidas)

| Prueba | Resultado | Fecha | Salida registrada en el commit |
|---|---|---|---|
| load | 10, 25 y 50 túneles, todos establecidos | 15/12/2026 | `16dada6` |
| load-100 | 100/100 túneles | 17/12/2026 | `817bd57` |
| load-fault | 6/6 | 17/12/2026 | `e5ebc09` |
| lab-rtt | 5/5 | 15/12/2026 (00:17) | `16dada6` |
| origin-limit | 5/5 | 14/12/2026 | `16dada6` |

## Notas

- Diez pruebas (isolation-revocation, revoke-api, lab-access, multilab, admin-sessions, reconnect, alt-remote, availability, security y secrets) se ejecutaron por la tarde, antes de registrar el commit `c38f97b` y antes de reconstruir las imágenes de los nodos.
- `internet` se repitió: en el primer intento el cliente no resolvía nombres y no llegó a evaluar.
- `capture-lab` se repitió con un reto que devuelve HTML: con el reto por defecto el control L0 falló (6/7).
