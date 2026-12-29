# Hardened OpenVPN Container Image
# Based on minimal Alpine Linux to reduce vulnerability footprint
# Base fijada por digest (Alpine 3.23) para que la imagen no cambie sin aviso. Cambiar de rama de Alpine puede
# cambiar la version de OpenVPN y exige repetir la bateria de pruebas.
FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2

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
