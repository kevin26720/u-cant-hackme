#!/usr/bin/env bash
# =============================================================================
# vpn-components-test.sh - RNF-03 criterio 3 para los componentes que faltaban:
# BACKEND y PKI (los nodos y HAProxy ya los cubre vpn-availability-test.sh).
# Cluster (3 nodos + HAProxy) y plataforma (backend) ya levantados.
#
# K1 (backend): con un tunel real activo, se mata el proceso del backend con
#    kill -9 del PID del host (NO docker stop/kill: la API de Docker lo marca como
#    parada manual y desactiva el reinicio automatico). Se mide:
#      K1a  Docker lo reinicia solo (RestartCount sube y vuelve a Running), en <= 60 s
#      K1b  vuelve a responder HTTP en 127.0.0.1:4000, en <= 60 s
#      K1c  el tunel del cliente no pierde pings durante la caida (el camino de datos
#           no depende del backend)
# K2 (PKI), SOBRE UNA COPIA del volumen (nunca sobre el real):
#      K2a  re-ejecutar init-pki.sh sobre una PKI intacta no cambia la CA ni los archivos
#      K2b  con un archivo clave ausente (crl.pem) y certificados de usuario emitidos,
#           aborta (codigo != 0), avisa y no toca nada (antes borraba todo y creaba una
#           CA nueva, invalidando los certificados; corregido el 14/12/2026)
#      K2c  PKI_FORCE_REINIT=1 permite la reinicializacion deliberada
#      K2d  una PKI a medias SIN certificados de usuario se reconstruye sola
#           (primer arranque interrumpido), como antes
#
# Uso: scripts/vpn-tests/vpn-components-test.sh
# Variables: INIT_PKI_SCRIPT (script alternativo para K2), BACKEND (zzzizzztemazziberzeguridad-backend-1), HAP, RAM_MIN_MB, OUT,
#            THRESHOLD_S (60)
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

THRESHOLD_S="${THRESHOLD_S:-60}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
BACKEND="${BACKEND:-zzzizzztemazziberzeguridad-backend-1}"
BACKEND_URL="${BACKEND_URL:-http://127.0.0.1:4000/}"
HAP="${HAP:-cibersistema-haproxy-lb}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-componentes-backend-pki.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1comp_pki"
TMP_VOL2="a1comp_pki2"
CL="a1comp-cliente"
CN="a1comp-cli"
NET="ctf_app_network"

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
T_START=$(date +%s)

backend_running() { [ "$(docker inspect -f '{{.State.Running}}' "$BACKEND" 2>/dev/null | tr -d '\r')" = "true" ]; }
http_up() { local c; c=$(curl -s -o /dev/null -m 2 -w '%{http_code}' "$BACKEND_URL" 2>/dev/null); [ -n "$c" ] && [ "$c" != "000" ]; }

cleanup() {
  docker rm -f "$CL" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" "$TMP_VOL2" >/dev/null 2>&1
  if ! backend_running; then log "limpieza: $BACKEND no estaba Running; arrancando"; docker start "$BACKEND" >/dev/null 2>&1; fi
  log "limpieza: $BACKEND Running=$(docker inspect -f '{{.State.Running}}' "$BACKEND" 2>/dev/null | tr -d '\r')"
  log "[$(now)] limpieza terminada (contenedor a1comp-* y volumenes de prueba eliminados)"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999
}
el() { awk -v a="$1" -v b="$(date +%s.%N)" 'BEGIN{printf "%.1f", b-a}'; }

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}

log "=== vpn-components-test.sh (RNF-03.3: backend y PKI)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
f=$(free_mb); log "RAM libre ${f} MB"; [ "$f" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente; abortando"; exit 2; }
backend_running || { log "$BACKEND no esta Running; abortando"; exit 1; }
http_up || { log "el backend no responde en $BACKEND_URL; abortando"; exit 1; }
log "Politica de reinicio del backend: $(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$BACKEND" | tr -d '\r')  RestartCount inicial=$(docker inspect -f '{{.RestartCount}}' "$BACKEND" | tr -d '\r')"

docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN" nopass 2>&1 | tail -n 2 | raw
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/c.ovpn <<EOF
client
dev tun
proto tcp
remote $HAP 1194
connect-retry 1 5
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
verb 3
ca /pki/ca.crt
cert /pki/issued/$CN.crt
key /pki/private/$CN.key
tls-crypt /pki/tls-crypt.key
EOF"

# ---------------- K1: caida del backend con un tunel activo ----------------
log ""; log "######## K1 - caida del proceso del backend, recuperacion automatica  $(now) ########"
docker run -d --name "$CL" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c '
  openvpn --config /pki/c.ovpn --log /tmp/ovpn.log &
  while :; do
    ip=$(ip -4 -o addr show tun0 2>/dev/null | awk "{print \$4}" | cut -d/ -f1)
    if [ -n "$ip" ]; then
      if ping -c1 -W1 "${ip%.*}.1" >/dev/null 2>&1; then echo "$(cut -d" " -f1 /proc/uptime) OK"; else echo "$(cut -d" " -f1 /proc/uptime) FAIL"; fi
    else echo "$(cut -d" " -f1 /proc/uptime) NOTUN"; fi
    sleep 0.3
  done >> /tmp/mon.log' | raw
for k in $(seq 1 60); do docker exec "$CL" tail -n1 /tmp/mon.log 2>/dev/null | grep -q " OK" && break; sleep 2; done
docker exec "$CL" tail -n1 /tmp/mon.log 2>/dev/null | grep -q " OK" && UP=0 || UP=1
check "K0" "el cliente establece el tunel antes de la caida del backend" "$UP"
[ "$UP" = 0 ] || exit 1
MARK=$(docker exec "$CL" sh -c 'wc -l < /tmp/mon.log' | tr -d '\r')

RC0=$(docker inspect -f '{{.RestartCount}}' "$BACKEND" | tr -d '\r')
BPID=$(docker inspect -f '{{.State.Pid}}' "$BACKEND" | tr -d '\r')
TK=$(date +%s.%N)
log "muerte del proceso del backend (kill -9 del PID real $BPID desde el host; RestartCount=$RC0)"
docker run --rm --pid=host --privileged --user root --entrypoint sh "$IMAGE" -c "kill -9 $BPID" | raw
AUTO=""; HTTP=""
for k in $(seq 1 240); do
  RC=$(docker inspect -f '{{.RestartCount}}' "$BACKEND" 2>/dev/null | tr -d '\r'); RC="${RC:-$RC0}"
  if [ -z "$AUTO" ] && [ "$RC" -gt "$RC0" ] && backend_running; then AUTO=$(el "$TK"); fi
  if [ -n "$AUTO" ] && http_up; then HTTP=$(el "$TK"); break; fi
  sleep 0.5
done
OK_A=1; [ -n "$AUTO" ] && awk -v v="$AUTO" -v t="$THRESHOLD_S" 'BEGIN{exit !(v<=t)}' && OK_A=0
check "K1a" "Docker reinicia el backend solo (sin intervencion) en ${AUTO:-NA} s (umbral ${THRESHOLD_S} s)" "$OK_A" "RestartCount $RC0 -> ${RC:-?}"
OK_B=1; [ -n "$HTTP" ] && awk -v v="$HTTP" -v t="$THRESHOLD_S" 'BEGIN{exit !(v<=t)}' && OK_B=0
check "K1b" "el backend vuelve a responder HTTP en ${HTTP:-NA} s" "$OK_B"
sleep 3
FAILS=$(docker exec "$CL" sh -c "tail -n +$((MARK+1)) /tmp/mon.log | grep -c -v ' OK'" | tr -d '\r')
SAMPLES=$(docker exec "$CL" sh -c "tail -n +$((MARK+1)) /tmp/mon.log | wc -l" | tr -d '\r')
check "K1c" "el tunel del cliente no pierde pings mientras el backend esta caido ($SAMPLES muestras)" "$([ "$FAILS" = 0 ] && echo 0 || echo 1)" "muestras no OK: $FAILS"
docker rm -f "$CL" >/dev/null 2>&1

# ---------------- K2: PKI, siempre sobre copias ----------------
# Se prueba el init-pki.sh DEL REPOSITORIO montado sobre el de la imagen (la imagen se reconstruye al desplegar).
log ""; log "######## K2 - PKI: init-pki.sh del repositorio sobre copias del volumen  $(now) ########"
SCRIPT_W="${INIT_PKI_SCRIPT:-$(cd "$REPO/openvpn-cluster" && pwd -W 2>/dev/null || pwd)/init-pki.sh}"   # INIT_PKI_SCRIPT: ruta de otro script (para la mutacion)
fp() { docker run --rm -v "$1":/pki:ro --entrypoint sh "$IMAGE" -c 'openssl x509 -in /pki/ca.crt -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2' | tr -d '\r'; }
tree_hash() { docker run --rm -v "$1":/pki:ro --entrypoint sh "$IMAGE" -c 'cd /pki && find . -type f ! -name "*.ovpn" | sort | xargs sha256sum | sha256sum | cut -d" " -f1' | tr -d '\r'; }
run_init() {  # run_init <volumen> [VAR=valor ...]: salida en INIT_OUT, codigo en INIT_RC
  local v="$1"; shift
  local envs=(); for e in "$@"; do envs+=(-e "$e"); done
  INIT_OUT=$(docker run --rm "${envs[@]}" -v "$v":/pki -v "$SCRIPT_W":/usr/local/bin/init-pki.sh:ro --entrypoint /usr/local/bin/init-pki.sh "$IMAGE" 2>&1); INIT_RC=$?
  echo "$INIT_OUT" | tail -n 4 | tr -d '\r' | raw; log "        (codigo de salida $INIT_RC)"
}
copy_vol() { docker volume create "$2" >/dev/null; docker run --rm --memory 64m -v "$1":/src:ro -v "$2":/pki --entrypoint sh "$IMAGE" -c "cp -a /src/. /pki/ && $3"; }

FP0=$(fp "$TMP_VOL"); TH0=$(tree_hash "$TMP_VOL")
log "copia intacta: CA sha256=$FP0"
run_init "$TMP_VOL"
FP1=$(fp "$TMP_VOL"); TH1=$(tree_hash "$TMP_VOL")
check "K2a" "init-pki.sh sobre una PKI intacta no cambia la CA ni los archivos" "$([ "$INIT_RC" = 0 ] && [ -n "$FP0" ] && [ "$FP0" = "$FP1" ] && [ "$TH0" = "$TH1" ] && echo 0 || echo 1)"

# K2b: crl.pem ausente CON certificados de usuario emitidos: debe abortar sin tocar nada
copy_vol "$TMP_VOL" "$TMP_VOL2" 'rm -f /pki/crl.pem' || { log "fallo preparando la copia 2"; exit 1; }
FPB=$(fp "$TMP_VOL2"); THB=$(tree_hash "$TMP_VOL2")
run_init "$TMP_VOL2"
FPA=$(fp "$TMP_VOL2"); THA=$(tree_hash "$TMP_VOL2")
check "K2b" "con crl.pem ausente y certificados de usuario, aborta (codigo != 0), avisa y no toca nada" "$([ "$INIT_RC" != 0 ] && echo "$INIT_OUT" | grep -q "\[ERROR\]" && [ "$FPB" = "$FPA" ] && [ "$THB" = "$THA" ] && echo 0 || echo 1)" "CA antes=$FPB despues=$FPA; arbol igual=$([ "$THB" = "$THA" ] && echo si || echo no)"

# K2c: reinicializacion deliberada con PKI_FORCE_REINIT=1 (sobre la misma copia)
run_init "$TMP_VOL2" PKI_FORCE_REINIT=1
FPC=$(fp "$TMP_VOL2")
check "K2c" "con PKI_FORCE_REINIT=1 si reinicializa (CA nueva, codigo 0)" "$([ "$INIT_RC" = 0 ] && [ -n "$FPC" ] && [ "$FPC" != "$FPB" ] && echo 0 || echo 1)" "CA antes=$FPB despues=$FPC"

# K2d: primer arranque interrumpido (sin certificados de usuario, crl.pem ausente): se reconstruye sola, como antes
docker volume rm -f "$TMP_VOL2" >/dev/null 2>&1
copy_vol "$TMP_VOL" "$TMP_VOL2" 'rm -f /pki/crl.pem; find /pki/issued -type f ! -name "server-node*.crt" -delete' || { log "fallo preparando la copia 3"; exit 1; }
FPD0=$(fp "$TMP_VOL2")
run_init "$TMP_VOL2"
FPD1=$(fp "$TMP_VOL2")
check "K2d" "PKI a medias SIN certificados de usuario (primer arranque interrumpido) se reconstruye sola" "$([ "$INIT_RC" = 0 ] && [ -n "$FPD1" ] && [ "$FPD1" != "$FPD0" ] && echo 0 || echo 1)"

for n in 1 2 3; do log "node$n: $(docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$n" | tr -d '\r')"; done
log "=== Resumen: PASS=$PASS_N FAIL=$FAIL_N  duracion=$(( $(date +%s) - T_START )) s ==="
[ "$FAIL_N" -eq 0 ]
