#!/usr/bin/env bash
# =============================================================================
# vpn-isolation-revocation-test.sh - Integracion VPN con OpenVPN real (RNF-08 crit. 1, RNF-01/02)
#
# Verifica, con un nodo OpenVPN real y dos clientes reales:
#   T1 emision del perfil (easyrsa build-client-full, como backend/internal/vpn) y conexion de 2 clientes
#   T2 el cliente alcanza el lado servidor del tunel (sanidad)
#   T3 aislamiento: cliente A NO alcanza a cliente B (ni B a A)
#   T4 aislamiento: un cliente NO alcanza la red interna de la plataforma a traves del tunel
#   T5 revocacion con corte de sesion: easyrsa revoke + gen-crl + "kill <CN>" por la gestion del nodo
#      (mismos comandos que RevokeCert/KillSessions); B desaparece del status, A sigue conectado
#   T6 el cliente revocado no puede reconectar (el nodo registra el certificado revocado)
#
# Aislado: levanta SU PROPIO nodo (a2it-node, subred 10.8.9.0/24, misma imagen/config/capacidades que el
# nodo 1) y una copia temporal de la PKI. No modifica el cluster, HAProxy ni la PKI real (la PKI se monta de solo
# lectura para copiarla); los contenedores de prueba se unen a la red ctf_app_network y T4 envia ICMP a
# cibersistema-haproxy-lb, que solo lo recibe y lo descarta. Todo lo creado se borra al final.
# ALCANCE: no pasa por HAProxy, no prueba un cluster multinodo ni LAB_ACL por usuario (eso lo cubren
# vpn-reconnect-test.sh, sec-probes.sh y las pruebas Go con daemon falso). Los perfiles se emiten con los mismos
# comandos easyrsa del backend, pero el .ovpn lo arma el script (el formato de OvpnConfig lo cubren las pruebas Go).
# Uso: scripts/vpn-tests/vpn-isolation-revocation-test.sh
# Variables: RAM_MIN_MB (1536), OUT, SRC_VOL (volumen PKI), MUTATE_ISOLATION=1 (T3 debe fallar), MUTATE_T4=1 (T4 debe fallar)
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
RAM_MIN_MB="${RAM_MIN_MB:-1536}"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-integracion-aislamiento.txt}"
[ "${MUTATE_ISOLATION:-0}" = 1 ] && OUT="${OUT%.txt}-mutacion.txt"
[ "${MUTATE_T4:-0}" = 1 ] && OUT="${OUT%.txt}-mutacion-t4.txt"
docker rm -f a2it-node a2it-ca a2it-cb >/dev/null 2>&1; docker volume rm -f a2it_pki >/dev/null 2>&1   # restos de una corrida interrumpida
IMAGE="openvpn-hardened:latest"; SRC_VOL="${SRC_VOL:-zzzizzztemazziberzeguridad_shared_pki}"; VOL="a2it_pki"
NODE="a2it-node"; CA="a2it-ca"; CB="a2it-cb"; NET="ctf_app_network"; HAPROXY="cibersistema-haproxy-lb"
CN_A="a2a2a2a2-0000-4000-8000-00000000000a"; CN_B="b2b2b2b2-0000-4000-8000-00000000000b"   # UUID: pasan validCN como los de usuarios reales
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
check() { # $1=id $2=descripcion $3=0/1 (0 = cumple)
  if [ "$3" -eq 0 ]; then PASS=$((PASS+1)); log "[PASS] $1 $2"; else FAIL=$((FAIL+1)); log "[FAIL] $1 $2"; fi
}
cleanup() { log "[$(now)] LIMPIEZA"; rm -f "$OUT.conf.tmp"; docker rm -f "$NODE" "$CA" "$CB" >/dev/null 2>&1; docker volume rm -f "$VOL" >/dev/null 2>&1
  log "[$(now)] contenedores y volumen de prueba eliminados"; }
trap cleanup EXIT

free_mb() { local kb; kb=$(powershell.exe -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory" 2>/dev/null | tr -d '\r\n ')
  if [[ "$kb" =~ ^[0-9]+$ ]]; then echo $((kb/1024)); else awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999; fi; }
ram_check() { local f; f=$(free_mb); log "[$(now)] RAM libre ${f} MB (minimo ${RAM_MIN_MB}) antes de: $1"
  [ "$f" -ge "$RAM_MIN_MB" ] || { log "RAM insuficiente; abortando"; exit 2; }; }

easyrsa() { docker run --rm --memory 128m -e EASYRSA_PKI=/pki -e EASYRSA_BATCH=1 -v "$VOL":/pki --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" "$@" 2>&1; }
tunip() { docker exec "$1" sh -c "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1" 2>/dev/null | tr -d '\r'; }
wait_tun() { local i ip; for i in $(seq 1 60); do ip=$(tunip "$1"); [ -n "$ip" ] && { echo "$ip"; return 0; }; sleep 2; done; return 1; }
in_status() { docker exec "$NODE" awk -F'\t' -v cn="$1" '$1=="CLIENT_LIST" && $2==cn {c++} END {print c+0}' /run/openvpn-status.log 2>/dev/null | tr -d '\r'; }
ping_ok() { docker exec "$1" ping -c 3 -W 2 "${@:2}" >/dev/null 2>&1; }   # 0 = responde

log "=== vpn-isolation-revocation-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | imagen: $IMAGE ($(docker run --rm --entrypoint openvpn "$IMAGE" --version 2>/dev/null | head -1))"
ram_check "preparacion"

log "--- PKI temporal (copia de $SRC_VOL; la PKI real no se modifica) y configuracion del nodo de prueba ---"
docker volume create "$VOL" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
# Config = server-node1.conf con otra subred de tunel (no choca con el cluster real)
sed 's/^server 10.8.1.0 255.255.255.0/server 10.8.9.0 255.255.255.0/' "$REPO/openvpn-cluster/config/server-node1.conf" > "$OUT.conf.tmp"
docker run --rm -i -v "$VOL":/pki --entrypoint sh "$IMAGE" -c 'cat > /pki/server-a2it.conf' < "$OUT.conf.tmp"; rm -f "$OUT.conf.tmp"

log "--- T1: emision de perfiles (build-client-full nopass, como GenerateClientCert) ---"
for cn in "$CN_A" "$CN_B"; do easyrsa build-client-full "$cn" nopass | tail -n 2 | tee -a "$OUT"
  docker run --rm -v "$VOL":/pki --entrypoint sh "$IMAGE" -c "cat > /pki/$cn.ovpn <<EOF
client
dev tun
proto tcp
remote $NODE 1194
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
verb 3
ca /pki/ca.crt
cert /pki/issued/$cn.crt
key /pki/private/$cn.key
tls-crypt /pki/tls-crypt.key
EOF"; done
docker run --rm -v "$VOL":/pki --entrypoint sh "$IMAGE" -c "test -s /pki/issued/$CN_A.crt -a -s /pki/private/$CN_A.key -a -s /pki/issued/$CN_B.crt -a -s /pki/private/$CN_B.key"; check T1a "certificado y llave emitidos para los 2 usuarios" $?

log "--- nodo de prueba (mismas capacidades/read-only que el nodo 1 del compose) ---"
ram_check "nodo y clientes"
docker run -d --name "$NODE" --network "$NET" --memory 256m --cap-drop ALL --cap-add NET_ADMIN --cap-add SETUID --cap-add SETGID \
  --device /dev/net/tun --read-only --tmpfs /run --tmpfs /var/log/openvpn --tmpfs /tmp --security-opt no-new-privileges:true \
  -v "$VOL":/etc/openvpn/pki:ro "$IMAGE" /etc/openvpn/pki/server-a2it.conf | tee -a "$OUT"
READY=1; for i in $(seq 1 30); do docker logs "$NODE" 2>&1 | grep -q "Initialization Sequence Completed" && { READY=0; break; }; sleep 2; done
[ $READY -eq 0 ] || { log "El nodo de prueba no inicio:"; docker logs "$NODE" 2>&1 | tail -n 20 | tee -a "$OUT"; exit 1; }
for p in "$CA:$CN_A" "$CB:$CN_B"; do c=${p%%:*}; cn=${p##*:}
  docker run -d --name "$c" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun -v "$VOL":/pki:ro \
    --entrypoint sh "$IMAGE" -c "openvpn --config /pki/$cn.ovpn --log /tmp/ovpn.log --daemon; sleep 100000" | tee -a "$OUT"; done
IPA=$(wait_tun "$CA"); IPB=$(wait_tun "$CB")
for c in "$CA" "$CB"; do [ -n "$(tunip $c)" ] || { log "--- log de $c (sin tun0) ---"; docker exec "$c" tail -n 15 /tmp/ovpn.log 2>&1 | tee -a "$OUT"; }; done
log "IP de tunel A=${IPA:-NINGUNA} B=${IPB:-NINGUNA}"
[ -n "$IPA" ] && [ -n "$IPB" ] && [ "$IPA" != "$IPB" ]; check T1b "los 2 clientes conectan y reciben IPs distintas" $?
LISTED=1; for i in $(seq 1 10); do [ "$(in_status $CN_A)" = 1 ] && [ "$(in_status $CN_B)" = 1 ] && { LISTED=0; break; }; sleep 2; done   # el status se refresca cada 5 s
check T1c "el nodo lista a ambos CN en su status" $LISTED
docker exec "$NODE" cat /run/openvpn-status.log 2>&1 | grep -E "^CLIENT_LIST" | cut -f1-4 | tee -a "$OUT"

# MUTATE_ISOLATION=1 abre a proposito el reenvio entre clientes: T3 debe FALLAR (criterio 2 de RNF-08: una regresion
# en el aislamiento la detecta al menos una prueba). Solo para validar la prueba; no usar en una corrida normal.
if [ "${MUTATE_ISOLATION:-0}" = 1 ]; then log "MUTACION: iptables -I FORWARD -i tun+ -o tun+ -j ACCEPT en $NODE"; docker exec "$NODE" iptables -I FORWARD 1 -i tun+ -o tun+ -j ACCEPT; fi
SRV="${IPA%.*}.1"
ping_ok "$CA" "$SRV"; check T2 "A alcanza el lado servidor del tunel ($SRV)" $?
ping_ok "$CA" "$IPB"; R1=$?; ping_ok "$CB" "$IPA"; R2=$?
log "ping A->B ($IPB): $([ $R1 -eq 0 ] && echo RESPONDE || echo sin respuesta); ping B->A ($IPA): $([ $R2 -eq 0 ] && echo RESPONDE || echo sin respuesta)"
[ $R1 -ne 0 ] && [ $R2 -ne 0 ]; check T3 "aislamiento: A no alcanza a B y B no alcanza a A" $?
HIP=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$NET\").IPAddress}}" "$HAPROXY" 2>/dev/null)
[ -n "$HIP" ]; check T4pre "hay un destino interno real al que apuntar ($HAPROXY en $NET: ${HIP:-sin IP})" $?
# ICMP hacia eth0 sin SNAT no tendria respuesta aunque el DROP no existiera: la prueba valida es el CONTADOR de la
# regla "FORWARD -i tun+ -o eth0 -j DROP" del nodo, que debe subir cuando A intenta alcanzar la red interna.
dropcount() { docker exec "$NODE" iptables -L FORWARD -v -n -x 2>/dev/null | awk '$3=="DROP" && $6 ~ /^tun/ && $7=="eth0" {print $1; exit}'; }
if [ "${MUTATE_T4:-0}" = 1 ]; then log "MUTACION T4: iptables -I FORWARD -i tun+ -o eth0 -j ACCEPT en $NODE"; docker exec "$NODE" iptables -I FORWARD 1 -i tun+ -o eth0 -j ACCEPT; fi
D0=$(dropcount); docker exec "$CA" ping -c 3 -W 2 -I tun0 "$HIP" >/dev/null 2>&1; R3=$?; D1=$(dropcount)
log "ping A -> $HAPROXY ($HIP, red interna) por tun0: $([ $R3 -eq 0 ] && echo RESPONDE || echo sin respuesta); paquetes descartados por la regla DROP tun+->eth0: antes=${D0:-?} despues=${D1:-?}"
[ $R3 -ne 0 ] && [ -n "$D0" ] && [ -n "$D1" ] && [ "$D1" -gt "$D0" ]; check T4 "aislamiento: el trafico del tunel hacia la red interna es descartado por la regla DROP (contador sube)" $?

log "--- T5: revocacion con corte de sesion (revoke + gen-crl + kill por gestion, como RevokeCert/KillSessions) ---"
easyrsa --batch revoke "$CN_B" | tail -n 3 | tee -a "$OUT"; easyrsa gen-crl | tail -n 2 | tee -a "$OUT"
KOUT=$(docker exec -i "$NODE" nc -w 2 127.0.0.1 7505 <<EOF2
kill $CN_B
quit
EOF2
)
log "gestion del nodo: $(echo "$KOUT" | tr '\r\n' ' ')"
sleep 2
log "log del nodo tras el kill (lineas con $CN_B):"; docker logs --since 30s "$NODE" 2>&1 | grep "$CN_B" | tail -n 8 | tee -a "$OUT"
# Evidencia del corte: el log del nodo (la respuesta SUCCESS no siempre llega: nc cierra al agotar el stdin)
NL=$(docker logs --since 60s "$NODE" 2>&1)
echo "$NL" | grep -q "MANAGEMENT: CMD 'kill $CN_B'" && echo "$NL" | grep -q "$CN_B/.*SIGTERM\[soft,\] received, client-instance exiting"; check T5a "el nodo recibe 'kill $CN_B' por gestion y cierra esa instancia de cliente" $?
GONE=1; for i in $(seq 1 12); do [ "$(in_status $CN_B)" = 0 ] && { GONE=0; break; }; sleep 5; done
check T5b "B desaparece del status del nodo tras el kill" $GONE
[ "$(in_status $CN_A)" = 1 ]; check T5c "A sigue conectado (el corte no afecta a otros usuarios)" $?

log "--- T6: el cliente revocado no puede reconectar (se espera un reintento nuevo, hasta 90 s) ---"
T6_START=$(date -u +%Y-%m-%dT%H:%M:%SZ)
SEEN=1; for i in $(seq 1 18); do docker logs --since "$T6_START" "$NODE" 2>&1 | grep -q "certificate revoked: CN=$CN_B" && { SEEN=0; break; }; sleep 5; done
[ "$(in_status $CN_B)" = 0 ]; check T6a "B sigue ausente del status tras reintentar" $?
docker logs --since "$T6_START" "$NODE" 2>&1 | grep -iE "revoked|CRL" | tail -n 4 | tee -a "$OUT"
check T6b "el nodo rechaza un reintento POSTERIOR al kill con 'certificate revoked: CN=$CN_B'" $SEEN
ping_ok "$CA" "$SRV"; check T6c "A conserva el tunel al terminar" $?

log "=== RESULTADO: $PASS cumplen, $FAIL fallan ==="
[ "$FAIL" -eq 0 ]
