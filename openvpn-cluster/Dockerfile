# Hardened OpenVPN Container Image
# Based on minimal Alpine Linux to reduce vulnerability footprint
# Base fijada por digest (Alpine 3.20.10) para que la imagen no cambie sin aviso. Provisional: la rama 3.20
# de Alpine ya no recibe correcciones (fin de soporte en 2026); migrar a una versión con soporte es la
# recomendación V6-c (cambia OpenVPN y exige repetir la batería de pruebas).
FROM alpine:3.20@sha256:d9e853e87e55526f6b2917df91a2115c36dd7c696a35be12163d44e6e2a4b6bc

# Maintainer metadata
LABEL maintainer="DevSecOps Team" \
      description="Hardened OpenVPN image supporting active-active configurations and DCO"

# Install necessary packages, perform security upgrades, and clean caches immediately
RUN apk update && apk upgrade --no-cache && apk add --no-cache \
        openvpn \
        iptables \
        bash \
        openssl \
        easy-rsa \
    && rm -rf /var/cache/apk/* /tmp/*

# Create directory structure for OpenVPN configurations, PKI keys, and CRLs
RUN mkdir -p /etc/openvpn /etc/openvpn/crl /run /var/log/openvpn \
    && chmod 751 /etc/openvpn \
    && chmod 700 /etc/openvpn/crl

# Copy entrypoint script
COPY init-pki.sh /usr/local/bin/init-pki.sh
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh /usr/local/bin/init-pki.sh

# The nodes listen on TCP only (proto tcp-server in config/server-node*.conf)
EXPOSE 1194/tcp

# Healthcheck to verify the openvpn process is running
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD pgrep openvpn || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
