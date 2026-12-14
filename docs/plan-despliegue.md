# Plan de despliegue (borrador)

Estado: borrador, pendiente de aprobación de Kevin. Nada de esto está aplicado.

## 1. Esquema de ramas

- `master` es la rama de integración: aquí se junta el trabajo, pero no se despliega.
- `produccion` es la rama que se despliega. Solo recibe código de `master`, nunca de ramas de trabajo.
- Flujo: rama de trabajo → PR a `master` → (cuando Kevin decide publicar) PR de `master` a `produccion` → deploy.
- `test` corre con el push a `master` y a `produccion`. El deploy corre únicamente con el push a `produccion`, es decir, al hacer merge. **No hay trigger `pull_request`**: el repositorio es público y un fork no debe ejecutar código en el runner del servidor (decisión previa, ver `docs/infra-docker/PIPELINE_DESPLIEGUE.md`).
- Ambas ramas protegidas en GitHub (Settings → Branches): merge solo por PR. No se puede exigir `test` en verde antes del merge porque no corre en PR; corre justo después, en el push. Lo configura Kevin.
- Para que `produccion` no se desvíe de `master`, el PR de `master` a `produccion` se hace con merge normal o fast-forward; no se commitea directo en `produccion`.
- Ramas viejas (`gone` en el remoto) se borran en local cuando se acabe el merge.

## 2. Cambios en `.github/workflows/deploy.yml`

| Hoy | Propuesto |
|---|---|
| `push` a `hardening/vpn-openvpn-haproxy` | `push` a `master` y `produccion` (sin `pull_request`) |
| `deploy` con `if: github.ref == 'refs/heads/hardening/vpn-openvpn-haproxy'` | `if: github.ref == 'refs/heads/produccion'` (cubre push y ejecución manual) |
| `workflow_dispatch` desde cualquier rama (solo prueba) | se mantiene; despliega solo desde `produccion` (sirve para redesplegar) |
| sin filtro de rutas | opcional: `paths-ignore` para `docs/**` y `*.md` |

`test` corre también en push a `master`, para detectar pronto una integración rota.

Si algún día se quiere `test` en PR, hay que ejecutarlo en un runner alojado por GitHub y no en el del servidor.

## 3. Orden de ejecución

1. Merge de `hardening/vpn-openvpn-haproxy` con la rama del compañero (regla vigente: sin commits hasta ese merge).
2. Merge a `master` por PR.
3. Crear `produccion` desde `master` (`git branch produccion master` y push) y proteger ambas ramas.
4. Cambiar el trigger en `deploy.yml`. Hasta entonces, la rama actual sigue siendo la que se despliega.
5. Primer deploy: PR de `master` a `produccion`, comprobando `svc-checks.sh`.

## 4. Pendientes que se resuelven aquí

- [ ] **Chequeo de iptables en el deploy.** Hoy la regla `172.20.0.0/16 DROP` solo la crea `setup-server.sh`. Añadir a `deploy-server.sh` (o `svc-checks.sh`) un `iptables -C INPUT -s 172.20.0.0/16 -j DROP` que falle el deploy si falta. Verificar en el servidor si el runner puede ejecutarlo sin contraseña (sudoers).
- [ ] **Corregir `docs/hardening-despliegue.md`, punto 3**: el deploy falla con secretos por defecto, no solo "avisa".
- [ ] **Reescribir `docs/hardening-despliegue.md`** como "qué automatiza el pipeline y qué sigue siendo manual".
- [ ] **Enlazar** este plan y `hardening-despliegue.md` desde `docs/infra-docker/PIPELINE_DESPLIEGUE.md` y desde un comentario en `deploy.yml`.

## 5. Lo que sigue siendo manual

- Crear `$DEPLOY_DIR/.env` en el servidor con secretos nuevos.
- Ejecutar `scripts/setup-server.sh` una vez (iptables persistente, dependencias).
- Mantener el servicio del runner self-hosted (etiquetas `self-hosted`, `ucanthackme`).
- Configurar la protección de `master` y `produccion` en GitHub.

## 6. Sin verificar

- Estado real del servidor: regla de iptables, `.env`, permisos de sudo del runner.
- Que `check-prod-secrets.sh` pase con el `.env` del servidor (no ejecutado desde aquí).

## 7. Decisiones abiertas

- ¿`paths-ignore` para docs, o se despliega siempre?
- ¿El PR `master` → `produccion` se hace a mano cada vez, o se automatiza (p. ej. etiqueta o release)?
- ¿Rollback? Hoy no hay: un deploy roto se corrige con otro commit. Alternativa: redesplegar un commit anterior con `workflow_dispatch`.
