#!/usr/bin/env bash
# =============================================================================
# vpn-splittunnel-test.sh - Prueba de tunel dividido (RNF-13).
# Cluster: 3 nodos OpenVPN + HAProxy, ya levantados.
#
# Criterios de RNF-13 y comprobaciones:
#   Criterio 1 (navegacion/resolucion igual que sin tunel):
#     C1.a  el servidor NO empuja redirect-gateway (ni def1/bypass-dhcp)
#     C1.b  el servidor NO empuja dhcp-option DNS / DOMAIN (ni dns)
#     C1.c  /etc/resolv.conf del cliente identico antes y despues de conectar
#     C1.d  la ruta hacia una direccion externa (1.1.1.1) sale por eth0, no por tun
#     C1.e  el cliente alcanza una direccion fuera del tunel (puerta de enlace
#           de la red Docker) con el tunel arriba
#     C1.f  (informativo, no cuenta) resolucion de un nombre antes/despues si
#           el contenedor tiene salida a Internet
#   Criterio 2 (solo la ruta de laboratorios; ruta predeterminada intacta):
#     C2.a  el servidor empuja exactamente una ruta: 172.20.0.0 255.255.0.0
#     C2.b  la ruta predeterminada despues de conectar es igual a la de antes
#           y no usa tun
#     C2.c  172.20.0.0/16 va por tun
#     C2.d  las unicas rutas agregadas por el tunel (dev tun) son la subred del
#           tunel (kernel) y 172.20.0.0/16
#
# No modifica la PKI existente: copia el volumen de PKI a un volumen temporal,
# emite alli el certificado de prueba y lo borra al terminar. No toca la
# configuracion del repositorio ni detiene ningun nodo.
#
# Uso: scripts/vpn-tests/vpn-splittunnel-test.sh
# Variables: RAM_MIN_MB (1536), OUT (archivo de salida cruda)
# Codigo de salida: 0 si todo PASS, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

RAM_MIN_MB="${RAM_MIN_MB:-1536}"
LAB_NET="172.20.0.0"; LAB_MASK="255.255.0.0"; LAB_CIDR="172.20.0.0/16"
EXT_IP="1.1.1.1"
EXT_NAME="example.com"

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-splittunnel.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1st_pki"
CLIENT="a1st-client"
CN="a1st-client"
NET="ctf_app_network"
HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  docker rm -f "$CLIENT" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedor y volumen de prueba eliminados)"
}
trap cleanup EXIT

# ---- RAM ---------------------------------------------------------------------
free_mb() {
  local kb
  kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); return; fi
  awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999
}
ram_check() {
  local tries=0 f
  while :; do
    f=$(free_mb)
    if [ "$f" -ge "$RAM_MIN_MB" ]; then log "[$(now)] RAM libre ${f} MB (>= ${RAM_MIN_MB}): OK ($1)"; return 0; fi
    log "[$(now)] RAM libre ${f} MB < ${RAM_MIN_MB}: PAUSA antes de '$1'"
    tries=$((tries+1)); [ $tries -gt 40 ] && { log "RAM insuficiente tras 10 min; abortando"; exit 2; }
    sleep 15
  done
}

# ---- utilidades --------------------------------------------------------------
cexec() { docker exec "$CLIENT" "$@" | tr -d '\r'; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}

# ---- preparacion -------------------------------------------------------------
log "=== vpn-splittunnel-test.sh (RNF-13)  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
ram_check "preparacion"
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done

log "--- PKI temporal (copia del volumen $SRC_VOL; la PKI original no se modifica) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN" nopass 2>&1 | tail -n 4 | raw
# Perfil equivalente al de backend/internal/vpn/vpn.go (OvpnConfig), con remote = HAProxy.
# Sin "pull-filter": el cliente acepta todo lo que el servidor empuje.
docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/client.ovpn <<EOF
client
dev tun
proto tcp
remote $HAPROXY 1194
resolv-retry infinite
${CLIENT_EXTRA:-}
connect-retry 1 5
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
tls-cipher TLS-ECDHE-RSA-WITH-AES-256-GCM-SHA384:TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384:TLS-DHE-RSA-WITH-AES-256-GCM-SHA384
verb 3
ca /pki/ca.crt
cert /pki/issued/$CN.crt
key /pki/private/$CN.key
tls-crypt /pki/tls-crypt.key
EOF"

log "--- cliente de prueba (128m, NET_ADMIN, /dev/net/tun), aun SIN tunel ---"
docker run -d --name "$CLIENT" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
  -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c 'sleep 3600' | raw

# ---- estado ANTES del tunel --------------------------------------------------
DEF_BEFORE=$(cexec ip -4 route show default)
RESOLV_BEFORE=$(cexec cat /etc/resolv.conf)
GW=$(echo "$DEF_BEFORE" | awk '/^default/ {print $3; exit}')
NAME_BEFORE=$(cexec sh -c "getent hosts $EXT_NAME 2>/dev/null | head -n1")
log "Ruta predeterminada antes: $DEF_BEFORE"
log "Puerta de enlace de la red Docker: ${GW:-?}"
log "resolv.conf antes:"; echo "$RESOLV_BEFORE" | raw
log "Resolucion de $EXT_NAME antes: ${NAME_BEFORE:-<sin resolucion>}"
if [ -z "$GW" ]; then log "No se pudo determinar la puerta de enlace; abortando"; exit 1; fi

# ---- conexion ----------------------------------------------------------------
log "--- conectando ---"
docker exec -d "$CLIENT" sh -c 'openvpn --config /pki/client.ovpn --log /tmp/ovpn.log'
UP=1
for i in $(seq 1 60); do
  if cexec grep -q "Initialization Sequence Completed" /tmp/ovpn.log 2>/dev/null; then UP=0; break; fi
  sleep 2
done
if [ "$UP" != "0" ]; then
  log "El cliente no conecto en 2 min. Log del cliente:"; cexec tail -n 30 /tmp/ovpn.log | raw; exit 1
fi
sleep 3
log "Cliente conectado. Mensaje PUSH recibido:"
PUSH=$(cexec grep "PUSH: Received control message" /tmp/ovpn.log | tail -n 1)
echo "$PUSH" | raw
log "Rutas del cliente con el tunel arriba:"
ROUTES=$(cexec ip -4 route show); echo "$ROUTES" | raw
log "resolv.conf despues:"; RESOLV_AFTER=$(cexec cat /etc/resolv.conf); echo "$RESOLV_AFTER" | raw

# ---- comprobaciones ----------------------------------------------------------
log ""; log "================ COMPROBACIONES ================"

# Control: sin el mensaje PUSH, C1.a, C1.b y C2.a no significan nada (pasarian por ausencia)
if [ -n "$PUSH" ]; then check "C0" "se recibio el mensaje PUSH del servidor" 0; else check "C0" "se recibio el mensaje PUSH del servidor" 1 "no hay PUSH en el log del cliente"; fi

# Criterio 1
if echo "$PUSH" | grep -qiE "redirect-gateway|redirect-private|def1|bypass-dhcp"; then
  check "C1.a" "el servidor no empuja redirect-gateway" 1 "push: $PUSH"
else check "C1.a" "el servidor no empuja redirect-gateway" 0; fi

if echo "$PUSH" | grep -qiE "dhcp-option|dns "; then
  check "C1.b" "el servidor no empuja dhcp-option DNS/DOMAIN" 1 "push: $PUSH"
else check "C1.b" "el servidor no empuja dhcp-option DNS/DOMAIN" 0; fi

if [ "$RESOLV_BEFORE" = "$RESOLV_AFTER" ]; then check "C1.c" "resolv.conf identico antes y despues de conectar" 0
else check "C1.c" "resolv.conf identico antes y despues de conectar" 1; fi

EXT_ROUTE=$(cexec ip -4 route get "$EXT_IP" | head -n1)
if echo "$EXT_ROUTE" | grep -q "dev eth0" && ! echo "$EXT_ROUTE" | grep -q "dev tun"; then
  check "C1.d" "la ruta hacia $EXT_IP sale por eth0, no por el tunel" 0 "$EXT_ROUTE"
else check "C1.d" "la ruta hacia $EXT_IP sale por eth0, no por el tunel" 1 "$EXT_ROUTE"; fi

GW_ROUTE=$(cexec ip -4 route get "$GW" | head -n1)
if docker exec "$CLIENT" ping -c 3 -W 2 "$GW" >/dev/null 2>&1 && ! echo "$GW_ROUTE" | grep -q "dev tun"; then
  check "C1.e" "el cliente alcanza $GW (fuera del tunel) con el tunel arriba" 0 "$GW_ROUTE"
else check "C1.e" "el cliente alcanza $GW (fuera del tunel) con el tunel arriba" 1 "$GW_ROUTE"; fi

NAME_AFTER=$(cexec sh -c "getent hosts $EXT_NAME 2>/dev/null | head -n1")
if [ -z "$NAME_BEFORE" ]; then
  log "INFO  C1.f  sin resolucion de $EXT_NAME ni antes del tunel (el contenedor no tiene salida a Internet); no evaluable, no cuenta"
elif [ -n "$NAME_AFTER" ]; then log "INFO  C1.f  $EXT_NAME resuelve antes y despues del tunel"
else check "C1.f" "$EXT_NAME resolvia antes del tunel y ya no con el tunel arriba" 1; fi

# Criterio 2
PUSHED_ROUTES=$(echo "$PUSH" | grep -oE "route [0-9.]+ [0-9.]+" | sort -u)
if [ "$PUSHED_ROUTES" = "route $LAB_NET $LAB_MASK" ]; then
  check "C2.a" "el servidor empuja solo la ruta $LAB_NET $LAB_MASK" 0
else check "C2.a" "el servidor empuja solo la ruta $LAB_NET $LAB_MASK" 1 "rutas empujadas: ${PUSHED_ROUTES:-<ninguna>}"; fi

DEF_AFTER=$(cexec ip -4 route show default)
if [ "$DEF_AFTER" = "$DEF_BEFORE" ] && ! echo "$DEF_AFTER" | grep -q "tun"; then
  check "C2.b" "la ruta predeterminada no cambia y no usa el tunel" 0 "$DEF_AFTER"
else check "C2.b" "la ruta predeterminada no cambia y no usa el tunel" 1 "antes: $DEF_BEFORE | despues: $DEF_AFTER"; fi

if echo "$ROUTES" | grep -E "^$LAB_CIDR " | grep -q "tun\|via 10\.8\."; then
  check "C2.c" "$LAB_CIDR va por el tunel" 0 "$(echo "$ROUTES" | grep -E "^$LAB_CIDR ")"
else check "C2.c" "$LAB_CIDR va por el tunel" 1 "$(echo "$ROUTES" | grep -E "^$LAB_CIDR " || echo '<sin ruta>')"; fi

# Rutas ligadas al tunel: dev tunX o via 10.8.x.x; solo se admiten la subred kernel del tunel y 172.20.0.0/16
EXTRA=$(echo "$ROUTES" | grep -E "dev tun|via 10\.8\." | grep -vE "^$LAB_CIDR " | grep -vE "^10\.8\.[0-9]+\.0/24 .*proto kernel")
if [ -z "$EXTRA" ]; then check "C2.d" "no hay otras rutas agregadas por el tunel" 0
else check "C2.d" "no hay otras rutas agregadas por el tunel" 1 "rutas extra: $EXTRA"; fi

log ""; log "================ RESUMEN ================"
log "RNF-13: PASS=$PASS_N FAIL=$FAIL_N"
log "Fin: $(now)"
[ "$FAIL_N" -eq 0 ]
