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

## 2. Hecho

- [x] Merge de la rama de hardening con `kreighner-last-front-v1.2` (sin conflictos) y PR #1 a `master`.
- [x] Historial purgado de `.admin_token.txt` y `frontend/.env.local` (force-push el 13/12/2026).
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

## 4. Pendientes

### 4.1 Protección de ramas en GitHub (Kevin)

Settings → Branches → Add branch ruleset (o classic branch protection rule). Una regla para `master` y otra para `produccion`:

| Ajuste | `master` | `produccion` |
|---|---|---|
| Require a pull request before merging | Sí | Sí |
| Required approvals | 1 (el compañero) o 0 si Kevin es el único administrador | 1 |
| Dismiss stale approvals on new commits | Sí | Sí |
| Require status checks to pass | **No** (el workflow no corre en PR) | **No**, por la misma razón |
| Block force pushes | Sí | Sí |
| Restrict deletions | Sí | Sí |
| Do not allow bypassing | Sí, también administradores | Sí |

Notas:

- Exigir "status checks" sin que corran en PR bloquearía todos los merges.
- Con "Block force pushes" activo no se puede repetir una purga de historial sin desactivarlo antes.
- Con "Require a pull request" ya no se puede hacer push directo a `master`; subir antes los cambios menores pendientes.
- Settings → Actions → General: mantener activo "Require approval for all external contributors".

### 4.2 Servidor

- [ ] Reiniciar el servidor (`/var/run/reboot-required` existe) en una ventana tranquila.
- [ ] Después del reinicio, comprobar que la regla de iptables sobrevive (`sudo -n iptables -C INPUT -s 172.20.0.0/16 -j DROP`) y el reloj (`timedatectl`).
- [ ] Prueba funcional desde un lab: `172.20.N.1` debe dar *timeout*, no *connection refused*.
- [ ] Publicar en `produccion` los cambios posteriores de `master` (hoy solo documentación) con un PR de `master` a `produccion`.

## 5. Decisiones abiertas

- ¿`paths-ignore` para `docs/**` y `*.md`, o se despliega siempre?
- ¿El PR `master` → `produccion` se hace a mano cada vez, o se automatiza (p. ej. etiqueta o release)?
- ¿Rollback? Hoy no hay: un deploy roto se corrige con un `git revert` en `produccion` (por PR). Alternativa: redesplegar un commit anterior con `workflow_dispatch`.
