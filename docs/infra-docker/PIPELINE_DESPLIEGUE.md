# Pipeline de despliegue de U can't hackme

Estado: funcionando. Complementa a `SERVER_DEPLOYMENT.md` (lista de cosas a comprobar en el servidor).

## 1. Ramas

```
rama de trabajo → master (integración) → PR de master a produccion → despliegue
```

- `master` integra el trabajo: cada push ejecuta las pruebas, pero no se despliega.
- `produccion` es la única rama que se despliega. Solo recibe código de `master`, nunca de ramas de trabajo, con
  merge normal o fast-forward para que no se desvíe.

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

## 2. Cómo funciona

```
git push → master o produccion
   └─ GitHub Actions (.github/workflows/deploy.yml), runner self-hosted en el servidor
        ├─ job test:     check-flag-labels.sh, go-test.sh, frontend-test.sh   (master y produccion)
        ├─ job deploy:   scripts/deploy-server.sh                              (solo produccion)
        └─ job scan-vpn: scan-vpn-images.sh, solo informa                      (al final, en las dos)
```

- **Runner self-hosted** `ucanthackme-server`, etiqueta `ucanthackme`, instalado como servicio systemd en
  el servidor (`/home/ctf_server/actions-runner`). Se eligió así porque el servidor tiene IP de LAN
  (172.28.32.26) y GitHub no llega a él, y para no guardar ninguna clave SSH en GitHub.
- Dispara con `push` a `master` y `produccion` y con "Run workflow" (el deploy solo si la rama es `produccion`). **No** dispara con
  `pull_request`: el repositorio es público y un fork no debe poder ejecutar código en el servidor.
  En Settings → Actions → General está activado "Require approval for all external contributors".
- `concurrency` evita dos despliegues a la vez.

### Qué hace `scripts/deploy-server.sh`

1. Copia el código a `~/u-cant-hackme` (sin `.git`, `.env`, `node_modules` ni PKI).
2. `check-prod-secrets.sh .env`: **bloquea** el despliegue si `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD` o
   `MINIO_ROOT_PASSWORD` están vacíos, tienen el valor por defecto o menos de 12 caracteres, o si `NODE_ENV` no es
   `production` (con ese valor el backend no publica `/api/docs`).
3. Comprueba la regla de iptables contra los labs: falla si falta y avisa si no puede consultarla (sección 4).
4. Escanea las imágenes de la VPN: **bloquea** el despliegue si hay vulnerabilidades críticas con corrección.
5. `docker compose up -d --build --remove-orphans` con `docker-compose.server.yml` (proyecto `ucanthackme`). Con ese
   archivo `data_network` es interna y Postgres, RabbitMQ y MinIO no publican puertos.
6. `publish-labs.sh` (retos del repositorio → MinIO) y reinicio del backend. Sin este paso, `POST /api/labs/start`
   devuelve `400 No se pudieron preparar los ficheros`. A mano, para un solo reto: `scripts/publish-labs.sh basic-web`.
7. `challenges/tree/publish.sh` (retos de descarga del árbol → MinIO/Postgres) y reinicio del backend.
8. Espera a que los servicios estén sanos y ejecuta `scripts/infra-tests/svc-checks.sh` (debe dar 20/20).

El `.env` y los volúmenes viven solo en el servidor; el repositorio nunca los toca.

## 3. Preparación única del servidor (ya hecha)

1. `scripts/setup-server.sh` (con sudo y el token de registro del runner): instala Docker Engine +
   Compose, añade la regla persistente `iptables -I INPUT -s 172.20.0.0/16 -j DROP` (labs → host) e
   instala y arranca el runner como servicio.
   `sudo RUNNER_TOKEN=<token> bash scripts/setup-server.sh`
   El token sale de GitHub → Settings → Actions → Runners → New self-hosted runner (valor tras `--token`;
   caduca en una hora). Los comandos de esa página no se ejecutan: el script ya instala el runner.
2. `~/u-cant-hackme/.env` creado desde `.env.example` con secretos aleatorios de 24 caracteres,
   `NODE_ENV=production`, `VPN_SERVER_URL`, `CORS_ORIGINS` y `FRONTEND_URL` con `172.28.32.26`, y la
   clave `DEEPSEEK_API_KEY` real. Permisos 600. La contraseña del admin de la plataforma está en
   `ADMIN_PASSWORD` de ese archivo.
3. **Logto** (equivale al paso 4 de `SETUP.md`, hecho sin la consola web porque no se publica en el
   servidor): en la base de datos `logto` se creó la app M2M con el rol "Logto Management API access"
   (rol del tenant `default`, id `afivnd9be5a8qn1zgqxt2`) y el API resource
   `https://api.ucanthackme.local`; los tres valores están en `LOGTO_M2M_APP_ID`, `LOGTO_M2M_APP_SECRET`
   y `LOGTO_API_RESOURCE`. Después `docker compose up -d backend` y
   `scripts/logto-enable-email-signin.sh`. Si hubiera que repetirlo en otro servidor:
   - `insert into applications (tenant_id,id,name,secret,type,oidc_client_metadata,custom_client_metadata)`
     con tenant `default`, tipo `MachineToMachine`, `{"redirectUris":[],"postLogoutRedirectUris":[]}` y `{}`;
   - `insert into applications_roles` con ese rol;
   - `insert into resources` con el indicador elegido;
   - comprobar el token: `curl -u ID:SECRET -d 'grant_type=client_credentials&resource=https://default.logto.app/api&scope=all' http://127.0.0.1:3001/oidc/token` → 200.
   Opcional: la cuenta de la consola de Logto (puerto 3002, no publicado) se crea con un túnel
   `ssh -L 3002:127.0.0.1:3002 servidor`.

## 4. Regla del host contra los labs

Un contenedor de lab podría llegar al host por la IP del bridge de su red (`172.20.N.1`). Lo impide esta regla, que crea
`scripts/setup-server.sh` y debe ser persistente:

```bash
sudo iptables -I INPUT -s 172.20.0.0/16 -j DROP
sudo apt install iptables-persistent && sudo netfilter-persistent save   # Debian/Ubuntu
```

Comprobada en el servidor: sobrevive a un reinicio (29/12/2026), y desde un contenedor de prueba en una red interna como las
del backend `172.20.N.1` da *timeout* (01/01/2027).

`deploy-server.sh` la consulta en cada despliegue con `sudo -n iptables -C`. Para eso `ctf_server` tiene permiso solo para
ese comando. En un servidor nuevo, un administrador debe crearlo:

```bash
command -v iptables    # normalmente /usr/sbin/iptables; debe coincidir con la ruta del sudoers
echo 'ctf_server ALL=(root) NOPASSWD: /usr/sbin/iptables -C INPUT -s 172.20.0.0/16 -j DROP' | sudo tee /etc/sudoers.d/ucanthackme-iptables
sudo chmod 440 /etc/sudoers.d/ucanthackme-iptables && sudo visudo -c
```

## 5. Problemas encontrados y cómo se resolvieron

| Síntoma | Causa | Solución |
|---|---|---|
| El runner se registraba pero caía a los 2 s: *"runner registration has been deleted"* | El reloj del servidor iba **~1 h atrasado**; GitHub rechaza el token OAuth ("token expired … current server time…"). `chrony` no llegaba a los NTP de Canonical (NTS) | Añadida la fuente `pool pool.ntp.org iburst` en `/etc/chrony/sources.d/ucanthackme.sources` y puesta en hora a mano con la fecha HTTP de GitHub |
| `svc-checks.sh`: login, perfil VPN y descarga de artefactos fallaban (17/20) | Logto sin configurar (`LOGTO_*` vacío): sin login no hay token para las otras dos | Paso 3 de la sección 2 |
| La descarga de artefactos seguía fallando (19/20) | Faltaba publicar los retos de descarga del árbol; y `challenges/tree/publish.sh` hacía `pip install` dentro de la red de datos, que es **interna** (sin internet) y fallaba en silencio | `publish.sh` construye antes una imagen `ucanthackme-tree-seed` con las dependencias; el despliegue lo ejecuta (20/20) |
| `scripts/deploy-target.sh` | Pensado para Docker Desktop en Windows (wsl.exe, wincred) | Sustituido por `deploy-server.sh` (Linux) |

Si el runner vuelve a caer con el error del reloj: revisar `timedatectl` y `chronyc sources`, poner en hora con
`sudo date -u -s "$(curl -sI https://github.com | grep -i '^date' | cut -c7-)"` y reiniciar el servicio del runner
(`sudo systemctl restart actions.runner.*`).

## 6. Avisos

- **Límite de conexiones VPN por IP:** `VPN_MAX_CONN_PER_IP`, 20 por defecto. Si muchos usuarios comparten IP, revisar con
  `docker logs cibersistema-haproxy-lb | grep "Connect from"` y, si hace falta, subirlo en el `.env`.
- **Contenedores con nombre heredado:** `haproxy` y `openvpn-node*` se llaman `cibersistema-*` (`container_name` fijo en
  `docker-compose.yml`). Funciona; renombrarlos es opcional.
- **PKI por nodo (llave de la CA fuera de los nodos):** los nodos OpenVPN ya no montan `shared_pki` (ahí está `private/ca.key`); cada uno monta su volumen `nodeN_pki` con solo su material (CA pública, su certificado y su llave, DH, `tls-crypt` y la CRL). Los rellena `pki-init` en cada arranque, también sobre una PKI ya existente, así que al actualizar un servidor que ya funciona no hay que hacer nada a mano, pero **hay que reconstruir las imágenes del backend y de `openvpn-hardened`** (la copia de la CRL a los nodos está en el backend; el relleno, en `init-pki.sh`). La copia de seguridad que importa sigue siendo `shared_pki`; los `nodeN_pki` se regeneran solos. Comprobación: `scripts/vpn-tests/vpn-node-pki-test.sh`.

## 7. Operación

- Desplegar: merge del PR de `master` a `produccion`, o Actions → ci-deploy → Run workflow sobre `produccion`.
- Ver el estado: `gh run list --branch produccion`; runner: `gh api repos/kevin26720/u-cant-hackme/actions/runners`.
- En el servidor: `cd ~/u-cant-hackme && COMPOSE_PROJECT_NAME=ucanthackme COMPOSE_FILE=docker-compose.yml:docker-compose.server.yml docker compose ps`.
- Rollback: `git revert` del cambio en `produccion` (por PR) y dejar que el pipeline reconstruya.

## 8. Pendientes y decisiones abiertas

- Antes de abrir la plataforma: pre-construir las imágenes de los retos (`scripts/infra-tests/triage-labs.sh`, ver
  `SERVER_DEPLOYMENT.md`, sección 7). A 01/01/2027 el servidor tiene imagen de 9 de los 28 retos de contenedor.
- ¿`paths-ignore` para `docs/**` y `*.md`, o se despliega siempre?
- ¿El PR `master` → `produccion` se hace a mano cada vez, o se automatiza (p. ej. etiqueta o release)?
- ¿Rollback? Hoy no hay: un deploy roto se corrige con un `git revert` en `produccion` (por PR). Alternativa: redesplegar un commit anterior con `workflow_dispatch`.
