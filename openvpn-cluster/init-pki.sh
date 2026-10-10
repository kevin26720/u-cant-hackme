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
    exit 0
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
chmod 644 "$EASYRSA_PKI/crl.pem" "$EASYRSA_PKI/ca.crt" "$EASYRSA_PKI/dh.pem" "$EASYRSA_PKI/tls-crypt.key"
echo "[SUCCESS] PKI ready."
