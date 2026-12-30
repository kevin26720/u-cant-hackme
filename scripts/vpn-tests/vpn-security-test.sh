#!/usr/bin/env bash
# =============================================================================
# vpn-security-test.sh - Seguridad del tunel con OpenVPN real (fase B del plan; RNF-01, RNF-02)
#
#   B0 control: un cliente valido conecta (si no, los negativos no significan nada)
#   B1 certificado emitido por OTRA CA                    -> no conecta
#   B2 certificado EXPIRADO (firmado por la CA real)      -> no conecta
#   B3 cliente sin la llave tls-crypt                     -> no conecta
#   B4 ACL por usuario hacia un "lab" simulado (iptables real, mismo formato que RestorePayload):
#        sin regla: nadie alcanza el lab; con regla para A: solo A; al quitarla: nadie
#   B6 TLS degradado (tls-version-max 1.1), llave tls-crypt equivocada, certificado de SERVIDOR usado como cliente -> no conectan;
#      cifrado/TLS negociados por el cliente valido; el tunel no alcanza servicios del propio nodo (1194/7505 por tun0)
#   B7 paridad: los 3 nodos reales cargan las directivas de endurecimiento (repo y contenedor en ejecucion)
#   B5 exposicion y privilegios del cluster REAL (solo lectura: docker inspect y sondeo de puertos desde
#        un contenedor de prueba en la red interna): nodos sin puertos publicados, sin privilegios,
#        gestion 7505 solo en loopback, HAProxy publica solo el 1194
#   B8 un nodo no alcanza backend, frontend, Logto, Postgres ni el host (vpn_network es internal), pero si a HAProxy
#
# Como vpn-isolation-revocation-test.sh: nodo PROPIO (b2sec-node, 10.8.9.0/24) y PKI temporal; no modifica
# el cluster, HAProxy ni la PKI real. Uso: scripts/vpn-tests/vpn-security-test.sh
# Variables: OUT, SRC_VOL
# =============================================================================
set -u
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
mkdir -p "$REPO/scripts/vpn-tests/resultados"
OUT="${OUT:-$REPO/scripts/vpn-tests/resultados/salida-cruda-seguridad-tunel.txt}"
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib-proyecto.sh"
IMAGE="openvpn-hardened:latest"; SRC_VOL="${SRC_VOL:-${COMPOSE_PREFIX}_shared_pki}"
VOL="b2sec_pki"; ROGUE="b2sec_rogue"; NODE="b2sec-node"; NET="ctf_vpn_network"; LAB="b2sec_lab"; TARGET="b2sec-target"
HAPROXY="cibersistema-haproxy-lb"
CN_OK="c0c0c0c0-0000-4000-8000-000000000001"; CN_B="c0c0c0c0-0000-4000-8000-000000000002"
CN_ROGUE="d0d0d0d0-0000-4000-8000-000000000003"; CN_EXP="e0e0e0e0-0000-4000-8000-000000000004"; CN_NOTLS="f0f0f0f0-0000-4000-8000-000000000005"
CN_WEAK="a1a1a1a1-0000-4000-8000-000000000006"; CN_BADKEY="a2a2a2a2-0000-4000-8000-000000000007"
CLIENTS="b2sec-ok b2sec-b b2sec-rogue b2sec-exp b2sec-notls b2sec-weak b2sec-badkey b2sec-srv"
: > "$OUT"
log() { echo "$@" | tee -a "$OUT"; }
now() { date '+%Y-%m-%d %H:%M:%S'; }
PASS=0; FAIL=0
check() { if [ "$3" -eq 0 ]; then PASS=$((PASS+1)); log "[PASS] $1 $2"; else FAIL=$((FAIL+1)); log "[FAIL] $1 $2"; fi; }
rmall() { docker rm -f "$NODE" $CLIENTS "$TARGET" >/dev/null 2>&1; docker network rm "$LAB" >/dev/null 2>&1; docker volume rm -f "$VOL" "$ROGUE" >/dev/null 2>&1; }
cleanup() { log "[$(now)] LIMPIEZA"; rm -f "$OUT.conf.tmp"; rmall; log "[$(now)] contenedores, red y volumenes de prueba eliminados"; }
rmall; trap cleanup EXIT

ers() { docker run --rm --memory 128m -e EASYRSA_PKI="${PKI:-/pki}" -e EASYRSA_BATCH=1 -v "$VOL":/pki -v "$ROGUE":/rogue --entrypoint /usr/share/easy-rsa/easyrsa "$IMAGE" "$@" 2>&1; }
tunip() { docker exec "$1" sh -c "ip -4 -o addr show tun0 2>/dev/null | awk '{print \$4}' | cut -d/ -f1" 2>/dev/null | tr -d '\r'; }
wait_tun() { local i ip; for i in $(seq 1 "${2:-60}"); do ip=$(tunip "$1"); [ -n "$ip" ] && { echo "$ip"; return 0; }; sleep 2; done; return 1; }
in_status() { docker exec "$NODE" awk -F'\t' -v cn="$1" '$1=="CLIENT_LIST" && $2==cn {c++} END {print c+0}' /run/openvpn-status.log 2>/dev/null | tr -d '\r'; }
sh_in() { docker run --rm -v "$VOL":/pki -v "$ROGUE":/rogue --entrypoint sh "$IMAGE" -c "$1"; }
profile() { # $1=CN $2=dir del cert/llave ($3=1 -> sin tls-crypt; $4=linea extra, p.ej. tls-version-max 1.1; $5=archivo de llave tls-crypt)
  local tls="tls-crypt ${5:-/pki/tls-crypt.key}"; [ "${3:-0}" = 1 ] && tls=""
  sh_in "cat > /pki/$1.ovpn <<EOF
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
connect-retry 2
verb 3
ca /pki/ca.crt
cert $2/issued/$1.crt
key $2/private/$1.key
$tls
${4:-}
EOF"; }
start_client() { # $1=nombre $2=CN
  docker run -d --name "$1" --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun -v "$VOL":/pki:ro -v "$ROGUE":/rogue:ro \
    --entrypoint sh "$IMAGE" -c "openvpn --config /pki/$2.ovpn --log /tmp/ovpn.log --daemon; sleep 100000" >/dev/null; }

log "=== vpn-security-test.sh  $(now) ==="
log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null) | $(docker run --rm --entrypoint openvpn "$IMAGE" --version 2>/dev/null | head -1 | cut -c1-40)"
docker volume create "$VOL" >/dev/null; docker volume create "$ROGUE" >/dev/null
docker run --rm --memory 64m -v "$SRC_VOL":/src:ro -v "$VOL":/pki --entrypoint sh "$IMAGE" -c 'cp -a /src/. /pki/' || { log "fallo copiando PKI"; exit 1; }
sed 's/^server 10.8.1.0 255.255.255.0/server 10.8.9.0 255.255.255.0/' "$REPO/openvpn-cluster/config/server-node1.conf" > "$OUT.conf.tmp"
docker run --rm -i -v "$VOL":/pki --entrypoint sh "$IMAGE" -c 'cat > /pki/server-b2sec.conf' < "$OUT.conf.tmp"; rm -f "$OUT.conf.tmp"

log "--- credenciales: validas (CA real), de otra CA, expirada ---"
for cn in "$CN_OK" "$CN_B" "$CN_NOTLS"; do ers build-client-full "$cn" nopass | tail -n 1; done | tee -a "$OUT"
# /rogue es un punto de montaje: easyrsa no puede (re)crearlo, la PKI ajena vive en /rogue/pki
PKI=/rogue/pki ers init-pki >/dev/null; PKI=/rogue/pki ers --req-cn="rogue-ca" build-ca nopass | tail -n 2 | tee -a "$OUT"; PKI=/rogue/pki ers build-client-full "$CN_ROGUE" nopass | tail -n 1 | tee -a "$OUT"
# Expirada: se firma con la CA real pero con fechas pasadas (openssl ca -startdate/-enddate)
ers gen-req "$CN_EXP" nopass | tail -n 1 | tee -a "$OUT"
EXPOUT=$(sh_in "export EASYRSA_PKI=/pki EASYRSA_CERT_EXPIRE=365 EASYRSA_CRL_DAYS=180 EASYRSA_DIGEST=sha256 EASYRSA_KEY_SIZE=2048 EASYRSA_DN=cn_only EASYRSA_REQ_COUNTRY=x EASYRSA_REQ_PROVINCE=x EASYRSA_REQ_CITY=x EASYRSA_REQ_ORG=x EASYRSA_REQ_EMAIL=x EASYRSA_REQ_OU=x EASYRSA_REQ_CN=$CN_EXP EASYRSA_REQ_SERIAL=; openssl ca -batch -config /pki/openssl-easyrsa.cnf -in /pki/reqs/$CN_EXP.req -out /pki/issued/$CN_EXP.crt -startdate 20200101000000Z -enddate 20200102000000Z -extfile /usr/share/easy-rsa/x509-types/client -notext >/dev/null 2>&1; openssl x509 -in /pki/issued/$CN_EXP.crt -noout -enddate 2>&1")
for cn in "$CN_WEAK" "$CN_BADKEY"; do ers build-client-full "$cn" nopass | tail -n 1; done | tee -a "$OUT"
sh_in "openvpn --genkey tls-crypt /pki/otra-tls-crypt.key >/dev/null 2>&1 || openvpn --genkey secret /pki/otra-tls-crypt.key >/dev/null 2>&1; test -s /pki/otra-tls-crypt.key && ! cmp -s /pki/otra-tls-crypt.key /pki/tls-crypt.key"; check B-pre2 "se genero una llave tls-crypt distinta de la real" $?
log "expirada: $(echo "$EXPOUT" | tr '\n' ' ')"
# PRECONDICION: sin credenciales reales, los negativos pasarian por la razon equivocada (openvpn ni arrancaria)
PRE=$(sh_in "for d in /pki:$CN_OK /pki:$CN_B /pki:$CN_NOTLS /pki:$CN_EXP /rogue/pki:$CN_ROGUE; do p=\${d%%:*}; c=\${d##*:}; [ -s \$p/issued/\$c.crt ] && [ -s \$p/private/\$c.key ] || echo FALTA \$c; done
for c in $CN_OK $CN_B $CN_NOTLS $CN_WEAK $CN_BADKEY; do openssl verify -CAfile /pki/ca.crt /pki/issued/\$c.crt >/dev/null 2>&1 || echo \"\$c NO verifica\"; done
openssl verify -CAfile /pki/ca.crt /pki/issued/$CN_EXP.crt 2>&1 | grep -q 'has expired' || echo 'expirada NO figura como expirada'
openssl verify -CAfile /pki/ca.crt /rogue/pki/issued/$CN_ROGUE.crt >/dev/null 2>&1 && echo 'ajena SI verifica con la CA real'")
[ -z "$PRE" ]; check B-pre "credenciales de prueba correctas: validas verifican; la expirada esta expirada; la ajena no verifica con la CA real ${PRE:+($PRE)}" $?
[ -z "$PRE" ] || { log "Precondicion fallida: no se puede continuar con resultados validos"; exit 1; }
for p in "$CN_OK:/pki" "$CN_B:/pki" "$CN_NOTLS:/pki" "$CN_EXP:/pki"; do profile "${p%%:*}" "${p##*:}"; done
profile "$CN_NOTLS" /pki 1
profile "$CN_ROGUE" /rogue/pki
profile "$CN_WEAK" /pki 0 "tls-version-max 1.1"
# el perfil base fija tls-version-min 1.2: sin quitarlo la config seria contradictoria y openvpn moriria al arrancar
# (fallo de la PRUEBA, no del nodo). Se permite a OpenSSL 3 ofrecer TLS 1.0/1.1 para que el cliente SI intente negociar.
sh_in "sed -i -e 's/^tls-version-min 1.2/tls-version-min 1.0/' /pki/$CN_WEAK.ovpn && printf 'tls-cipher DEFAULT:@SECLEVEL=0\ntls-cert-profile insecure\n' >> /pki/$CN_WEAK.ovpn"
profile "$CN_BADKEY" /pki 0 "" /pki/otra-tls-crypt.key
# certificado de SERVIDOR (valido, firmado por la misma CA) usado como cliente: el nodo exige remote-cert-tls client
sh_in "sed -e 's#^cert .*#cert /pki/server-node1.crt#; s#^key .*#key /pki/server-node1.key#' /pki/$CN_OK.ovpn > /pki/srv-as-client.ovpn"

docker run -d --name "$NODE" --network "$NET" --memory 256m --cap-drop ALL --cap-add NET_ADMIN --cap-add SETUID --cap-add SETGID \
  --device /dev/net/tun --read-only --tmpfs /run --tmpfs /var/log/openvpn --tmpfs /tmp --security-opt no-new-privileges:true \
  -v "$VOL":/etc/openvpn/pki:ro "$IMAGE" /etc/openvpn/pki/server-b2sec.conf >/dev/null
READY=1; for i in $(seq 1 30); do docker logs "$NODE" 2>&1 | grep -q "Initialization Sequence Completed" && { READY=0; break; }; sleep 2; done
[ $READY -eq 0 ] || { log "El nodo de prueba no inicio:"; docker logs "$NODE" 2>&1 | tail -n 20 | tee -a "$OUT"; exit 1; }

start_client b2sec-ok "$CN_OK"; IP_OK=$(wait_tun b2sec-ok)
[ -n "$IP_OK" ]; check B0 "control: un cliente con certificado valido conecta (${IP_OK:-sin tun0})" $?
[ -n "$IP_OK" ] || { log "Control B0 fallido: los negativos no serian validos; se aborta"; docker exec b2sec-ok tail -n 15 /tmp/ovpn.log 2>&1 | tee -a "$OUT"; exit 1; }
alive() { docker exec "$1" pgrep openvpn >/dev/null 2>&1; }   # el cliente debe estar INTENTANDO (si openvpn murio, el negativo seria por otra razon)

log "--- B1-B3, B6: credenciales o parametros invalidos (se espera el rechazo en el log del nodo, hasta 60 s) ---"
srv_client() { docker run -d --name b2sec-srv --network "$NET" --memory 64m --cap-add NET_ADMIN --device /dev/net/tun -v "$VOL":/pki:ro --entrypoint sh "$IMAGE" -c "openvpn --config /pki/srv-as-client.ovpn --log /tmp/ovpn.log --daemon; sleep 100000" >/dev/null; }
start_client b2sec-rogue "$CN_ROGUE"; start_client b2sec-exp "$CN_EXP"; start_client b2sec-notls "$CN_NOTLS"
start_client b2sec-weak "$CN_WEAK"; start_client b2sec-badkey "$CN_BADKEY"; srv_client
ip_of() { docker inspect -f "{{(index .NetworkSettings.Networks \"$NET\").IPAddress}}" "$1" 2>/dev/null; }
IP_NOTLS=$(ip_of b2sec-notls); IP_BADKEY=$(ip_of b2sec-badkey); IP_WEAK=$(ip_of b2sec-weak); IP_SRV=$(ip_of b2sec-srv)
for i in $(seq 1 12); do NL=$(docker logs "$NODE" 2>&1)
  echo "$NL" | grep -q "VERIFY ERROR.*CN=$CN_ROGUE" && echo "$NL" | grep -q "certificate has expired.*CN=$CN_EXP" && echo "$NL" | grep -qE "$IP_NOTLS:[0-9]+ .*tls-crypt unwrap" \
    && echo "$NL" | grep -qE "$IP_BADKEY:[0-9]+ .*tls-crypt unwrap" && echo "$NL" | grep -qE "$IP_WEAK:[0-9]+ .*(protocol|version|no shared|alert)" && echo "$NL" | grep -qE "$IP_SRV:[0-9]+ .*(VERIFY|ku|extended|key usage)" && break; sleep 5; done
NL=$(docker logs "$NODE" 2>&1)
for p in "b2sec-rogue:$CN_ROGUE:B1:certificado de otra CA" "b2sec-exp:$CN_EXP:B2:certificado expirado" "b2sec-notls:$CN_NOTLS:B3:cliente sin tls-crypt" \
         "b2sec-badkey:$CN_BADKEY:B6b:llave tls-crypt equivocada" "b2sec-weak:$CN_WEAK:B6a:cliente limitado a TLS 1.1" "b2sec-srv:server-node1:B6c:certificado de servidor usado como cliente"; do
  IFS=: read -r c cn id what <<< "$p"
  T=$(tunip "$c"); S=$(in_status "$cn")
  alive "$c" && [ -z "$T" ] && [ "$S" = 0 ]; OKX=$?; check "$id" "$what: openvpn del cliente activo, sin tunel (tun0='${T:-ninguno}', en status del nodo: $S)" $OKX
  [ $OKX -eq 0 ] || { log "--- log del cliente $c (para distinguir fallo de la prueba de rechazo del nodo) ---"; docker exec "$c" tail -n 8 /tmp/ovpn.log 2>&1 | cut -c1-200 | tee -a "$OUT"; }
done
log "--- evidencia (linea del log del nodo que corresponde a cada cliente) ---"
L1=$(echo "$NL" | grep -E "VERIFY ERROR.*CN=$CN_ROGUE" | head -n 1); log "B1: ${L1:-ninguna}"
[ -n "$L1" ] && echo "$L1" | grep -qiE "unable to get (local )?issuer|self.signed|unknown"; check B1e "el nodo rechaza el certificado del CN ajeno por cadena de confianza" $?
L2=$(echo "$NL" | grep -E "VERIFY ERROR.*certificate has expired.*CN=$CN_EXP" | head -n 1); log "B2: ${L2:-ninguna}"
[ -n "$L2" ]; check B2e "el nodo rechaza el certificado del CN expirado por 'certificate has expired'" $?
L3=$(echo "$NL" | grep -E "$IP_NOTLS:[0-9]+ .*tls-crypt unwrap" | head -n 1); log "B3 (IP del cliente $IP_NOTLS): ${L3:-ninguna}"
[ -n "$L3" ]; check B3e "el nodo descarta los paquetes de ESE cliente sin tls-crypt valido" $?
L4=$(echo "$NL" | grep -E "$IP_BADKEY:[0-9]+ .*tls-crypt unwrap" | head -n 1); log "B6b (IP $IP_BADKEY): ${L4:-ninguna}"
[ -n "$L4" ]; check B6be "el nodo descarta los paquetes de ESE cliente con otra llave tls-crypt (fallo de autenticacion HMAC, no solo de longitud)" $?
L5=$(echo "$NL" | grep -E "$IP_WEAK:[0-9]+ " | grep -iE "protocol|version|no shared|alert|TLS Error|TLS handshake" | head -n 1); log "B6a (IP $IP_WEAK): ${L5:-ninguna}"
[ -n "$L5" ]; check B6ae "el nodo registra el fallo de negociacion TLS del cliente limitado a 1.1" $?
L6=$(echo "$NL" | grep -E "$IP_SRV:[0-9]+ " | grep -iE "VERIFY|key usage|ku |extended|Certificate does not have" | head -n 1); log "B6c (IP $IP_SRV): ${L6:-ninguna}"
[ -n "$L6" ]; check B6ce "el nodo rechaza el certificado de servidor usado como cliente (remote-cert-tls client)" $?
[ "$(in_status $CN_OK)" = 1 ]; check B0b "el cliente valido sigue conectado mientras los otros fallan" $?
CIPH=$(docker exec b2sec-ok grep -E "Control Channel: TLSv|Outgoing Data Channel: Cipher|Data Channel: cipher" /tmp/ovpn.log | head -n 3 | tr '\n' ' ' | cut -c1-260)
log "cifrado negociado por el cliente valido: $CIPH"
echo "$CIPH" | grep -qE "TLSv1\.[23]" && echo "$CIPH" | grep -q "AES-256-GCM"; check B6d "el cliente valido negocia TLS 1.2 o 1.3 y AES-256-GCM" $?
log "--- el tunel no alcanza servicios del propio nodo (INPUT en DROP salvo ICMP desde tun+) ---"
SRVIP="${IP_OK%.*}.1"
docker exec b2sec-ok sh -c "nc -z -w 3 $SRVIP 1194" >/dev/null 2>&1; X1=$?; docker exec b2sec-ok sh -c "nc -z -w 3 $SRVIP 7505" >/dev/null 2>&1; X2=$?
log "desde tun0 hacia $SRVIP: 1194 $([ $X1 -eq 0 ] && echo ABIERTO || echo sin respuesta); 7505 $([ $X2 -eq 0 ] && echo ABIERTO || echo sin respuesta)"
docker exec b2sec-ok ping -c 2 -W 2 "$SRVIP" >/dev/null 2>&1; XP=$?
[ $X1 -ne 0 ] && [ $X2 -ne 0 ] && [ $XP -eq 0 ]; check B6e "un cliente VPN no alcanza 1194 ni 7505 del nodo por el tunel (y el ICMP permitido si responde: control)" $?

log "--- B4: ACL por usuario hacia un lab simulado (172.20.250.0/24) ---"
start_client b2sec-b "$CN_B"; IP_B=$(wait_tun b2sec-b)
[ -n "$IP_B" ]; check B4pre "el cliente B conecta (sin esto B4 no significa nada): ${IP_B:-sin tun0}" $?
[ -n "$IP_B" ] || exit 1
docker network create --subnet 172.20.250.0/24 "$LAB" >/dev/null && docker run -d --name "$TARGET" --network "$LAB" --ip 172.20.250.10 --memory 32m --entrypoint sh "$IMAGE" -c 'sleep 100000' >/dev/null && docker network connect "$LAB" "$NODE"
check B4net "red y destino del lab simulado creados y el nodo conectado a ella" $?
T_IP=172.20.250.10
reach() { docker exec "$1" ping -c 2 -W 2 "$T_IP" >/dev/null 2>&1; }
acl() { # $@ = IPs de tunel con permiso
  { printf '*filter\n:LAB_ACL - [0:0]\n-F LAB_ACL\n'; for ip in "$@"; do printf -- '-A LAB_ACL -s %s/32 -d %s/32 -j ACCEPT\n' "$ip" "$T_IP"; done; printf 'COMMIT\n'; } | docker exec -i "$NODE" iptables-restore --noflush; }
reach b2sec-ok; RA=$?; reach b2sec-b; RB=$?
[ $RA -ne 0 ] && [ $RB -ne 0 ]; check B4a "sin regla en LAB_ACL: ni A ($IP_OK) ni B ($IP_B) alcanzan el lab" $?
acl "$IP_OK"; RC=$?; reach b2sec-ok; RA=$?; reach b2sec-b; RB=$?
[ $RC -eq 0 ] && [ $RA -eq 0 ] && [ $RB -ne 0 ]; check B4b "con regla solo para A: A alcanza su lab y B no" $?
acl "$IP_B"; RC=$?; reach b2sec-ok; RA=$?; reach b2sec-b; RB=$?
[ $RC -eq 0 ] && [ $RB -eq 0 ] && [ $RA -ne 0 ]; check B4b2 "con regla solo para B (control simetrico): B alcanza su lab y A no" $?
# Conexion TCP ya establecida de A hacia el lab: el FORWARD acepta ESTABLISHED,RELATED antes de LAB_ACL (entrypoint.sh)
acl "$IP_OK"
docker exec -d "$TARGET" sh -c "nc -l -p 9000 > /tmp/recv.txt" ; sleep 1
docker exec -d b2sec-ok sh -c "(echo antes; sleep 25; echo despues) | nc -w 40 $T_IP 9000"; sleep 3
acl; RC=$?; reach b2sec-ok; RA=$?; reach b2sec-b; RB=$?
[ $RC -eq 0 ] && [ $RA -ne 0 ] && [ $RB -ne 0 ] && [ "$(in_status $CN_OK)" = 1 ]; check B4c "al vaciar LAB_ACL: ni A ni B alcanzan el lab con conexiones NUEVAS y A sigue conectado (el corte es del acceso, no del tunel)" $?
sleep 28
GOT=$(docker exec "$TARGET" cat /tmp/recv.txt 2>/dev/null | tr '\n' ' ')
echo "$GOT" | grep -q antes && ! echo "$GOT" | grep -q despues; check "B4d" "una conexion TCP ya abierta por A deja de pasar al vaciar LAB_ACL: llego lo previo y no lo posterior (la regla ESTABLISHED no acepta lo que entra por tun+; recibio: '${GOT}')" $?

log "--- B5: exposicion y privilegios del cluster REAL (solo lectura) ---"
for n in 1 2 3; do c="cibersistema-openvpn-node$n"
  J=$(docker inspect -f '{{len .HostConfig.PortBindings}}|{{.HostConfig.Privileged}}|{{.HostConfig.ReadonlyRootfs}}|{{.HostConfig.CapDrop}}|{{.HostConfig.CapAdd}}|{{.HostConfig.SecurityOpt}}|{{.HostConfig.Memory}}' "$c" 2>/dev/null)
  log "$c: $J"
  IFS='|' read -r pb pv ro cd ca so mem <<< "$J"
  [ "$pb" = 0 ] && [ "$pv" = false ] && [ "$ro" = true ] && echo "$cd" | grep -qi all && echo "$so" | grep -q 'no-new-privileges:true' && [ "${mem:-0}" -gt 0 ]
  check "B5-n$n" "node$n: sin puertos publicados, sin privilegios, rootfs de solo lectura, cap_drop ALL, no-new-privileges:true, limite de memoria" $?
  [ "$(echo "$ca" | tr -d '[]' | tr ' ' '\n' | sort | tr '\n' ' ')" = "CAP_NET_ADMIN CAP_SETGID CAP_SETUID " ]; check "B5-c$n" "node$n: capacidades anadidas = solo NET_ADMIN, SETUID, SETGID (tiene: $ca)" $?
  PROCU=$(docker exec "$c" sh -c 'for p in /proc/[0-9]*; do [ "$(cat $p/comm 2>/dev/null)" = openvpn ] && awk "/^Uid:/{print \$2}" $p/status; done' 2>/dev/null | head -n 1 | tr -d '\r')
  PKIRO=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/openvpn/pki"}}{{.RW}}{{end}}{{end}}' "$c" 2>/dev/null)
  CAKEY=$(docker exec -u openvpn "$c" sh -c 'cat /etc/openvpn/pki/private/ca.key >/dev/null 2>&1 && echo LEE || echo no-lee' 2>/dev/null | tr -d '\r')
  OVU=$(docker exec "$c" id -u openvpn 2>/dev/null | tr -d '\r')
  log "$c: uid del proceso openvpn=${PROCU:-?} (usuario openvpn=${OVU:-?}); PKI RW=${PKIRO:-?}; 'openvpn' $CAKEY la llave de la CA"
  [ -n "$OVU" ] && [ "$OVU" != 0 ] && [ "$PROCU" = "$OVU" ] && [ "$PKIRO" = false ] && [ "$CAKEY" = no-lee ]; check "B5-u$n" "node$n: openvpn corre con su usuario dedicado, la PKI esta montada solo-lectura y ese usuario no puede leer la llave de la CA" $?
  LS=$(docker exec "$c" sh -c "netstat -ltn 2>/dev/null | awk '\$4 ~ /:7505\$/ {print \$4}'" | tr -d '\r' | sort -u | tr '\n' ' ')
  log "$c: escucha en el 7505 -> ${LS:-nada}"
  [ "$LS" = "127.0.0.1:7505 " ]; check "B5-l$n" "node$n: la gestion 7505 escucha unicamente en 127.0.0.1" $?
  IP_N=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$NET\").IPAddress}}" "$c" 2>/dev/null)
  docker run --rm --network "$NET" --entrypoint sh "$IMAGE" -c "nc -z -w 3 $IP_N 1194" >/dev/null 2>&1; P1=$?
  docker run --rm --network "$NET" --entrypoint sh "$IMAGE" -c "nc -z -w 3 $IP_N 7505" >/dev/null 2>&1; P2=$?
  [ $P1 -eq 0 ] && [ $P2 -ne 0 ]; check "B5-m$n" "node$n ($IP_N): el 1194 es alcanzable y la gestion 7505 NO lo es desde la red interna" $?
done

log "--- B8: un nodo comprometido no alcanza la plataforma ni el host ---"
redes() { docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$1" 2>/dev/null | tr ' \r' '\n\n' | grep '^ctf_' | sort | tr '\n' ' '; }
ip_red() { docker inspect -f "{{with index .NetworkSettings.Networks \"$2\"}}{{.IPAddress}}{{end}}" "$1" 2>/dev/null | tr -d '\r'; }
R=""; for n in 1 2 3; do [ "$(redes "cibersistema-openvpn-node$n")" = "ctf_vpn_network " ] || R="$R node$n"; done
for h in "$HAPROXY" cibersistema-haproxy-alt; do
  [ "$(redes "$h")" = "ctf_vpn_edge ctf_vpn_network " ] && [ "$(docker exec "$h" cat /proc/sys/net/ipv4/ip_forward | tr -d '\r')" = 0 ] || R="$R $h"; done
[ -z "$R" ]; check B8-r "los nodos solo estan en vpn_network (y redes de labs); los dos HAProxy, en vpn_network y vpn_edge y sin reenvio IP${R:+ (mal:$R)}" $?
[ "$(docker network inspect -f '{{.Internal}} {{index .Options "com.docker.network.bridge.gateway_mode_ipv4"}}' "$NET" | tr -d '\r')" = "true isolated" ]; check B8-i "vpn_network es internal y el host no tiene direccion en ella" $?
IP_BK=$(ip_red "${COMPOSE_PREFIX}-backend-1" ctf_app_network); IP_FR=$(ip_red "${COMPOSE_PREFIX}-frontend-1" ctf_app_network); IP_LG=$(ip_red uchm-logto ctf_app_network)
IP_PG=$(ip_red "${COMPOSE_PREFIX}-postgres-1" ctf_data_network); IP_HA=$(ip_red "$HAPROXY" "$NET"); IP_HB=$(ip_red cibersistema-haproxy-alt "$NET")
GW_EDGE=$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' ctf_vpn_edge | tr -d '\r')
DEST="$IP_BK:4000 $IP_FR:3000 $IP_LG:3001 $IP_LG:3002 $IP_PG:5432 $GW_EDGE:3000"
SONDA="for t in $DEST; do nc -z -w 3 \${t%:*} \${t##*:} 2>/dev/null && echo \$t; done; nc -z -w 3 $IP_HA 1194 && nc -z -w 3 $IP_HB 1194 && echo haproxy-ok"
# Control: cada destino existe y responde desde una red que si debe llegar (frontend publicado en el host: desde vpn_edge).
desde() { local i; for i in 1 2 3; do docker run --rm --network "$1" --entrypoint sh "$IMAGE" -c "nc -z -w 3 $2 $3" >/dev/null 2>&1 && return 0; sleep 1; done; MAL="$MAL $2:$3"; }
MAL=""; for v in "$IP_BK" "$IP_FR" "$IP_LG" "$IP_PG" "$IP_HA" "$IP_HB" "$GW_EDGE"; do [ -n "$v" ] || MAL="$MAL ip-vacia"; done
if [ -z "$MAL" ]; then desde ctf_app_network "$IP_BK" 4000; desde ctf_app_network "$IP_FR" 3000; desde ctf_app_network "$IP_LG" 3001; desde ctf_app_network "$IP_LG" 3002; desde ctf_data_network "$IP_PG" 5432; desde ctf_vpn_edge "$GW_EDGE" 3000; fi
[ -z "$MAL" ]; check B8-0 "control: todos los destinos responden desde una red con acceso${MAL:+ (fallan:$MAL)}" $?
for n in 1 2 3; do
  R=$(docker exec "cibersistema-openvpn-node$n" sh -c "$SONDA" 2>/dev/null | tr -d '\r' | tr '\n' ' ')
  [ "$R" = "haproxy-ok " ]; check "B8-n$n" "node$n: no alcanza backend, frontend, Logto, Postgres ni el host, y si a los dos HAProxy (respondieron: ${R:-nada})" $?
done
# Atacante con NET_ADMIN (lo tienen los nodos) que se anade una ruta: por el HAProxy, por la primera IP de la red y directa por la interfaz.
for via in "via $IP_HA" "via ${IP_HA%.*}.1" "dev eth0"; do
  R=$(docker run --rm --network "$NET" --cap-add NET_ADMIN --entrypoint sh "$IMAGE" -c "ip route add default $via 2>/dev/null; ip route show default | grep -q . && echo ruta; $SONDA" 2>/dev/null | tr -d '\r' | tr '\n' ' ')
  [ "$R" = "ruta haproxy-ok " ] || { [ "$via" = "via ${IP_HA%.*}.1" ] && [ "$R" = "haproxy-ok " ]; }; check "B8-a" "anadiendo ruta por defecto '$via' tampoco alcanza ninguno (respondieron: ${R:-nada})" $?
done
HP=$(docker inspect -f '{{range $p,$b := .NetworkSettings.Ports}}{{range $b}}{{$p}}->{{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$HAPROXY" 2>/dev/null)
log "$HAPROXY publica: ${HP:-nada}"
[ "$(echo $HP | tr ' ' '\n' | grep -c .)" -ge 1 ] && ! echo "$HP" | tr ' ' '\n' | grep -v '^$' | grep -qv "^1194/tcp->"; check B5-h "HAProxy publica unicamente 1194/tcp (todas sus publicaciones)" $?
HJ=$(docker inspect -f 'Privileged={{.HostConfig.Privileged}} ReadonlyRootfs={{.HostConfig.ReadonlyRootfs}} CapDrop={{.HostConfig.CapDrop}} CapAdd={{.HostConfig.CapAdd}} SecurityOpt={{.HostConfig.SecurityOpt}} Memory={{.HostConfig.Memory}} User={{.Config.User}}' "$HAPROXY" 2>/dev/null)
log "OBSERVACION B5-h2 (informativa): endurecimiento de $HAPROXY -> $HJ"
echo "$HJ" | grep -q "Privileged=false" && ! echo "$HJ" | grep -q "CapDrop=\[ALL\]" && log "  -> HAProxy NO descarta capacidades, no tiene rootfs de solo lectura ni limite de memoria: es un hueco de minimo privilegio (RNF-02) en docker-compose.yml, fuera del alcance de esta prueba de modificar."

log "--- B7: paridad de endurecimiento entre los 3 nodos (repo y contenedor en ejecucion) ---"
for n in 1 2 3; do
  MISS=""; for d in "crl-verify /etc/openvpn/pki/crl.pem" "tls-crypt /etc/openvpn/pki/tls-crypt.key" "remote-cert-tls client" "data-ciphers AES-256-GCM" "tls-version-min 1.2" "user openvpn" "group openvpn" "management 127.0.0.1 7505"; do
    grep -qx "$d" "$REPO/openvpn-cluster/config/server-node$n.conf" || MISS="$MISS [repo:$d]"
    docker exec "cibersistema-openvpn-node$n" grep -qx "$d" /etc/openvpn/openvpn.conf 2>/dev/null || MISS="$MISS [en ejecucion:$d]"
  done
  [ -z "$MISS" ]; check "B7-n$n" "node$n carga todas las directivas de endurecimiento${MISS:+ (faltan:$MISS)}" $?
done

log "=== RESULTADO: $PASS cumplen, $FAIL fallan ==="
[ "$FAIL" -eq 0 ]
