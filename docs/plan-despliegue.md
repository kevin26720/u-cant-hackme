# Plan de despliegue

Estado al 14/12/2026: **aplicado**. Esquema `master`/`produccion` en marcha y primer despliegue desde `produccion` en verde. Quedan los pendientes de la sección 4.

## 1. Esquema de ramas

- `master` es la rama de integración: aquí se junta el trabajo, pero no se despliega.
- `produccion` es la rama que se despliega. Solo recibe código de `master`, nunca de ramas de trabajo.
- Flujo: rama de trabajo → PR a `master` → (cuando Kevin decide publicar) PR de `master` a `produccion` → deploy.
- `test` corre con el push a `master` y a `produccion`. El deploy corre únicamente con el push a `produccion`, es decir, al hacer merge. **No hay trigger `pull_request`**: el repositorio es público y un fork no debe ejecutar código en el runner del servidor (decisión previa, ver `docs/infra-docker/PIPELINE_DESPLIEGUE.md`).
- Para que `produccion` no se desvíe de `master`, el PR de `master` a `produccion` se hace con merge normal o fast-forward; no se commitea directo en `produccion`.
- Si algún día se quiere `test` en PR, hay que ejecutarlo en un runner alojado por GitHub y no en el del servidor.

`.github/workflows/deploy.yml`: `push` a `master` y `produccion`, más `workflow_dispatch`; el job `deploy` solo corre si `github.ref == 'refs/heads/produccion'` (cubre push y ejecución manual).

### Protección de ramas

Activa en GitHub desde el 01/01/2027 (Settings → Rules → Rulesets, «Proteger master» y «Proteger produccion»), sin excepciones para administradores:

| Ajuste | `master` | `produccion` |
|---|---|---|
| Restrict deletions | Sí | Sí |
| Block force pushes | Sí | Sí |
| Require a pull request before merging | No: se admite push directo | Sí |
| Required approvals | No aplica | 0 |
| Require status checks to pass | No | No |

- Las pruebas no corren en los PR: exigir "status checks" bloquearía todos los merges. El deploy ya depende de que `test` pase.
- GitHub exige el PR, pero no comprueba que venga de `master`: eso queda como acuerdo del equipo.
- Para repetir una purga de historial hay que desactivar antes "Block force pushes".
- Settings → Actions → General: mantener activo "Require approval for all external contributors".

## 2. Hecho

- [x] Merge de la rama de hardening con `kreighner-last-front-v1.2` (sin conflictos) y PR #1 a `master`.
- [x] Historial purgado de `frontend/.env.local` (force-push el 13/12/2026).
- [x] `produccion` creada desde `master`; trigger de `deploy.yml` cambiado.
- [x] Primer deploy desde `produccion` en verde (`test` y `deploy`); 12 contenedores arriba, puertos hacia la LAN solo 1194, 3000 y 22.
- [x] `check-prod-secrets.sh` pasó dentro del deploy (si fallara, el deploy se detiene).
- [x] Chequeo de iptables en `deploy-server.sh`; entrada de sudoers creada en el servidor y regla `172.20.0.0/16 DROP` presente.
- [x] `docs/hardening-despliegue.md` reescrito y `PIPELINE_DESPLIEGUE.md` actualizado con el esquema de ramas.

## 3. Lo que sigue siendo manual

- Crear `$DEPLOY_DIR/.env` en el servidor con secretos nuevos.
- Ejecutar `scripts/setup-server.sh` una vez en un servidor nuevo (Docker, iptables persistente, runner) y crear su entrada de sudoers.
- Mantener el servicio del runner self-hosted (etiquetas `self-hosted`, `ucanthackme`) y el reloj del servidor.
- Hacer el PR de `master` a `produccion` cuando se quiera publicar.

## 4. Pendientes en el servidor

- [x] Reiniciar el servidor en una ventana tranquila (29/12/2026): todos los servicios volvieron solos.
- [x] Después del reinicio, comprobar que la regla de iptables sobrevive (`sudo -n iptables -C INPUT -s 172.20.0.0/16 -j DROP`) y el reloj (`timedatectl`) (29/12/2026).
- [x] Prueba funcional desde un lab: `172.20.N.1` debe dar *timeout*, no *connection refused* (01/01/2027, con un contenedor de prueba en una red interna como las del backend: *timeout* en los puertos 9, 22, 443, 1194, 3000 y 4000; en una red igual fuera de `172.20.0.0/16`, el 22 responde).
- [ ] Publicar en `produccion` los cambios posteriores de `master` (a 01/01/2027, documentación y dos scripts de prueba) con un PR de `master` a `produccion`.

## 5. Decisiones abiertas

- ¿`paths-ignore` para `docs/**` y `*.md`, o se despliega siempre?
- ¿El PR `master` → `produccion` se hace a mano cada vez, o se automatiza (p. ej. etiqueta o release)?
- ¿Rollback? Hoy no hay: un deploy roto se corrige con un `git revert` en `produccion` (por PR). Alternativa: redesplegar un commit anterior con `workflow_dispatch`.
