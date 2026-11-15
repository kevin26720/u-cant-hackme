# Estado de tareas y controles (infraestructura Docker)

Para trasladar a la checklist de hardening y a la lista de tareas del proyecto (no están en el
repositorio). Numeración tomada del plan de trabajo. **Los títulos de los controles 1.3, 2.1 y
4.1–4.3 están deducidos de lo que el plan asociaba a cada número, no copiados de la checklist:
confirmar que coinciden.**

## Tareas

| Tarea | Tema | Estado | Dónde |
|---|---|---|---|
| 2 | Políticas de aislamiento | Hecha | `ISOLATION_POLICY.md` |
| 4 | Hardening de contenedores de retos | Hecha | Fase 2, `HARDENING_MATRIX.md` |
| 7 | Multi-stage builds donde hay compilación | Pendiente (Fase 7, con los retos rotos) | — |
| 12, 13 | Flag aleatoria por contenedor | Hecha para 15 retos de contenedor; 14 rotos se convierten en la Fase 7; retos de descarga no aplican | Fase 3, `DYNAMIC_FLAGS.md` |
| 16 | Imágenes base permitidas en el review-worker | Hecha | Fase 5, `BASE_IMAGES.md` |
| 17 | Pruebas con Docker simulado / integración | Hecha | Fases 1 y 6, `TEST_REPORT.md` |
| 18 | Pruebas de carga | Hecha | Fase 6, `TEST_REPORT.md` (LOAD) |
| 19 | Review-worker agéntico | Eliminada (decisión del responsable) | — |

## Controles de la checklist

| Control | Tema | Estado | Notas |
|---|---|---|---|
| 1.3 | Privilegios mínimos en contenedores de retos | Aplicado | `cap_drop ALL` + allowlist; excepciones declaradas (priv-escalation) |
| 2.1 | Límites de recursos | Aplicado | CPU/memoria/PIDs, sin swap extra; servicios con límites medidos |
| 3.1 | `icc` | Eliminado (decisión del responsable) | Las redes de lab son `internal` y separadas |
| 3.2 | Segmentación de redes | Aplicado, con dos hallazgos | `data_network` / `docker_control`; en local el motor no aísla redes no internas (se resuelve con el override del servidor); el host es alcanzable desde los labs por el gateway (regla de firewall pendiente en el servidor) |
| 4.1–4.3 | `no-new-privileges`, rootfs de solo lectura, tmpfs | Aplicado | Retos: `standard`/`strict`; servicios: todos salvo Logto (solo lectura no aplicable) |
| — | `userns-remap` | Opcional, documentado | Choca con el proxy del socket y el bind mount de `./labs` |
| — | Imágenes fijadas | Aplicado | MinIO, Logto, socket-proxy por digest |
