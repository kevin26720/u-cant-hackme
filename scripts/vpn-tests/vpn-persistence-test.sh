#!/usr/bin/env bash
# =============================================================================
# vpn-persistence-test.sh - Persistencia de la IP de tunel al reconectar
# (actividad 17, parte "persistencia"). Cluster: 3 nodos OpenVPN + HAProxy,
# ya levantados.
#
# Contexto: las reglas de acceso a laboratorios (cadena LAB_ACL) se arman por
# IP de tunel del cliente. Si la IP cambia al reconectar, la regla del cliente
# queda obsoleta hasta la siguiente sincronizacion del backend.
#
# Casos:
#   P1 (x REPS) : cliente conectado; se anota IP de tunel y nodo; se desconecta
#                 (se mata el proceso openvpn del cliente) y se reconecta con el
#                 mismo certificado. Se compara la IP antes/despues. Solo es
#                 comparable si atiende el mismo nodo (HAProxy stick on src).
#   P2          : conectar A, conectar B, desconectar A, reconectar A. Con otro
#                 cliente en medio, el pool podria reasignar: se mira si A
#                 recupera su IP.
#   P3          : reinicio (docker restart) del nodo que atiende a A; el cliente
#                 reconecta solo (connect-retry / ping-restart). Se mide si la IP
#                 es la misma y cuanto tarda.
#
# Cada caso informa PASS/FAIL (precondiciones funcionales: conecta, reconecta)
# e INFO (resultado de persistencia, que es un hallazgo y no un criterio).
#
# No modifica la PKI existente: copia el volumen de PKI a un volumen temporal,
# emite alli los certificados de prueba y lo borra al terminar. No toca la
# configuracion del repositorio. Solo reinicia un nodo en P3 y lo deja arriba.
#
# Uso: scripts/vpn-tests/vpn-persistence-test.sh [REPS]
# Variables: REPS (3), RAM_MIN_MB (1536), OUT (archivo de salida cruda),
#            CLIENT_RETRY_LINE (por defecto "connect-retry 1 5")
# Codigo de salida: 0 si no hay FAIL, 1 si algun FAIL.
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"

REPS="${1:-${REPS:-3}}"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
CONNECT_TIMEOUT=120      # s para que un cliente quede conectado
RECONNECT_TIMEOUT=240    # s para la reconexion tras reiniciar el nodo (P3)

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-persistencia.txt}"

IMAGE="openvpn-hardened:latest"
SRC_VOL="zzzizzztemazziberzeguridad_shared_pki"
TMP_VOL="a1pers_pki"
CA="a1pers-a"            # contenedor y CN del cliente A
CB="a1pers-b"            # contenedor y CN del cliente B
NET="ctf_app_network"
HAPROXY="cibersistema-haproxy-lb"
NODES=(1 2 3)

: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
raw() { tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }

cleanup() {
  log "[$(now)] LIMPIEZA"
  for n in "${NODES[@]}"; do
    [ "$(docker inspect -f '{{.State.Running}}' "cibersistema-openvpn-node$n" 2>/dev/null | tr -d '\r')" = "true" ] || docker start "cibersistema-openvpn-node$n" >/dev/null 2>&1
  done
  docker rm -f "$CA" "$CB" >/dev/null 2>&1
  docker volume rm -f "$TMP_VOL" >/dev/null 2>&1
  log "[$(now)] limpieza terminada (contenedores y volumen de prueba eliminados)"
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
dx() { local c="$1"; shift; docker exec "$c" "$@" | tr -d '\r'; }
node_health() { docker inspect -f '{{.State.Health.Status}}' "cibersistema-openvpn-node$1" 2>/dev/null | tr -d '\r'; }
nowf() { date +%s.%N; }
elapsed() { awk -v a="$1" -v b="$2" 'BEGIN{printf "%.1f", b-a}'; }

PASS_N=0; FAIL_N=0
check() {  # check <ID> <descripcion> <0|1> [detalle]
  if [ "$3" = "0" ]; then PASS_N=$((PASS_N+1)); log "PASS  $1  $2"
  else FAIL_N=$((FAIL_N+1)); log "FAIL  $1  $2"; fi
  [ -n "${4:-}" ] && log "        $4"
}
info() { log "INFO  $1  $2"; }

tun_ip() {  # IP de tun0 del contenedor $1 (vacio si no hay)
  docker exec "$1" sh -c "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1" 2>/dev/null | tr -d '\r\n '
}
init_count() {  # veces que el cliente completo la inicializacion
  docker exec "$1" sh -c 'grep -c "Initialization Sequence Completed" /tmp/ovpn.log 2>/dev/null || true' 2>/dev/null | tr -d '\r\n '
}
node_of() {  # $1=CN -> numero de nodo cuyo status lista al CN (una sola consulta)
  local n
  for n in "${NODES[@]}"; do
    if docker exec "cibersistema-openvpn-node$n" grep -q "^CLIENT_LIST.$1" /run/openvpn-status.log 2>/dev/null; then echo "$n"; return 0; fi
  done
  return 1
}
node_of_wait() {  # como node_of, reintenta hasta 30 s (el status se refresca cada cierto tiempo)
  local i r
  for i in $(seq 1 15); do r=$(node_of "$1") && { echo "$r"; return 0; }; sleep 2; done
  return 1
}

vpn_start() {  # vpn_start <contenedor>  (el CN y el contenedor se llaman igual)
  docker exec "$1" sh -c 'rm -f /tmp/ovpn.log'
  docker exec -d "$1" sh -c "openvpn --config /pki/$1.ovpn --log /tmp/ovpn.log"
}
vpn_wait_up() {  # vpn_wait_up <contenedor> [conteo_previo]; 0 si conecto; WAITED = segundos
  local c="$1" prev="${2:-0}" t0 i cnt ip
  t0=$(nowf)
  for i in $(seq 1 $((CONNECT_TIMEOUT*2))); do
    cnt=$(init_count "$c"); ip=$(tun_ip "$c")
    if [ "${cnt:-0}" -gt "$prev" ] && [ -n "$ip" ]; then WAITED=$(elapsed "$t0" "$(nowf)"); return 0; fi
    sleep 0.5
  done
  WAITED=$(elapsed "$t0" "$(nowf)"); return 1
}
vpn_stop() {  # mata openvpn del cliente y espera a que el servidor lo olvide
  local c="$1" i
  docker exec "$c" sh -c 'pkill -TERM openvpn 2>/dev/null || kill $(pidof openvpn) 2>/dev/null' >/dev/null 2>&1
  for i in $(seq 1 20); do [ -z "$(tun_ip "$c")" ] && break; sleep 1; done
  for i in $(seq 1 20); do node_of "$c" >/dev/null || { return 0; }; sleep 2; done
  log "        aviso: el servidor sigue listando a $c 40 s despues de desconectarlo (status sin refrescar?)"
  return 0
}

# ---- preparacion -------------------------------------------------------------
log "=== vpn-persistence-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null | tr -d '\r')"
log "REPS=$REPS RAM_MIN_MB=$RAM_MIN_MB"
ram_check "preparacion"
docker ps --format '{{.Names}} {{.Status}}' | tr -d '\r' | grep -E 'openvpn-node|haproxy' | raw
for n in "${NODES[@]}"; do [ "$(node_health "$n")" = "healthy" ] || { log "node$n no esta healthy; abortando"; exit 1; }; done
log "Aviso: sin ifconfig-pool-persist en los server-node*.conf; si hay clientes reales conectados a los nodos, el pool compartido puede influir en las IP."

log "--- PKI temporal (copia del volumen $SRC_VOL; la PKI original no se modifica) ---"
docker volume create "$TMP_VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
for CN in "$CA" "$CB"; do
  docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$TMP_VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" build-client-full "$CN" nopass 2>&1 | tail -n 2 | raw
  # Perfil equivalente al de backend/internal/vpn/vpn.go (OvpnConfig), con remote = HAProxy
  docker run --rm -v "$TMP_VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/$CN.ovpn <<EOF
client
dev tun
proto tcp
remote $HAPROXY 1194
resolv-retry infinite
${CLIENT_RETRY_LINE-connect-retry 1 5}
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
done

start_client_container() {
  docker run -d --name "$1" --network "$NET" --memory 128m --cap-add NET_ADMIN --device /dev/net/tun \
    -v "$TMP_VOL":/pki:ro --entrypoint sh "$IMAGE" -c 'sleep 86400' | raw
}

# resultados para el resumen
P1_KEPT=0; P1_CHANGED=0; P1_NOCMP=0; P1_FAILCONN=0
P2_RESULT="no ejecutado"
P3_RESULT="no ejecutado"

# ---- CASO P1 -----------------------------------------------------------------
log ""; log "######## CASO P1 - reconexion simple del mismo cliente (x $REPS)  $(now) ########"
ram_check "P1"
log "--- cliente A (128m, NET_ADMIN, /dev/net/tun) ---"
start_client_container "$CA"
vpn_start "$CA"
if vpn_wait_up "$CA" 0; then
  check "P1.0" "el cliente A conecta (${WAITED}s)" 0
else
  check "P1.0" "el cliente A conecta" 1 "no conecto en ${CONNECT_TIMEOUT}s"
  docker exec "$CA" tail -n 30 /tmp/ovpn.log | tr -d '\r' | raw
  P1_FAILCONN=$REPS
fi

if [ "$P1_FAILCONN" = "0" ]; then
  for i in $(seq 1 "$REPS"); do
    log "--- P1 rep $i/$REPS ---"
    IP1=$(tun_ip "$CA"); N1=$(node_of_wait "$CA" || echo "?")
    log "antes:   IP=$IP1 nodo=node$N1"
    vpn_stop "$CA"
    vpn_start "$CA"
    if ! vpn_wait_up "$CA" 0; then
      check "P1.$i" "reconexion de A" 1 "no reconecto en ${CONNECT_TIMEOUT}s"
      P1_FAILCONN=$((P1_FAILCONN+1)); continue
    fi
    IP2=$(tun_ip "$CA"); N2=$(node_of_wait "$CA" || echo "?")
    log "despues: IP=$IP2 nodo=node$N2 (reconexion en ${WAITED}s)"
    if [ "$N1" = "?" ] || [ "$N2" = "?" ] || [ "$N1" != "$N2" ]; then
      P1_NOCMP=$((P1_NOCMP+1))
      info "P1.$i" "no comparable: nodo antes=node$N1, despues=node$N2 (IP $IP1 -> $IP2)"
    elif [ "$IP1" = "$IP2" ]; then
      P1_KEPT=$((P1_KEPT+1)); info "P1.$i" "IP CONSERVADA ($IP1) con el mismo nodo node$N1"
    else
      P1_CHANGED=$((P1_CHANGED+1)); info "P1.$i" "IP CAMBIO ($IP1 -> $IP2) con el mismo nodo node$N1"
    fi
  done
fi
info "P1" "IP conservada en $P1_KEPT de $REPS reconexiones (cambio: $P1_CHANGED, no comparables: $P1_NOCMP, fallos de conexion: $P1_FAILCONN)"
vpn_stop "$CA"

# ---- CASO P2 -----------------------------------------------------------------
log ""; log "######## CASO P2 - A y B conectados; A se reconecta  $(now) ########"
ram_check "P2"
log "--- cliente B (128m, NET_ADMIN, /dev/net/tun) ---"
start_client_container "$CB"
vpn_start "$CA"
if vpn_wait_up "$CA" 0; then
  A1=$(tun_ip "$CA"); NA1=$(node_of_wait "$CA" || echo "?")
  log "A conectado: IP=$A1 nodo=node$NA1"
  vpn_start "$CB"
  if vpn_wait_up "$CB" 0; then
    B1=$(tun_ip "$CB"); NB1=$(node_of_wait "$CB" || echo "?")
    log "B conectado: IP=$B1 nodo=node$NB1"
    vpn_stop "$CA"
    log "A desconectado; B sigue conectado (IP=$(tun_ip "$CB"))"
    vpn_start "$CA"
    if vpn_wait_up "$CA" 0; then
      A2=$(tun_ip "$CA"); NA2=$(node_of_wait "$CA" || echo "?"); B2=$(tun_ip "$CB")
      log "A reconectado: IP=$A2 nodo=node$NA2 ; B ahora: IP=$B2"
      check "P2.0" "A y B conectan y A reconecta con B en medio" 0
      if [ "$NA1" = "?" ] || [ "$NB1" = "?" ] || [ "$NA1" != "$NB1" ] || [ "$NA1" != "$NA2" ]; then
        P2_RESULT="no concluyente (A y B no coinciden en nodo: A=node$NA1/node$NA2, B=node$NB1; el pool es por nodo). IP A: $A1 -> $A2"
      elif [ "$A1" = "$A2" ]; then
        P2_RESULT="A RECUPERA su IP ($A1) con B en medio (mismo nodo node$NA1)"
      else
        P2_RESULT="A NO recupera su IP ($A1 -> $A2) con B en medio (mismo nodo node$NA1; B=$B1)"
      fi
      info "P2" "$P2_RESULT"
    else
      check "P2.0" "A reconecta con B en medio" 1 "no reconecto en ${CONNECT_TIMEOUT}s"
      P2_RESULT="fallo de reconexion de A"
    fi
  else
    check "P2.0" "B conecta" 1 "no conecto en ${CONNECT_TIMEOUT}s"
    P2_RESULT="fallo de conexion de B"
  fi
else
  check "P2.0" "A conecta" 1 "no conecto en ${CONNECT_TIMEOUT}s"
  P2_RESULT="fallo de conexion de A"
fi
vpn_stop "$CB"; vpn_stop "$CA"
docker rm -f "$CB" >/dev/null 2>&1

# ---- CASO P3 -----------------------------------------------------------------
log ""; log "######## CASO P3 - reinicio del nodo que atiende a A  $(now) ########"
ram_check "P3"
vpn_start "$CA"
if vpn_wait_up "$CA" 0; then
  SN=$(node_of_wait "$CA" || echo "?")
  IP0=$(tun_ip "$CA"); CNT0=$(init_count "$CA")
  log "antes: IP=$IP0 nodo=node$SN (inicializaciones=$CNT0)"
  if [ "$SN" = "?" ]; then
    check "P3.0" "se identifica el nodo que atiende a A" 1
    P3_RESULT="no ejecutado (nodo no identificado)"
  else
    check "P3.0" "se identifica el nodo que atiende a A (node$SN)" 0
    T0=$(nowf); log "[$(now)] docker restart node$SN"
    docker restart "cibersistema-openvpn-node$SN" | tr -d '\r' | raw
    T1=$(nowf)
    RESTART_DUR=$(elapsed "$T0" "$T1")
    if vpn_wait_up "$CA" "${CNT0:-0}" 2>/dev/null; then OK3=0; else OK3=1; fi
    # vpn_wait_up espera hasta CONNECT_TIMEOUT; si hace falta, seguir hasta RECONNECT_TIMEOUT
    if [ "$OK3" != "0" ]; then
      EXTRA_T=$((RECONNECT_TIMEOUT-CONNECT_TIMEOUT)); W=0
      while [ "$W" -lt "$EXTRA_T" ]; do
        C=$(init_count "$CA")
        if [ "${C:-0}" -gt "${CNT0:-0}" ] && [ -n "$(tun_ip "$CA")" ]; then OK3=0; break; fi
        sleep 2; W=$((W+2))
      done
    fi
    T2=$(nowf)
    if [ "$OK3" = "0" ]; then
      FROM_START=$(elapsed "$T0" "$T2"); FROM_END=$(elapsed "$T1" "$T2")
      IP3=$(tun_ip "$CA"); N3=$(node_of_wait "$CA" || echo "?")
      check "P3.1" "el cliente reconecta solo tras reiniciar node$SN" 0 "tiempo: ${FROM_START}s desde el inicio del restart (${FROM_END}s desde que docker restart devolvio; el restart tardo ${RESTART_DUR}s)"
      log "despues: IP=$IP3 nodo=node$N3"
      if [ "$IP3" = "$IP0" ]; then P3_RESULT="IP CONSERVADA ($IP0), nodo despues node$N3, reconexion ${FROM_START}s"
      else P3_RESULT="IP CAMBIO ($IP0 -> $IP3), nodo despues node$N3, reconexion ${FROM_START}s"; fi
      info "P3" "$P3_RESULT"
    else
      check "P3.1" "el cliente reconecta solo tras reiniciar node$SN" 1 "sin reconexion en ${RECONNECT_TIMEOUT}s"
      docker exec "$CA" tail -n 15 /tmp/ovpn.log | tr -d '\r' | raw
      P3_RESULT="el cliente NO reconecto en ${RECONNECT_TIMEOUT}s"
    fi
    for i in $(seq 1 60); do [ "$(node_health "$SN")" = "healthy" ] && break; sleep 2; done
    log "node$SN health: $(node_health "$SN")"
    sleep 15   # checks de HAProxy
  fi
else
  check "P3.0" "A conecta al inicio de P3" 1 "no conecto en ${CONNECT_TIMEOUT}s"
  P3_RESULT="fallo de conexion inicial"
fi
vpn_stop "$CA"

# ---- RESUMEN -----------------------------------------------------------------
log ""; log "================ RESUMEN ================"
log "Estado nodos: $(for n in "${NODES[@]}"; do echo -n "node$n=$(node_health $n) "; done)"
log "P1 (reconexion simple, x$REPS): IP conservada en $P1_KEPT, cambio en $P1_CHANGED, no comparables $P1_NOCMP, fallos de conexion $P1_FAILCONN"
log "P2 (A, B, desconectar A, reconectar A): $P2_RESULT"
log "P3 (reinicio del nodo que atiende): $P3_RESULT"
log "Comprobaciones funcionales: PASS=$PASS_N FAIL=$FAIL_N"
if [ "$P1_CHANGED" -gt 0 ] || [[ "$P2_RESULT" == "A NO recupera"* ]] || [[ "$P3_RESULT" == "IP CAMBIO"* ]]; then
  log "CONCLUSION: la IP de tunel NO siempre se conserva al reconectar."
  log "  Efecto practico: la regla LAB_ACL del cliente (por IP de tunel) queda obsoleta"
  log "  (apunta a una IP que ya no es suya, o la nueva IP no tiene regla) hasta la siguiente"
  log "  sincronizacion periodica del backend."
  log "  Mitigacion sugerida (NO aplicada): ifconfig-pool-persist <archivo> en cada server-node*.conf"
  log "  (con el archivo en un volumen persistente por nodo) para que cada CN recupere su IP;"
  log "  complementaria: resincronizar LAB_ACL del cliente en cuanto reconecta."
else
  log "CONCLUSION: en los escenarios medidos la IP de tunel se conservo (o no hubo casos comparables)."
  log "  Aun asi, sin ifconfig-pool-persist la conservacion no esta garantizada (depende del orden"
  log "  de conexion en el pool y de que el nodo siga siendo el mismo); si cambiara, la regla LAB_ACL"
  log "  del cliente quedaria obsoleta hasta la siguiente sincronizacion del backend."
  log "  Mitigacion sugerida (NO aplicada): ifconfig-pool-persist <archivo> en cada server-node*.conf."
fi
log "Fin: $(now)"
[ "$FAIL_N" -eq 0 ]
