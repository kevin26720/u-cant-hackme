#!/bin/sh
# One-shot PKI bootstrap for the shared_pki volume (easy-rsa layout, same one
# the backend uses to issue/revoke client certs). Idempotent: does nothing if
# a CA already exists.
set -e

export EASYRSA_PKI=/pki
export EASYRSA_BATCH=1
EASYRSA=/usr/share/easy-rsa/easyrsa

if [ -f "$EASYRSA_PKI/ca.crt" ] && [ -f "$EASYRSA_PKI/crl.pem" ] && [ -f "$EASYRSA_PKI/tls-crypt.key" ]; then
    echo "[INFO] PKI already initialised, skipping."
    chmod 600 "$EASYRSA_PKI/tls-crypt.key"   # corrige volúmenes creados con 0644
    exit 0
fi

# Proteccion contra la perdida silenciosa de certificados (RNF-03/RNF-01): si la PKI esta
# incompleta pero ya hay certificados de USUARIO emitidos (issued/*.crt que no sean de los
# nodos), reinicializar crearia una CA nueva e invalidaria a todos. En ese caso se aborta con
# un aviso y no se toca nada. Una PKI a medias sin certificados de usuario (primer arranque
# interrumpido) se sigue reconstruyendo sola, como antes. Reinicializacion deliberada:
# PKI_FORCE_REINIT=1 (restaurar antes una copia del volumen si se puede).
has_users=0
if [ -d "$EASYRSA_PKI/issued" ]; then
    for c in "$EASYRSA_PKI"/issued/*.crt; do
        [ -e "$c" ] || continue
        case "$(basename "$c")" in server-node*.crt) ;; *) has_users=1; break ;; esac
    done
fi
if [ "$has_users" = "1" ]; then
    missing=""
    for f in ca.crt crl.pem tls-crypt.key; do [ -f "$EASYRSA_PKI/$f" ] || missing="$missing $f"; done
    if [ "${PKI_FORCE_REINIT:-0}" != "1" ]; then
        echo "[ERROR] PKI incompleta (falta:$missing) pero hay certificados de usuario emitidos." >&2
        echo "[ERROR] Reinicializar crearia una CA nueva e invalidaria todos los certificados. No se toca nada." >&2
        echo "[ERROR] Restaura una copia del volumen shared_pki; si de verdad quieres empezar de cero: PKI_FORCE_REINIT=1." >&2
        exit 1
    fi
    echo "[WARN] PKI_FORCE_REINIT=1: se descarta la PKI existente (falta:$missing); los certificados de usuario dejaran de ser validos."
fi

echo "[INFO] Initialising PKI..."
find "$EASYRSA_PKI" -mindepth 1 -delete   # discard any half-built PKI
$EASYRSA init-pki soft
$EASYRSA --req-cn="CTF-Platform-CA" build-ca nopass
for n in 1 2 3; do
    $EASYRSA build-server-full "server-node$n" nopass
    cp "$EASYRSA_PKI/issued/server-node$n.crt" "$EASYRSA_PKI/server-node$n.crt"
    cp "$EASYRSA_PKI/private/server-node$n.key" "$EASYRSA_PKI/server-node$n.key"
done
openssl dhparam -dsaparam -out "$EASYRSA_PKI/dh.pem" 2048
openvpn --genkey secret "$EASYRSA_PKI/tls-crypt.key"
$EASYRSA gen-crl

# Nodes drop to nobody after start and re-read the CRL on each connection;
# keys are read as root before the drop.
chmod 755 "$EASYRSA_PKI"
chmod 644 "$EASYRSA_PKI/crl.pem" "$EASYRSA_PKI/ca.crt" "$EASYRSA_PKI/dh.pem"
# tls-crypt.key: secreto compartido; lo leen root (nodos, antes del drop a nobody) y el backend (root, dueño).
chmod 600 "$EASYRSA_PKI/tls-crypt.key"
echo "[SUCCESS] PKI ready."
