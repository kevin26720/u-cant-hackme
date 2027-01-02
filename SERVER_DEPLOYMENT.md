# Checklist: desplegar la plataforma en el servidor

> El despliegue automático (runner, workflow, problemas resueltos) está en `docs/infra-docker/PIPELINE_DESPLIEGUE.md`.

Lista viva de lo que hay que hacer (o comprobar) al levantar la plataforma en el servidor físico
de la red interna. Se va ampliando en cada fase del trabajo de infraestructura Docker. Cada punto
indica de dónde sale, para poder revisar el motivo.

## 1. Antes de clonar

- [ ] **Clonar el repositorio en Linux**, no copiar una carpeta sacada en Windows. Con
      `core.autocrlf=true`, Windows deja scripts y Dockerfiles con CRLF y Linux no los ejecuta
      (`exec /entrypoint.sh: no such file or directory`, visto en `priv-escalation`). El
      `.gitattributes` fuerza LF en un clon nuevo. Comprobar: `git ls-files --eol | grep w/crlf`
      debe salir vacío. *(Fase 0)*
- [ ] Docker Engine y Docker Compose v2.24 o superior (el override usa `!reset` / `!override`). *(Fase 4)*
- [ ] **Paso solo del servidor (Ubuntu): configurar el daemon con `docker/daemon.json`.** En local
      (Docker Desktop) no se aplicó: todo el desarrollo y las pruebas corrieron con la configuración
      por defecto del motor. En el servidor se instala antes de levantar la plataforma:

          sudo cp docker/daemon.json /etc/docker/daemon.json
          sudo systemctl restart docker
          docker info --format '{{.LoggingDriver}} {{.LiveRestoreEnabled}}'   # json-file true

      Solo ajustes operativos del host: rotación de logs (10 MB × 3 por contenedor), `live-restore`
      (los contenedores siguen vivos si se reinicia el daemon), `userland-proxy: false`, `overlay2` y
      BuildKit. El hardening de los contenedores **no** está aquí: lo aplican el backend (`buildSpec`,
      retos) y `docker-compose.yml` (servicios), igual en local y en el servidor. No añadir:
      `userns-remap` (rompe el acceso del backend al proxy del socket), `no-new-privileges` global
      (rompe priv-escalation, que lo desactiva a propósito), `seccomp-profile` con una ruta propia
      (si el fichero no existe, Docker no arranca; el perfil seccomp por defecto ya se aplica),
      `default-ulimits.nproc` (cuenta procesos por UID en todo el host, no por contenedor; el límite
      real es `pids_limit`) ni `icc` (solo afecta a la red bridge por defecto, que no se usa). Tampoco
      claves de comentario: `dockerd` rechaza cualquier clave que no conozca. *(corregido tras la Fase 9)*

## 2. Secretos y `.env`

- [ ] Crear `.env` a partir de `.env.example`. **No reutilizar el `.env` de desarrollo.**
- [ ] **Cambiar las contraseñas por defecto** de Postgres y RabbitMQ (`ctf_secret`,
      `ctf_review_local` están en el repositorio). Si se cambia la de RabbitMQ, cambiarla también
      dentro de `RABBITMQ_URL`. *(Fase 4)*
- [ ] `MINIO_ROOT_PASSWORD` (8+ caracteres), `ADMIN_PASSWORD`, `DEEPSEEK_API_KEY`.
- [ ] `VPN_SERVER_URL=tcp://<IP o nombre del servidor en la LAN>:1194` (por defecto apunta a
      localhost y los clientes no podrían conectar).
- [ ] `CORS_ORIGINS` / `FRONTEND_URL` con la dirección real del frontend.

## 3. Arranque

- [ ] Levantar **siempre con el override del servidor**:

      docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build

  Quita los puertos de Postgres, MinIO, RabbitMQ y la consola de Logto, y vuelve `data_network`
  `internal`. Sin él, en algunos motores el frontend llega por IP a la base de datos (medido en
  Docker Desktop). *(Fase 4)*
- [ ] **Publicar los retos en MinIO** (Fase 8B). Desde la Fase 8B, MinIO es el único almacén de los
      ficheros de los retos; el backend ya no lee `./labs` del repositorio, sino el volumen
      `labs_data`, que reconstruye desde MinIO al arrancar. En una instalación nueva:

          COMPOSE="docker compose -f docker-compose.yml -f docker-compose.server.yml" scripts/publish-labs.sh
          docker compose -f docker-compose.yml -f docker-compose.server.yml restart backend

      Debe terminar con `32 published, 0 unchanged, 0 failed` (los 28 retos del repositorio y los 4
      subidos que hay en `labs/`). Hasta que se publique, el backend registra el error
      `lab files not synchronised from MinIO` y **no** ejecuta el escáner (así no desactiva todos los
      retos por encontrar el volumen vacío). Comprobar después:
      `docker compose exec -T backend /app/server check-orphans` → `0 orphans`. *(Fase 8B)*
- [ ] Si se trae un `minio_data` creado en Windows: los retos subidos que contiene tienen todos sus
      ficheros con permisos 0777 (así los ve Docker Desktop). Funcionan igual; los del repositorio se
      vuelven a publicar con los permisos de git al ejecutar `publish-labs.sh` en el clon de Linux.
      *(Fase 8B)*
- [ ] Firewall del servidor: hacia la LAN solo **3000/tcp** (frontend) y **1194/tcp** (VPN).
      El backend (4000) y la API de Logto (3001) quedan en 127.0.0.1. *(Fase 4)*

- [ ] **Cortar el acceso de los labs al propio servidor.** Desde un lab se llega al host por la
      IP del gateway de su red (172.20.N.1): cualquier servicio que el servidor escuche en
      `0.0.0.0` (p. ej. `sshd`) es alcanzable desde un reto (medido: en Docker Desktop, rpcbind/111
      abierto desde el lab). Regla en el firewall del host, persistente:

          iptables -I INPUT -s 172.20.0.0/16 -j DROP

      (los labs no necesitan nada del host; los puertos publicados por Docker ya salen filtrados).
      Comprobar desde un lab que el gateway da *timeout* (`scripts/infra-tests/sec-probes.sh`,
      SEC-09). *(Fase 6)*
      Es la única medida contra este hallazgo (F1): se decidió **no** cambiar la plataforma
      (opción de bridge `inhibit_ipv4` en `docker.CreateNetwork`), así que sin esta regla el
      servidor queda expuesto a los retos. *(Fase 6; decisión confirmada en la Fase 7)*
- [ ] Decisión del responsable de la VPN (queda documentado, sin cambios en este trabajo): desde un
      lab se alcanza el puerto 1194 del nodo OpenVPN conectado a su red (SEC-02, F3). No permite
      entrar sin certificado y tls-crypt, pero el nodo podría escuchar solo en `vpn_network` o
      filtrar 1194 en las interfaces de lab. *(Fase 6; confirmado en la Fase 7)*

## 4. Logto (una vez por servidor; ver SETUP.md, paso 4)

- [ ] Crear la cuenta de administración de Logto. La consola (3002) no se publica en el servidor:
      hacerlo con un túnel SSH (`ssh -L 3002:127.0.0.1:3002 servidor`) o levantar una vez sin el
      override y repetir el arranque del punto 3 al terminar. *(Fase 4)*
- [ ] Crear la app **Machine-to-machine** y **asignarle el rol "Logto Management API access"**.
      Sin el rol, todo responde 403 (`auth.forbidden`) aunque el token se obtenga. *(Fase 0)*
- [ ] Crear el **API resource** (p. ej. `https://api.ctf.local`, sin `/` final; no se puede
      editar después) y copiarlo a `LOGTO_API_RESOURCE`.
- [ ] **Reiniciar el backend después** de asignar el rol (`docker compose ... up -d backend`):
      guarda en caché el token M2M de antes y además crea el admin al arrancar. *(Fase 0)*
- [ ] `scripts/logto-enable-email-signin.sh` (desde Git Bash / bash).

## 5. Imágenes fijadas y volúmenes

- [ ] MinIO, Logto y docker-socket-proxy están **fijados por digest** en `docker-compose.yml`.
      Para actualizarlos: descargar la nueva, probarla, sustituir el digest. *(Fase 4)*
- [ ] Si se migra un **volumen de MinIO** creado con una imagen antigua (root): la imagen actual
      corre como uid 65532 y no puede escribirlo. Arreglo:
      `docker run --rm -v <volumen_minio>:/d alpine chown -R 65532:65532 /d`. *(Fase 0)*
- [ ] **Copias de seguridad: `minio_data` y `postgres_data`.** Entre los dos guardan todo (retos,
      plantillas, usuarios, puntos). `labs_data` es una caché: si se pierde o se traslada la plataforma
      a otra máquina, basta con mover esos dos volúmenes; el backend regenera `labs_data` desde MinIO al
      arrancar (probado: volumen borrado → 32 retos regenerados, mismas imágenes, 0 huérfanos).
      *(Fase 8B)*
- [ ] Si se cambia la versión de Logto con una base de datos existente:
      `docker compose run --rm --no-deps --entrypoint sh logto -c "npm run cli db alteration deploy -- latest"`. *(Fase 0)*

- [ ] **Re-escanear las imágenes base permitidas** antes de desplegar (y periódicamente):
      `scripts/infra-tests/scan-base-images.sh $(...lista de allowed-images.json...)`. Si alguna
      tiene ahora vulnerabilidades HIGH/CRITICAL corregibles en el sistema o el runtime, cambiar
      la etiqueta en `review-worker/src/allowed-images.json` y en los `FROM` de los labs, y
      reconstruir el review-worker. *(Fase 5)*
- [ ] Los retos subidos con una imagen base fuera de la lista se rechazan sin pasar por la IA;
      avisar a quien suba retos de la lista (`docs/infra-docker/BASE_IMAGES.md`). *(Fase 5)*

## 6. Capacidad

- [ ] Ajustar `PLATFORM_RESERVE_RAM_MB` / `PLATFORM_RESERVE_CPU` al servidor. La suma de los
      límites de memoria de los servicios es ~4,9 GB (con la VPN); la reserva por defecto (6144 MB)
      la cubre. *(Fase 4)*
- [ ] **Calcular cuántos retos admitirá el servidor** con su RAM y núcleos reales
      (`docs/infra-docker/CAPACITY.md`, tabla de la sección 3). La regla es global por servidor:
      un reto activo por usuario, y un reto **dedicado** nuevo solo arranca si la suma de los límites
      de memoria/CPU de los retos en marcha cabe en el presupuesto (80 % del equipo menos la reserva
      de la plataforma). Con 32 GB la RAM da para ≈ 93 retos dedicados; normalmente limita antes la
      CPU (≈ 20 con 8 núcleos, ≈ 50 con 16, ≈ 80 con 24). Si limita la CPU y el uso real es bajo,
      subir `CPU_OVERCOMMIT` (p. ej. 4). Otros techos: 254 redes de reto y 300 túneles VPN. *(Fase 7)*
- [ ] Para una clase que hace el **mismo reto a la vez**, usar un reto **compartido**
      (`PATCH /api/admin/templates/{id}`): sus usuarios no cuentan contra el presupuesto. Probado con
      200 jugadores en un contenedor sin errores; a partir de ≈ 50 hay esperas ocasionales de 1–2 s
      por el servidor web de un solo hilo de los retos (F4). No compartir priv-escalation. *(Fase 7)*
      Desde la Fase 8A, los 16 retos Python de solo lectura (basic-web, los SQLi, los de cripto y
      forense, idor, jwt, endpoint-enumeration, test-dup-a/b) usan una cola de escucha de 128: con 200
      jugadores, 0 errores y p99 < 80 ms. Para compartirlos con una clase entera son los indicados.
      xss-attack, file-upload, command-injection y los SSTI siguen con la cola de 5 (y no conviene
      compartirlos: su exploit cambia el estado o ejecuta comandos). *(Fase 8A)*
- [ ] Las imágenes de esos 16 retos cambiaron en la Fase 8A: **pre-construirlas** antes de abrir
      (punto de la sección 7). *(Fase 8A)*

## 7. Verificación tras el despliegue

- [ ] `scripts/infra-tests/svc-checks.sh` → 20/20. *(Fase 4)*
- [ ] Desde el contenedor del frontend, Postgres/MinIO/RabbitMQ/dockerproxy no alcanzables ni por
      nombre ni por IP (ver `docs/infra-docker/APP_SERVICES_HARDENING.md`). *(Fase 4)*
- [ ] `challenges/e2e/labs.sh`, `shared.sh`, `flags.sh` (desde bash; `shared.sh`/`flags.sh` sin
      exportar `MSYS_NO_PATHCONV`). *(Fases 0–3)*
- [ ] `bash challenges/e2e/templates.sh`: deshabilitar / habilitar / eliminar retos (sube y borra un reto
      desechable). **Reinicia el backend** y deshabilita test-dup-a durante unos segundos: con jugadores
      conectados, ejecutarlo con `SKIP_RESTART=1`. Deja dos filas de auditoría sobre test-dup-a.
      *(Fase 8C)*
- [ ] Campaña completa: `scripts/infra-tests/run-all.sh` (≈1 h desde la Fase 7, medido: el triage
      `strict` cubre los 32 retos y la integración los 28 del repositorio). La prueba de carga arranca
      hasta 40 labs: ejecutarla **antes** de abrir la plataforma a usuarios, o saltarla con
      `SKIP=LOAD`. `inf-checks.sh` debe dar 0 FAIL con el override del servidor (en local da 3,
      hallazgo F2 de `TEST_REPORT.md`). *(Fase 6)*
- [ ] Desde un lab, el gateway debe dar *timeout* en todos los puertos (SEC-09) una vez aplicada
      la regla de firewall del punto 3. *(Fase 6)*
- [ ] **Obligatorio: pre-construir las imágenes de los retos antes de abrir la plataforma**
      (arrancar cada reto una vez, p. ej. con `scripts/infra-tests/triage-labs.sh`): `StartLab`
      construye la imagen dentro de un único candado, y un primer arranque en frío hace esperar a
      todos los usuarios que inicien un reto a la vez (limitación L2). Se decidió no cambiar el
      backend, así que esta es la medida. Repetirlo **cada vez que cambie algo en `labs/`**: la
      caché de imágenes va por contenido y cualquier edición de un reto obliga a reconstruirlo.
      *(Fase 6; decisión confirmada en la Fase 7)*
      Estado en el servidor el 01/01/2027: 9 de los 28 retos de contenedor tienen imagen (`basic-web`,
      `caesars-cipher`, `crypto-starter`, `endpoint-enumeration`, `forensic-file-analysis`,
      `idor-user-vault`, `security-headers-audit`, `sql-injection` y `xss-attack`); faltan 19. Las 9
      corresponden a la versión publicada en el servidor (misma etiqueta de contenido).
- [ ] **Flujo para cambiar un reto del repositorio** (desde la Fase 8B): editar `labs/<reto>` →
      `scripts/publish-labs.sh <reto>` (sube solo lo que cambió) → si cambiaron etiquetas `ctf.*`,
      reiniciar el backend → pre-construir la imagen (punto anterior). Sin el primer paso la
      plataforma sigue usando la versión anterior: lo que cuenta es MinIO, no la carpeta. *(Fase 8B)*
- [ ] Algunos retos descargan paquetes al construirse (`pip install` en broken-aes, `npm install`
      en los retos Node, `apt-get` en command-injection, file-upload y priv-escalation): la
      **construcción** necesita salida a internet (o un mirror) en el servidor, aunque los
      contenedores de los retos no la tengan. Otra razón para pre-construir antes de abrir.
      *(Fase 7)*
- [ ] Antes de desplegar cambios en los retos: `scripts/infra-tests/check-flag-labels.sh` debe dar
      0 failed (hash SHA-256 válido, `ctf.flag_base` coherente con `ctf.flag_hash`, `ctf-init.sh`
      igual al de la plantilla, sin CRLF). Un `flag_hash` que no es SHA-256 hace el reto
      irresoluble sin ningún error visible (pasó con 11 retos). *(Fase 7)*
- [ ] Después de cambiar etiquetas de los retos, **reiniciar el backend**: el escáner lee
      los `Dockerfile` (de `labs_data`, que viene de MinIO) solo al arrancar. *(Fase 7; Fase 8B)*
- [ ] **Cambio de puntos retroactivo:** jwt-bypass pasa de insane/crypto/500 a medium/web/250. Al
      reiniciar el backend con esta versión, quien ya lo hubiera resuelto pierde 250 puntos en el
      ranking. Avisar a los jugadores si la plataforma ya está en uso. *(Fase 8F)*
- [ ] **Deshabilitar y eliminar retos** (desde la Fase 8C). Las columnas nuevas
      (`lab_templates.admin_disabled`, `deleted_at`) se crean solas al arrancar el backend.
      - Deshabilitar / habilitar: `PATCH /api/admin/templates/{id}` con `{"is_active":false}` /
        `{"is_active":true}`. Se mantiene tras reiniciar (antes, el escáner volvía a activar los retos
        del repositorio en cada arranque). `GET /api/admin/templates` lista también los deshabilitados.
      - Eliminar: `DELETE /api/admin/templates/{id}`. Para las instancias del reto, borra sus ficheros
        de MinIO (`labs/<reto>/` y, si es de descarga, `challenges/<reto>/`) y de la caché, y lo oculta
        en todas partes. **Los puntos ya ganados se conservan** (la fila, sus flags y los envíos
        siguen en la base de datos); nadie más puede enviar su flag. Queda en `GET /api/admin/audit`
        (`template.disable`, `template.enable`, `template.delete`).
      - **No hay "deshacer"**. Antes de eliminar un reto **subido**, hacer copia de `minio_data`: es su
        única copia. Para recuperarlo: restaurar sus ficheros en MinIO y
        `UPDATE lab_templates SET deleted_at = NULL, is_active = true, admin_disabled = false WHERE id = '<id>'`.
      - Si se elimina un reto **del repositorio**, borrar también su carpeta de `labs/`:
        `publish-labs.sh` no lo vuelve a publicar (escribe `skip ... template deleted`) y
        `check-orphans` avisaría si sus ficheros volvieran a MinIO.
      - El `DELETE` espera a que termine un arranque de reto en curso (como mucho, la construcción de
        una imagen). La imagen `ctf-lab-<reto>` no se borra: `docker image rm` a mano si hace falta
        espacio.
      *(Fase 8C)*
- [ ] **Retos de la comunidad** (desde la Fase 8D). Cualquier usuario con sesión puede subir un reto a
      revisión (`POST /api/labs/community/review`) si tiene **300 puntos o 3 retos resueltos**; como
      mucho 1 revisión a la vez y 5 subidas al día (UTC). Topes para no admins: 0.5 CPU, 256m, 120 min y
      500 puntos. Se ajusta con `COMMUNITY_UPLOAD_MIN_POINTS`, `COMMUNITY_UPLOAD_MIN_SOLVED`,
      `COMMUNITY_UPLOAD_MAX_IN_PROGRESS`, `COMMUNITY_UPLOAD_MAX_PER_DAY` y `COMMUNITY_UPLOAD_MAX_POINTS`
      en `.env` (ya pasan al backend en `docker-compose.yml`). *(Fase 8D)*
      - Cada subida cuesta una revisión de DeepSeek: vigilar el gasto de la clave.
      - `delivery_mode` es obligatorio en toda subida (también la del admin): `container` (lleva
        `Dockerfile` y `docker_image`; lo normal en web) o `download` (solo archivos; lo normal en
        cripto y forense). Si falta, 400 antes de gastar la revisión.
      - Un reto aprobado se publica **al momento** y cualquier usuario puede arrancarlo; el admin lo
        deshabilita o elimina (Fase 8C). Los 4 retos subidos que ya había (`reviewed-*`) también quedan
        desbloqueados para todos.
      - **Riesgo residual:** el `Dockerfile` de un usuario se construye en el servidor la primera vez que
        alguien arranca el reto (sus `RUN` se ejecutan en el daemon de Docker, con salida a internet).
        Mitigación: el requisito de subida, la revisión con IA, la lista de imágenes base,
        `MAX_CONCURRENT_BUILDS` y deshabilitar/eliminar. Revisar los retos nuevos de la comunidad
        (`GET /api/labs/community`) con frecuencia.
      - El autor no puede puntuar su propio reto, pero podría pasar la flag a otro usuario; si pasa,
        eliminar el reto no quita los puntos ya ganados (decisión de la Fase 8C).
      - Las columnas nuevas (`lab_templates.author_id`, `template_reviews.submitted_by`, `request`) se
        crean solas al arrancar.
- [ ] El ranking público (`GET /api/ranking`) muestra el nickname, nunca el email (hallazgo F5,
      arreglado en la Fase 8D). El feed `GET /api/community/posts` tampoco lo devuelve ya: muestra el
      nickname del autor (hallazgo F6, arreglado en la Fase 8E). *(Fases 8D y 8E)*
- [ ] **Frontend de la Fase 8E:** reconstruir la imagen del frontend al desplegar. En `/mapa` hay un
      selector **oficiales | comunidad** (retos subidos por los usuarios, con su autor) y el botón
      **Subir reto**; en el panel de admin, la pestaña **retos** (deshabilitar, habilitar, eliminar con
      confirmación). Comprobación en un navegador real: `scripts/infra-tests/ui-8e.sh` (sube y elimina
      un reto desechable; descarga la imagen de Playwright la primera vez). *(Fase 8E)*
- [ ] **Árbol de la Fase 8F:** reconstruir la imagen del frontend. El árbol tiene 52 nodos (20 web,
      17 forense, 15 cripto; 7 nuevos) y ningún reto es más fácil que sus prerrequisitos. El nivel, los
      puntos y la duración de cada nodo salen de su plantilla (`GET /api/labs/templates`): si un nodo
      muestra los valores orientativos (p. ej. "15 min"), su reto no está activo en ese servidor.
      priv-escalation (linux) no está en el árbol. Comprobación en un navegador real, sin cambiar
      nada: `scripts/infra-tests/ui-8f.sh`. Si se cambia la dificultad o los puntos de un reto,
      regenerar el fixture del test de orden con `scripts/infra-tests/export-lab-levels.sh` (con
      `CHECK=1` solo compara) y pasar jest. *(Fase 8F)*
- [ ] **Pistas y guías de la Fase 8G.** Reconstruir backend y frontend. El esquema se aplica solo al
      arrancar (tabla `user_hint_reveals`, columna `user_flags.points_awarded`; idempotente). En este
      orden:
      1. backend nuevo arriba;
      2. `scripts/publish-labs.sh` (todos los retos: cada uno lleva ya `HINTS.json` y SOLUTION.md) y
         `restart backend` → el escáner carga pistas y guías;
      3. `challenges/tree/publish.sh` → pistas (como array JSON) y guías de los 25 retos de descarga;
      4. pre-construir las imágenes de los retos (ver el punto "Obligatorio: pre-construir…"): **cada
         reto con guía se reconstruye una vez**, porque `HINTS.json`/SOLUTION.md ya no entran en el
         contexto de build ni en la clave de caché de la imagen (así nunca acaban dentro del contenedor
         del jugador); después, editar una pista no reconstruye nada;
      5. `bash scripts/infra-tests/check-guides-in-images.sh` → `32 ok, 0 failed, 0 not built`
         (comprueba las imágenes exactas que arrancaría el backend, con `server lab-images`).
      Comprobar también: `curl -s localhost:4000/api/labs/templates | grep -c '"hints"\|"solution_md"'`
      → `0`; en Postgres, toda plantilla activa con pistas las tiene en JSON
      (`select count(*) from lab_templates where hints <> '' and hints not like '[%'` → `0`).
      **Rollback con cuidado:** el backend anterior a 8G publica `hints` y `solution_md` en
      `GET /api/labs/templates`; si se vuelve a él, vaciar antes `solution_md`
      (`UPDATE lab_templates SET solution_md = NULL`; las guías siguen en MinIO). *(Fase 8G)*
- [ ] **Penalización por pistas** (decisión del responsable): con N pistas y k vistas antes de resolver,
      el reto da `round(P × (1 − 0,7 × k / N))` (todas = 30 %; ninguna = 100 %); verlas después de
      resolver no penaliza. Ranking, cofres, requisito de subida e historial suman los puntos
      acreditados; los envíos anteriores a 8G conservan sus puntos (no hay cambio retroactivo). La guía
      (`GET /api/labs/templates/{id}/solution`) solo se sirve a quien resolvió el reto, a su autor o a un
      admin. Comprobación en navegador: `scripts/infra-tests/ui-8g.sh` (crea y borra un jugador
      desechable; necesita `challenges/tree/out/`, que genera `publish.sh`). *(Fase 8G)*
- [ ] **Retos de la comunidad: pistas y guía obligatorias** (desde la Fase 8G). Una subida de un
      usuario sin `HINTS.json` (array JSON con al menos una pista) y SOLUTION.md en la raíz se rechaza
      con 400 antes de gastar una revisión (y el review-worker lo bloquea también). Las subidas del
      admin no lo exigen. En los retos de descarga esos dos ficheros no se publican como artefactos.
      *(Fase 8G)*
- [ ] `challenges/tree/publish.sh` ya toma la red de Postgres/MinIO (`ctf_data_network`); antes
      concatenaba las tres redes del backend y fallaba con "network … not found". *(Fase 8G)*
- [ ] El reto subido `reviewed-portal-de-documentos-aurelia-85827ecf` **no está en git** (solo existe
      en este MinIO local; su flag literal se quitó de los ficheros en 8G y se republicó). Si se lleva
      `minio_data` al servidor, viaja con él ya corregido; si no, no existe allí. *(Fase 8G)*
- [ ] `bash challenges/e2e/community.sh`: subida de la comunidad de punta a punta (llama a la IA de
      verdad: una revisión por ejecución). Desde 8G el reto de prueba lleva pistas y guía, usa
      `COPY . /app` y comprueba que ninguna de las dos acaba dentro del contenedor. *(Fases 8D y 8G)*
- [ ] **Progreso real del árbol (Fase 8H, backend).** Reconstruir el backend (sin cambios de
      esquema). La estructura del árbol va dentro del binario (`backend/internal/labs/skilltree.json`,
      generado desde el árbol del frontend con `scripts/infra-tests/export-skilltree.sh`; jest falla si
      difieren). **Aviso a los jugadores:** los retos fáciles del árbol dejan de estar abiertos por ser
      fáciles; un jugador nuevo solo tiene abiertas las 3 raíces (`basic-web`, cadena de custodia,
      fundamentos de cifrado) y abre el resto resolviendo **algún** prerrequisito o con cofres. Los
      jugadores actuales pierden los retos fáciles que no hayan resuelto ni abierto con cofre (en este
      entorno, `jugador1` pasa de 17 a 3 nodos del árbol abiertos); lo ya resuelto sigue abierto. Un
      reto bloqueado da 403 al arrancarlo, al descargar sus ficheros, al revelar una pista y al enviar
      su flag. Si un admin deshabilita o elimina todos los prerrequisitos de un nodo, el nodo queda
      abierto como raíz. Comprobación: `bash challenges/e2e/tree.sh` (crea y borra un jugador
      desechable; necesita `challenges/tree/out/`). Para dar un reto a mano sin gastar cofres:
      `INSERT INTO user_lab_unlocks (user_id, template_id, source) VALUES (…, …, 'starter')`.
      Rollback: imagen `…-backend:pre-8h` (vuelve a abrir todos los fáciles). *(Fase 8H)*
- [ ] **Progreso real en el mapa (Fase 8H, frontend).** Reconstruir el frontend. Cada nodo muestra el
      estado del jugador (resuelto con check, disponible, bloqueado con candado y el texto "Resuelve
      A o B, o abre un cofre"); ya no hay contadores inventados; las tarjetas de rama muestran
      resueltos/total y los puntos ganados (la tarjeta "Injection" se quitó). La ficha del reto da la
      dirección con su puerto (`http://<ip>:8080`); antes faltaba y un reto en 8080 parecía caído.
      Comprobación en navegador, solo lectura, con una cuenta de jugador:
      `PLAYER=… PLAYER_PASSWORD=… bash scripts/infra-tests/ui-8h.sh` → `10 ok`. *(Fase 8H)*
- [ ] **Usuario de prueba:** `jugador1` ya no existe; el jugador de prueba es `jugador2@ops.range`
      (creado con 0 créditos de cofre a mano antes de que F7 se arreglara en 9A). No llevarlo a
      producción. *(Fase 8H)*
- [ ] **Cofres a 0 (Fase 9A, F7).** Reconstruir el backend; el esquema se migra solo al arrancar
      (`ALTER TABLE users ALTER COLUMN box_credits SET DEFAULT 0` y la columna nueva
      `users.reduce_motion`, ambos idempotentes). Los usuarios **nuevos** nacen con 0 créditos de
      cofre; los existentes **conservan** los suyos (revisar en el servidor quién tiene 400 heredados:
      `SELECT nickname, box_credits FROM users WHERE box_credits > 0`; ponerlos a 0 es decisión del
      responsable, no se hace solo). La fórmula de cofres por puntos cambia para **todos**: menos de
      200 puntos → 0, 200–499 → 1, 500–899 → 2, 900–1399 → 3, desde 1400 → 4 + (puntos − 1400)/600.
      Quien ya hubiera abierto cofres que la nueva fórmula no le da ve 0 disponibles y conserva lo
      abierto (en este entorno solo afectó a `jugador2`: de 1 disponible a 0, sin cofres abiertos).
      Comprobación: `bash challenges/e2e/community-quota.sh` (sección 1: jugador nuevo con 0 cofres y
      solo las 3 raíces). *(Fase 9A)*
- [ ] **Cupo de retos de la comunidad (Fase 9A).** Variable nueva `COMMUNITY_UPLOAD_MAX_UPLOADED`
      (por defecto 5; 0 = sin límite) en `docker-compose.yml`. Cuentan los retos del usuario en
      revisión, publicados y deshabilitados por un admin; los rechazados, fallidos, interrumpidos y
      eliminados no. Con el cupo lleno, la subida (y `metadata`) da 403 antes de leer el cuerpo, sin
      gastar una revisión de IA. Rutas nuevas: `GET /api/labs/community/mine` (todos sus retos con
      estado, también todos los rechazados y fallidos, y el cupo; "deshabilitado" significa solo que
      un admin decidió que no se puede desplegar) y `DELETE /api/labs/community/{id}` (solo el autor; mismo borrado lógico que el admin:
      para instancias, borra ficheros, conserva flags y envíos, fila de auditoría `community.delete`;
      404 para cualquier reto ajeno). Las revisiones en curso no se pueden cancelar. Los admins no
      tienen cupo. Comprobación: `bash challenges/e2e/community-quota.sh` → `41 ok` (sin IA).
      *(Fase 9A)*
- [ ] **Ajuste "menos animaciones" (Fase 9A, backend).** `PATCH /api/auth/me/settings`
      `{"reduce_motion": true|false}` (obligatorio; 400 si falta o trae otros campos) y `GET
      /api/auth/me` lo devuelve. La interfaz que lo usa llega con el frontend de la Fase 9.
      *(Fase 9A)*
- [ ] **Frontend de la Fase 9B ("mis retos" y /ajustes).** Reconstruir el frontend (sin variables
      nuevas). Botón "mis retos" junto a "subir reto" en la pestaña comunidad de /mapa; "ajustes" de la
      barra lateral abre /ajustes con el interruptor "menos animaciones"; la ficha de cada reto muestra una barra de puntos hacia el próximo cofre (bronce/plata/élite) en lugar de "cofre misterioso". Comprobación en navegador (crea
      y borra su propio jugador desechable): `bash scripts/infra-tests/ui-9b.sh` → `21 ok`. Detalle y
      pruebas: `docs/frontend/CHANGELOG.md` y `docs/frontend/TEST_REPORT.md`. Rollback: imagen
      `…-frontend:pre-9b`. *(Fase 9B)*
- [ ] **Escala de la interfaz (Fase 9C).** Reconstruir el frontend. Ranking, eventos, comunidad, recompensas y
      ajustes (su contenido) y login/registro (la página entera) se ven a 1920 como con el zoom del
      navegador al 50 %, y en proporción al ancho por debajo y por encima (1440p, 4K); retos, la
      cabecera y la barra lateral no cambian. Comprobación en navegador, solo lectura:
      `PLAYER=… PLAYER_PASSWORD=… SIZES=1920,1600,1366,2560,3840 bash scripts/infra-tests/ui-9c.sh` →
      `20 ok`. Detalle: `docs/frontend/TEST_REPORT.md` sección 2. Rollback: imagen `…-frontend:pre-9c`. *(Fase 9C)*
- [x] **Reto de prueba "Backup olvidado"** (subido por un admin el 2026-11-21 para probar): no existe
      en el servidor, comprobado el 01/01/2027. En una instalación local donde siga, `labs.sh` da 32/33
      porque su flag está dentro de `server.py`; se borra con `DELETE /api/admin/templates/{id}` o el
      botón eliminar de la pestaña **retos**. *(Fase 9A)*
- [ ] **Rollback de 9A.** La imagen `…-backend:pre-9a` **no basta**: lee `users` con `SELECT *` en un
      struct sin `reduce_motion` y sqlx falla con la columna nueva. Para volver atrás:
      `ALTER TABLE users DROP COLUMN reduce_motion; ALTER TABLE users ALTER COLUMN box_credits SET
      DEFAULT 400;` y después la imagen `:pre-9a` (deducido del escaneo estricto de sqlx; no se probó
      a arrancar la imagen vieja sobre el esquema migrado). *(Fase 9A)*
- [ ] **Pruebas del backend en Windows:** `scripts/infra-tests/go-test.sh` ya no publica el Postgres de
      pruebas en el puerto 55432 del host (los tests entran por la red del contenedor); Windows había
      reservado ese puerto al arrancar (`netsh interface ipv4 show excludedportrange protocol=tcp`).
      *(Fase 9A)*
- [ ] Ningún reto compartido por defecto: compartir uno es decisión del admin
      (`PATCH /api/admin/templates/{id}`, o el botón compartido/dedicado de la pestaña **retos** del
      panel de admin desde la Fase 8E; la antigua página `/templates` ya no existe); todos los que
      funcionan soportan el perfil `strict` (ver `HARDENING_MATRIX.md`). *(Fase 2; Fase 8E)*
- [ ] Un reto tiene **una sola flag**: `POST /api/admin/flags` (botón "+ flag", que solo aparece en
      retos sin flag, como las máquinas subidas con `upload-machine`) rechaza una segunda con 400.
      Antes, una segunda flag daba puntos dos veces en el mismo reto. *(Fase 8E)*

## 8. Corrección de retos oficiales y ciclo de vida de los laboratorios

Cambia retos de descarga (forense-10, forense-42, cripto-22), tres retos de contenedor (csrf-account-takeover,
xss-attack, rce-chain-final) y el backend (prórroga por actividad y cierre al acertar). Ninguna flag, puntuación
ni slug cambia.

**Variables nuevas del backend** (`docker-compose.yml`, con estos valores por defecto):

| Variable | Defecto | Qué hace |
|---|---|---|
| `LAB_EXTEND_MINUTES` | 15 | Minutos que se suman a un laboratorio que llega a su `expires_at` con actividad reciente. `0` desactiva la prórroga. |
| `LAB_EXTEND_ACTIVE_MINUTES` | 5 | Ventana de actividad (latido del frontend, tráfico de la VPN o envío de flag) que da derecho a la prórroga. |
| `LAB_MAX_EXTEND_FACTOR` | 3 | Tope: creación + `factor × ctf.time_limit`… |
| `LAB_MAX_TOTAL_MINUTES` | 240 | …y nunca más de estos minutos desde la creación (se aplica el menor de los dos topes). |

Sin actividad, el laboratorio se cierra al llegar a `expires_at` como antes. En un compartido la prórroga es de
cada usuario. El cierre por inactividad (`LAB_IDLE_MINUTES`) no cambia. Una flag correcta que suma puntos (primer
acierto o mejora de la puntuación) cierra en segundo plano el laboratorio de ese usuario en ese reto. En un compartido solo termina su sesión, y el último en
salir deja el contenedor aparcado `SHARED_EMPTY_GRACE_SECONDS`. La respuesta de `POST /api/flags/submit` trae
`lab_released`. xss-attack no puede marcarse como compartido (el backend lo rechaza con 400): cada jugador
necesita su propio bot.

**Repeticiones y penalización por pistas.** Un reto sigue pudiendo repetirse y nunca paga dos veces: una repetición
solo suma la mejora sobre lo ya conseguido. Desde este cambio, la mejora exige demostrar que se ha vuelto a resolver:
- **Flag fija** (retos de descarga y contenedores sin `ctf.flag_base`): reenviarla se acepta, pero no suma nada ni
  borra las pistas abiertas. Antes, un reto de descarga resuelto con todas las pistas llegaba al 100 % reenviando la
  misma flag.
- **Flag por instancia:** la mejora solo se paga con la flag del contenedor del intento actual ("volver a jugar"
  arranca uno nuevo), y solo si esa flag no salió ya en un intento anterior (volver al mismo contenedor compartido
  no cuenta). La flag de un contenedor anterior responde "Flag already submitted".

**Pasos de publicación** (en este orden):

- [ ] 1. Reconstruir backend y frontend (`docker compose … build backend frontend`).
- [ ] 2. `challenges/tree/publish.sh`: debe terminar sin ninguna línea `FAIL` de `verify.py`. Publica el CSV
      nuevo de forense-10 y las pistas nuevas de forense-42 y cripto-22.
- [ ] 3. `COMPOSE="docker compose -f docker-compose.yml -f docker-compose.server.yml" scripts/publish-labs.sh
      csrf-account-takeover xss-attack rce-chain-final` y pre-construir las tres imágenes (sección 7). La de xss-attack instala Chromium desde Debian: tarda más en construirse y ocupa
      ≈ 1,2 GB sin comprimir. Su límite de memoria sube a 384 MB (pico medido de ≈ 187 MB durante una visita del
      bot, con las restricciones de la plataforma).
- [ ] 4. Reiniciar el backend: lee las etiquetas `ctf.*` (pistas, descripción, memoria) al arrancar.
- [ ] 5. Comprobar en la aplicación: las pistas nuevas, el CSV de forense-10 (cinco eventos, el tercero de
      `auth`), la prórroga de un laboratorio en uso, el cierre del laboratorio al acertar y que se puede abrir
      otro reto a continuación.

### 8.1 Frontend del reto y textos para quien empieza

**Frontend** (se publica con la reconstrucción del paso 1):
- Al acertar, si la respuesta trae `lab_released`, la vista olvida el laboratorio y muestra "Reto resuelto,
  laboratorio cerrado. Ya puedes abrir otro reto."
- Al iniciar un reto con otro laboratorio en marcha (el 400 "already have a running lab"), pregunta "¿Detenerlo y
  abrir este?". Al aceptar, detiene el otro y arranca este.
- Los retos de descarga muestran un bloque «objetivo» con la descripción del reto: qué hay que encontrar y el
  formato exacto de la flag.
- "Mis retos" ofrece "ver motivo" en las subidas rechazadas o fallidas: el mensaje y los hallazgos de la revisión.
- Títulos corregidos: forense-34 «Mensaje cifrado en un registro», forense-38 «Metadatos de un documento» y
  cripto-21 «Cifrado por rotación».

**Textos** (ninguna flag, puntuación ni slug cambia):
- **Retos de descarga.** Las 25 descripciones dicen qué se recibe, qué hay que encontrar y el formato exacto de la
  flag. Las pistas se reescribieron para principiantes.
  - Diez retos tienen pistas nuevas añadidas al final:
    - forense-40, cripto-22: de 2 a 3;
    - forense-20, forense-27, cripto-30, cripto-4, cripto-0, cripto-3, cripto-1: de 1 a 2;
    - cripto-13: de 1 a 3.
  - Las pistas ya abiertas se guardan por posición y la penalización total sigue siendo el 30 %. Quien ya abrió
    pistas en esos retos paga ahora menos por cada una.
  - El texto cifrado de cripto-22 ya no dice "LA BANDERA ES VIGENERE ROTO", que llevaba a enviar la frase en
    lugar de la clave.
- **Laboratorios de contenedor.** Pistas reescritas en forensic-file-analysis, digital-footprint,
  endpoint-enumeration, ssti-template-vault, xxe-file-disclosure e insecure-deserialization. La etiqueta
  `ctf.hints` de idor-user-vault y ssrf-internal-probe vuelve a coincidir con su `HINTS.json`. En la etiqueta, `$`
  va escapado como `\$`: antes Docker convertía `_$$ND_FUNC$$_` en `_ND_FUNC_`.
- **Introducciones** (`challenge-intros.ts`): metas concretas en los retos donde eran vagas.

**Pasos de publicación** (además de los de arriba):

- [ ] 1. `challenges/tree/publish.sh` (paso 2 de arriba): publica las descripciones, las pistas y el `cifrado.txt`
      nuevo de cripto-22.
- [ ] 2. `COMPOSE="docker compose -f docker-compose.yml -f docker-compose.server.yml" scripts/publish-labs.sh
      forensic-file-analysis digital-footprint endpoint-enumeration ssti-template-vault xxe-file-disclosure
      insecure-deserialization idor-user-vault ssrf-internal-probe` y pre-construir sus imágenes (sección 7). Solo
      cambian textos, el código de los laboratorios no.
- [ ] 3. Reiniciar el backend y comprobar las pistas nuevas en uno de esos laboratorios y en un reto de descarga
      (con su bloque «objetivo»).
