# Estado de tareas y controles (infraestructura Docker)

Para trasladar a la checklist de hardening y a la lista de tareas del proyecto (no están en el
repositorio). Numeración tomada del plan de trabajo; los títulos de los controles los confirmó el
responsable en la Fase 7.

## Tareas

| Tarea | Tema | Estado | Dónde |
|---|---|---|---|
| 2 | Políticas de aislamiento | Hecha | `ISOLATION_POLICY.md` |
| 4 | Hardening de contenedores de retos | Hecha | Fase 2, `HARDENING_MATRIX.md` |
| 7 | Multi-stage builds donde hay compilación | Hecha donde hay compilación real: rce-chain-final y ssrf-internal-probe (TypeScript). sql-injection pasa de un falso multi-stage a una etapa (su "builder" solo creaba la base de datos); priv-escalation conserva el suyo | Fase 7, `HARDENING_MATRIX.md` |
| 12, 13 | Flag aleatoria por contenedor | Hecha para los 28 retos de contenedor del repositorio (15 en la Fase 3, 13 en la Fase 7 al arreglarlos); los 4 retos subidos siguen estáticos; retos de descarga no aplican | Fases 3 y 7, `DYNAMIC_FLAGS.md` |
| — | Retos rotos (14) | Arreglados a mano en la Fase 7 (decisión del responsable: no regenerar con DeepSeek) | Fase 7, `TEST_REPORT.md` |
| 16 | Imágenes base permitidas en el review-worker | Hecha | Fase 5, `BASE_IMAGES.md` |
| 17 | Pruebas con Docker simulado / integración | Hecha | Fases 1 y 6, `TEST_REPORT.md` |
| 18 | Pruebas de carga | Hecha: arranques simultáneos de retos dedicados (5–40) y muchos jugadores en un reto compartido (10–200); estimación para el servidor de 32 GB | Fases 6 y 7, `TEST_REPORT.md` (LOAD, LOAD-SHARED), `CAPACITY.md` |
| 19 | Review-worker agéntico | Eliminada (decisión del responsable) | — |
| 8A | Retos compartidos con muchos jugadores (F4) | Hecha: cola de escucha 5 → 128 en los 16 retos Python de solo lectura, con un solo hilo. `ThreadingHTTPServer` se midió y se descartó (decisión del responsable tras el experimento) | Fase 8, `TEST_REPORT.md` 8.1, `CAPACITY.md` 4.1 |
| 8F (datos) | Dificultad de jwt-bypass | Hecha: medium, web, 250 puntos (retroactivo en el ranking). El resto del árbol se reordena en 8F (frontend) | Fase 8, `TEST_REPORT.md` 8.2 |
| 8B | MinIO como almacén único de retos | Hecha: todos los retos en MinIO, `/labs` del backend es el volumen `labs_data` (caché regenerada al arrancar); `publish-labs` y `check-orphans`; huérfano borrado | Fase 8, `TEST_REPORT.md` 8.3, `SERVER_DEPLOYMENT.md` |
| 8C | Deshabilitar y eliminar retos (admin) | Hecha: deshabilitar persiste tras reiniciar; borrado lógico que para instancias, borra ficheros y conserva los puntos; auditoría; listado de admin con los deshabilitados | Fase 8, `TEST_REPORT.md` 8.4, `SERVER_DEPLOYMENT.md` |
| 8D | Subida de retos por la comunidad (backend) | Hecha: requisito configurable (300 puntos o 3 resueltos), límites por usuario, topes de recursos y puntos, autor por nickname, publicación inmediata; el autor no puntúa su reto; F5 (emails en el ranking) arreglado; F6 (emails en el feed) arreglado en 8E | Fase 8, `TEST_REPORT.md` 8.5, `SERVER_DEPLOYMENT.md` |
| 8E | Frontend: pestaña Comunidad, subida para usuarios y acciones del admin | Hecha: selector oficiales/comunidad en `/mapa` con tarjetas, autor, búsqueda y la misma ficha del reto; formulario de subida común (admin/comunidad) que muestra el motivo si no se cumple el requisito; pestaña "retos" del admin con deshabilitar/habilitar/eliminar; una sola flag por reto; antigua página `/templates` eliminada (su interruptor compartido pasa a "retos"); Swagger regenerado; F6 (emails en el feed) arreglado | Fase 8, `TEST_REPORT.md` 8.6, `SERVER_DEPLOYMENT.md` |
| 8F | Árbol ordenado por dificultad, con nivel y puntos reales | Hecha: se reasigna el contenido entre las posiciones trazadas (sin mover posiciones ni trazos) y se añaden 7 nodos (52 en total); ningún reto es más fácil que sus prerrequisitos (antes había 4 casos); nivel, puntos y duración reales de la plantilla en el panel, la grilla, el filtro y la ficha; priv-escalation queda fuera del árbol | Fase 8, `TEST_REPORT.md` 8.7, `SERVER_DEPLOYMENT.md` |
| 8G | Pistas y soluciones | Hecha: los 32 retos de contenedor con `HINTS.json` + SOLUTION.md en español y guía para los 25 del árbol; el escáner y la subida las cargan; pistas reveladas en orden con penalización `round(P × (1 − 0,7 × k/N))` guardada al acreditar (ranking, cofres e historial la usan; envíos antiguos intactos); la guía solo tras resolver (o admin/autor); ni pistas ni guía en ningún listado; nunca dentro de la imagen del reto; obligatorias para la comunidad; bloque "Pistas (k/N)" y "Solución" en la ficha del reto | Fase 8, `TEST_REPORT.md` 8.8, `SERVER_DEPLOYMENT.md` |
| 8H | Progreso real del árbol | Backend hecho: estructura del árbol en `skilltree.json` (generado desde el frontend, comprobado por jest); regla admin → raíz → prerrequisito resuelto → cofre → comunidad → fácil fuera del árbol → ya resuelto; 403 al arrancar, descargar, revelar pista o enviar flag de un reto bloqueado; `solved`/`solved_at` en los desbloqueos. Frontend: estado real de cada nodo, sin contadores inventados, tarjetas por rama con progreso y puntos reales, misma barra de búsqueda en comunidad, cabecera fija, menú de usuario siempre encima, dirección del reto con su puerto | Fase 8, `TEST_REPORT.md` 8.9 y 8.10, `SERVER_DEPLOYMENT.md` |
| 9A | Cofres a 0 (F7), cupo de retos de la comunidad, "mis retos" y ajuste de la cuenta (backend) | Hecha: usuarios nuevos con 0 créditos y primer cofre a los 200 puntos (F7 arreglado); máximo 5 retos por usuario (en revisión + publicados + deshabilitados), comprobado en la puerta y en la transacción; `GET /labs/community/mine`; `DELETE /labs/community/{id}` solo para el autor (borrado lógico, conserva los puntos, auditoría `community.delete`); `users.reduce_motion` y `PATCH /auth/me/settings`. La parte de interfaz (9B "mis retos" y ajustes, 9C escala) se documenta aparte, en `docs/frontend/README.md` | Fase 9, `TEST_REPORT.md` 9.1, `SERVER_DEPLOYMENT.md`, `docs/frontend/TEST_REPORT.md` |

## Controles de la checklist

| Control | Tema | Estado | Notas |
|---|---|---|---|
| 1.3 | Privilegios mínimos en contenedores de retos | Aplicado | `cap_drop ALL` + allowlist; excepciones declaradas (priv-escalation) |
| 2.1 | Límites de recursos | Aplicado | CPU/memoria/PIDs, sin swap extra; servicios con límites medidos |
| 3.1 | `icc` | Eliminado (decisión del responsable) | Las redes de lab son `internal` y separadas |
| 3.2 | Segmentación de redes | Aplicado, con dos hallazgos | `data_network` / `docker_control`; en local el motor no aísla redes no internas (se resuelve con el override del servidor); el host es alcanzable desde los labs por el gateway: se resuelve solo con la regla de firewall del servidor (decisión de la Fase 7; sin cambios en `docker.CreateNetwork`) |
| 4.1–4.3 | `no-new-privileges`, rootfs de solo lectura, tmpfs | Aplicado | Retos: `standard`/`strict`; servicios: todos salvo Logto (solo lectura no aplicable) |
| — | `userns-remap` | Opcional, documentado | Choca con el proxy del socket (y, hasta la Fase 8B, con el bind mount de `./labs`) |
| — | Imágenes fijadas | Aplicado | MinIO, Logto, socket-proxy por digest |
