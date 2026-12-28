#!/usr/bin/env bash
# =============================================================================
# vpn-node-pki-test.sh - RNF-05 criterio 4 (separacion de la llave de la CA) sobre el cluster REAL.
#
# Desde el 16/12/2026 los nodos OpenVPN no montan el volumen de la PKI (ahi esta private/ca.key): cada uno monta
# el suyo (nodeN_pki) con solo su material, y el backend copia la CRL a esos volumenes al revocar. Esta prueba
# comprueba que esa separacion no rompe el servicio:
#   N0  init-pki.sh del repositorio rellena los volumenes de nodo: al ACTUALIZAR una PKI existente (copia de la real)
#       y en una instalacion DESDE CERO (volumenes temporales; no toca los reales)
#   N1  cada volumen de nodo contiene exactamente su material (ni ca.key, ni private/, ni la llave de otro nodo)
#   N2  la CRL de cada volumen de nodo es la de la PKI
#   N3  con ese material dos clientes de prueba (PKI temporal, copia de la real) conectan por HAProxy
#   N4  tras revocar a uno y dejar la CRL nueva en los volumenes de los nodos (mismo procedimiento que el backend:
#       archivo temporal en la misma carpeta + rename) y cortar su sesion, el nodo lo rechaza al reintentar
#       ("certificate revoked"), SIN reiniciar ningun nodo, y el otro cliente sigue conectado
# Mutacion: MUTATE=1 no copia la CRL a los nodos; N4 debe fallar (el revocado volveria a entrar).
# Alcance: el codigo Go que copia la CRL (PublishCRL / RevokeCert) lo cubren las pruebas unitarias del backend; aqui se
# reproduce su procedimiento. Al terminar se restaura la CRL real en los volumenes de los nodos y se borran los
# clientes y el volumen temporal (trap). No toca la PKI real.
# Uso: scripts/vpn-tests/vpn-node-pki-test.sh      Variables: OUT, MUTATE, THRESHOLD_S (60)
# Codigo de salida: 0 si no hay FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

THRESHOLD_S="${THRESHOLD_S:-60}"
MUTATE="${MUTATE:-0}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-pki-por-nodo.txt}"
[ "$MUTATE" = "1" ] && OUT="${OUT%.txt}-mutacion.txt"

IMAGE="openvpn-hardened:latest"
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
SRC_VOL="${COMPOSE_PREFIX}_shared_pki"
VOL_PREFIX="${COMPOSE_PREFIX}_node"   # + N + _pki
TMP_VOL="a7np_pki"
PFX="a7np-c"
NET="ctf_app_network"
HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); log "PASS  $1  $2"; }
bad() { FAIL=$((FAIL+1)); log "FAIL  $1  $2"; }
T_START=$(date +%s)

# Copia atomica de un crl.pem a la carpeta de un volumen de nodo (igual que backend/internal/vpn PublishCRL).
publish_crl() {  # $1 = volumen origen del crl (carpeta /s/crl.pem), $2 = n
  docker run --rm -v "$1":/s:ro -v "${VOL_PREFIX}$2_pki":/d --entrypoint sh "$IMAGE" -c 'cp /s/crl.pem /d/.crl-tmp && chmod 644 /d/.crl-tmp && mv -f /d/.crl-tmp /d/crl.pem'
}
cleanup() {
  log "[$(now)] LIMPIEZA: se restaura la CRL real en los volumenes de los nodos"
  for n in "${NODES[@]}"; do publish_crl "$SRC_VOL" "$n" >/dev/null 2>&1; done
  for i in 1 2; do docker rm -f "$PFX$i" >/dev/null 2>&1; done
  docker volume rm -f "$TMP_VOL" a7np_up a7np_up1 a7np_up2 a7np_up3 a7np_fr a7np_fr1 a7np_fr2 a7np_fr3 >/dev/null 2>&1
  log "[$(now)] limpieza terminada"
}
trap cleanup EXIT

node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
restarts() { for n in "${NODES[@]}"; do docker inspect -f '{{.RestartCount}}' "cibersistema-openvpn-node$n" | tr -d '\r'; done | tr '\n' ','; }
cx() { local c="$1"; shift; docker exec "$PFX$c" "$@"; }
last_ok() { cx "$1" tail -n 1 /tmp/mon.log 2>/dev/null | tr -d '\r' | grep -q " OK "; }
serving_node() { local n; for n in "${NODES[@]}"; do docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$PFX$1[^0-9]" /run/openvpn-status.log 2>/dev/null && { echo "$n"; return 0; }; done; return 1; }
sha_vol() { docker run --rm -v "$1":/v:ro --entrypoint sh "$IMAGE" -c "sha256sum /v/$2 | cut -d' ' -f1" | tr -d '\r'; }

log "=== vpn-node-pki-test.sh (RNF-05.4 llave de la CA fuera de los nodos)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | THRESHOLD_S=$THRESHOLD_S MUTATE=$MUTATE"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
RC_BEFORE=$(restarts); log "RestartCount de los nodos antes: $RC_BEFORE"

# ---- N0 init-pki.sh del repositorio rellena los volumenes de nodo --------------
log ""; log "--- N0: init-pki.sh del repositorio (montado sobre el de la imagen) con volumenes de nodo temporales ---"
SCRIPT_W="$(cd "$REPO/openvpn-cluster" && pwd -W 2>/dev/null || pwd)/init-pki.sh"
run_init() {  # $1 = volumen de la PKI, $2 = prefijo de los volumenes de nodo
  docker run --rm -v "$1":/pki -v "$2"1:/nodes/node1 -v "$2"2:/nodes/node2 -v "$2"3:/nodes/node3 \
    -v "$SCRIPT_W":/usr/local/bin/init-pki.sh:ro --entrypoint /usr/local/bin/init-pki.sh "$IMAGE" 2>&1
}
list_vol() { docker run --rm -v "$1":/v:ro --entrypoint sh "$IMAGE" -c 'ls -A /v' | tr -d '\r' | sort | tr '\n' ' '; }
want_of() { printf '%s\n' ca.crt crl.pem dh.pem tls-crypt.key "server-node$1.crt" "server-node$1.key" | sort | tr '\n' ' '; }
check_nodes() {  # $1 = etiqueta, $2 = volumen PKI, $3 = prefijo de nodos
  local n good=1 fp_pki fp_n
  fp_pki=$(sha_vol "$2" ca.crt)
  for n in 1 2 3; do
    [ "$(list_vol "$3$n")" = "$(want_of $n)" ] || { good=0; log "   node$n: $(list_vol "$3$n")"; }
    [ "$(sha_vol "$3$n" ca.crt)" = "$fp_pki" ] && [ "$(sha_vol "$3$n" "server-node$n.key")" = "$(sha_vol "$2" "server-node$n.key")" ] || good=0
  done
  if [ "$good" = 1 ]; then ok "$1" "los 3 volumenes de nodo tienen solo su material, con el mismo ca.crt y la misma llave de nodo que la PKI"; else bad "$1" "los volumenes de nodo no coinciden con lo esperado"; fi
}
docker volume create a7np_up >/dev/null; docker volume create a7np_fr >/dev/null
for i in 1 2 3; do docker volume create a7np_up$i >/dev/null; docker volume create a7np_fr$i >/dev/null; done
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v a7np_up:/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/'
OUT_UP=$(run_init a7np_up a7np_up); RC_UP=$?
echo "$OUT_UP" | grep -E "INFO|ERROR|WARN" | tee -a "$OUT" >/dev/null
if [ "$RC_UP" = 0 ]; then ok "N0a" "actualizacion: init-pki.sh sobre una PKI existente termina bien"; else bad "N0a" "actualizacion: init-pki.sh fallo (codigo $RC_UP)"; fi
check_nodes "N0b" a7np_up a7np_up
H1=$(sha_vol a7np_up1 crl.pem); run_init a7np_up a7np_up >/dev/null; [ "$(sha_vol a7np_up1 crl.pem)" = "$H1" ] && ok "N0c" "es idempotente: repetirlo no cambia los volumenes de nodo" || bad "N0c" "repetirlo cambio los volumenes de nodo"
OUT_FR=$(run_init a7np_fr a7np_fr); RC_FR=$?
echo "$OUT_FR" | grep -E "INFO|SUCCESS|ERROR" | tail -n 5 | tee -a "$OUT" >/dev/null
if [ "$RC_FR" = 0 ]; then ok "N0d" "instalacion desde cero: se crea la CA y termina bien"; else bad "N0d" "instalacion desde cero fallo (codigo $RC_FR)"; fi
check_nodes "N0e" a7np_fr a7np_fr
NOKEY=$(for v in a7np_fr1 a7np_fr2 a7np_fr3 a7np_up1 a7np_up2 a7np_up3; do docker run --rm -v "$v":/v:ro --entrypoint sh "$IMAGE" -c 'find /v -name "ca.key" -o -name private' ; done | tr -d '\r' | wc -l)
[ "$NOKEY" = 0 ] && ok "N0f" "ningun volumen de nodo (instalado o actualizado) contiene ca.key ni private/" || bad "N0f" "aparecen $NOKEY entradas ca.key/private en volumenes de nodo"
docker volume rm -f a7np_up a7np_up1 a7np_up2 a7np_up3 a7np_fr a7np_fr1 a7np_fr2 a7np_fr3 >/dev/null 2>&1

# ---- N1 contenido de los volumenes de nodo ------------------------------------
log ""; log "--- N1: contenido de los volumenes de nodo ---"
for n in "${NODES[@]}"; do
  V="${VOL_PREFIX}${n}_pki"
  LIST=$(docker run --rm -v "$V":/v:ro --entrypoint sh "$IMAGE" -c 'ls -A /v' | tr -d '\r' | sort | tr '\n' ' ')
  WANT=$(printf '%s\n' ca.crt crl.pem dh.pem tls-crypt.key "server-node$n.crt" "server-node$n.key" | sort | tr '\n' ' ')
  log "node$n ($V): $LIST"
  if [ "$LIST" = "$WANT" ]; then ok "N1" "node$n: su volumen tiene exactamente su material (sin ca.key, sin private/, sin la llave de otro nodo)"
  else bad "N1" "node$n: esperaba [$WANT] y hay [$LIST]"; fi
done

# ---- N2 CRL de los volumenes = CRL de la PKI ----------------------------------
log ""; log "--- N2: la CRL de cada nodo es la de la PKI ---"
REF=$(sha_vol "$SRC_VOL" crl.pem)
for n in "${NODES[@]}"; do
  H=$(sha_vol "${VOL_PREFIX}${n}_pki" crl.pem)
  if [ "$H" = "$REF" ]; then ok "N2" "node$n: crl.pem identica a la de la PKI (${H:0:12})"; else bad "N2" "node$n: crl.pem distinta (${H:0:12} frente a ${REF:0:12})"; fi
done

# ---- N3 dos clientes conectan --------------------------------------------------
log ""; log "--- N3: clientes de prueba (PKI temporal, copia de la real) conectan por HAProxy ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
for i in 1 2; do
  docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$PFX$i" nopass >/dev/null 2>&1
  docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/c$i.ovpn <<EOF
client
dev tun
proto tcp
remote $HAPROXY 1194
resolv-retry infinite
connect-retry 1 5
connect-timeout 10
hand-window 15
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
verb 3
ca /pki/ca.crt
cert /pki/issued/$PFX$i.crt
key /pki/private/$PFX$i.key
tls-crypt /pki/tls-crypt.key
EOF"
  docker run -d --name "$PFX$i" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c "
    openvpn --config /pki/c$i.ovpn --log /tmp/ovpn.log &
    while :; do
      u=\$(cut -d' ' -f1 /proc/uptime)
      ip=\$(ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1)
      if [ -n \"\$ip\" ]; then
        if ping -c1 -W1 \"\${ip%.*}.1\" >/dev/null 2>&1; then echo \"\$u OK \$ip\"; else echo \"\$u FAIL \$ip\"; fi
      else echo \"\$u NOTUN -\"; sleep 0.5; fi
      sleep 0.3
    done >> /tmp/mon.log" >/dev/null
done
t=0; while [ "$t" -lt 120 ]; do last_ok 1 && last_ok 2 && break; sleep 3; t=$((t+3)); done
if last_ok 1 && last_ok 2; then ok "N3" "los 2 clientes conectaron y alcanzan el servidor del tunel con nodos que solo ven su propio volumen (${t} s)"
else bad "N3" "no conectaron en 120 s"; exit 1; fi
sleep 6
N2_SERV=$(serving_node 2); log "c2 (el que se revocara) lo atiende node$N2_SERV; c1 lo atiende node$(serving_node 1)"
[ -n "$N2_SERV" ] || { bad "N3" "c2 no figura en ningun nodo"; exit 1; }

# ---- N4 revocacion con CRL propagada -------------------------------------------
log ""; log "--- N4: revocar c2, dejar la CRL nueva en los volumenes de los nodos y cortar su sesion ---"
docker run --rm -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "/usr/share/easy-rsa/easyrsa revoke $PFX""2 >/dev/null 2>&1; /usr/share/easy-rsa/easyrsa gen-crl >/dev/null 2>&1"
NEWREF=$(sha_vol "$TMP_VOL" crl.pem)
if [ "$NEWREF" != "$REF" ]; then ok "N4a" "la CRL temporal cambio tras revocar (${REF:0:12} -> ${NEWREF:0:12})"; else bad "N4a" "la CRL no cambio al revocar"; fi
if [ "$MUTATE" = "1" ]; then
  log "MUTACION: no se copia la CRL nueva a los volumenes de los nodos"
else
  for n in "${NODES[@]}"; do publish_crl "$TMP_VOL" "$n" || bad "N4b" "no se pudo publicar la CRL en node$n"; done
  for n in "${NODES[@]}"; do [ "$(sha_vol "${VOL_PREFIX}${n}_pki" crl.pem)" = "$NEWREF" ] || bad "N4b" "node$n no tiene la CRL nueva"; done
fi
T0=$(date +%s)
docker exec "cibersistema-openvpn-node$N2_SERV" sh -c "printf 'kill $PFX""2\nquit\n' | nc -w 2 127.0.0.1 7505" 2>&1 | tr -d '\r' | grep -i "success" | head -1 | tee -a "$OUT"
# El cliente reintenta (connect-retry): con la CRL nueva el nodo debe rechazarlo, sin reiniciar nada.
SEEN=1
for k in $(seq 1 24); do
  for n in "${NODES[@]}"; do docker logs --since "$T0" "cibersistema-openvpn-node$n" 2>&1 | grep -q "certificate revoked: CN=$PFX""2" && SEEN=0; done
  [ "$SEEN" = 0 ] && break; sleep 5
done
sleep 5
STILL=1; last_ok 2 && STILL=0
if [ "$SEEN" = 0 ]; then ok "N4c" "un nodo registra 'certificate revoked: CN=${PFX}2' al reintentar (la CRL nueva llego por el volumen del nodo)"; else bad "N4c" "ningun nodo rechazo a ${PFX}2 como revocado"; fi
if [ "$STILL" = 1 ]; then ok "N4d" "c2 (revocado) no recupera el tunel"; else bad "N4d" "c2 (revocado) volvio a conectar"; fi
if last_ok 1; then ok "N4e" "c1 sigue conectado"; else bad "N4e" "c1 perdio el tunel"; fi
RC_AFTER=$(restarts)
if [ "$RC_AFTER" = "$RC_BEFORE" ]; then ok "N4f" "ningun nodo se reinicio (RestartCount $RC_AFTER)"; else bad "N4f" "los nodos se reiniciaron ($RC_BEFORE -> $RC_AFTER)"; fi

log ""
log "=== Resumen: PASS=$PASS FAIL=$FAIL  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL" -eq 0 ]
