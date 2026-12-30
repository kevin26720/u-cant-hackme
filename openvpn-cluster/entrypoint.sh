#!/bin/bash
set -e

echo "[INFO] Starting OpenVPN container initialization..."

# 1. Ensure TUN device node exists
if [ ! -c /dev/net/tun ]; then
    echo "[INFO] Creating TUN device node..."
    mkdir -p /dev/net
    mknod /dev/net/tun c 10 200
    chmod 600 /dev/net/tun
fi

# 2. Enable IP forwarding (required to route client traffic to external networks)
# Gracefully handle write errors if running without privilege to modify sysctl directly
echo "[INFO] Checking IP forwarding status..."
if ! sysctl -w net.ipv4.ip_forward=1 >/dev/null 2>&1; then
    echo "[WARNING] Unable to configure sysctl net.ipv4.ip_forward. Ensuring host has it enabled."
    # Fallback check
    if [ "$(cat /proc/sys/net/ipv4/ip_forward)" -ne 1 ]; then
        echo "[ERROR] IP forwarding is disabled on the host/container and cannot be enabled."
        exit 1
    fi
fi

# 3. Interfaz de la red de los nodos y HAProxy (vpn_network). NO se puede suponer eth0: tras reiniciar un nodo con
# redes de laboratorio ya conectadas, Docker numera las interfaces en un orden que cambia de un reinicio a otro
# (comprobado: con las reglas en la interfaz equivocada el nodo queda inalcanzable para HAProxy hasta recrearlo).
# Tampoco hay ruta por defecto que la señale, porque la red es internal: es la unica fuera de 172.20.0.0/16, el
# rango de las redes de los labs.
VPN_IF=$(ip -4 -o addr show scope global | awk '$2 !~ /^tun/ && $4 !~ /^172\.20\./ { print $2; exit }')
if [ -z "$VPN_IF" ]; then
    echo "[WARNING] No se encontro la interfaz de vpn_network; se supone eth0."
    VPN_IF=eth0
fi
echo "[INFO] vpn_network esta en la interfaz $VPN_IF"

# 3b. Configure iptables for Isolation and SNAT
echo "[INFO] Configuring iptables rules for isolation..."

# Limpiar reglas previas
iptables -F FORWARD
iptables -t nat -F POSTROUTING

# Establecer política de denegación por defecto para reenvío
iptables -P FORWARD DROP

# Permitir respuestas de los laboratorios hacia el túnel. Solo si NO entran por tun+:
# el tráfico que sale del cliente VPN siempre pasa por LAB_ACL, de modo que al
# revocar/vaciar la ACL las conexiones ya establecidas también dejan de pasar.
iptables -A FORWARD ! -i tun+ -m state --state ESTABLISHED,RELATED -j ACCEPT

# DENEGAR tráfico de la VPN hacia la red de los nodos y HAProxy (vpn_network, interfaz $VPN_IF)
iptables -A FORWARD -i tun+ -o "$VPN_IF" -j DROP

# Denegar explícitamente tráfico entre clientes VPN
iptables -A FORWARD -i tun+ -o tun+ -j DROP

# Lista de permisos por usuario: el backend la reescribe (iptables-restore)
# con una regla "-s <IP del túnel>/32 -d <IP de su laboratorio>/32 -j ACCEPT"
# por cada laboratorio activo cuyo dueño tiene la VPN conectada. Vacía por
# defecto: ningún cliente VPN alcanza ningún laboratorio sin permiso.
iptables -N LAB_ACL 2>/dev/null || iptables -F LAB_ACL
iptables -A FORWARD -i tun+ -j LAB_ACL
iptables -A FORWARD -i tun+ -j DROP

# Tráfico ENTRANTE al propio nodo: denegar por defecto. Solo el 1194 por vpn_network ($VPN_IF)
# (HAProxy/clientes), loopback (gestión de OpenVPN para el backend), respuestas
# a conexiones salientes y ping desde el túnel. Ningún cliente VPN ni contenedor
# de lab (eth1+) alcanza servicios del nodo.
iptables -F INPUT
iptables -A INPUT -i lo -j ACCEPT
iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A INPUT -i "$VPN_IF" -p tcp --dport 1194 -j ACCEPT
iptables -A INPUT -i tun+ -p icmp --icmp-type echo-request -j ACCEPT
iptables -P INPUT DROP

# Aplicar MASQUERADE solo para el tráfico dirigido a los laboratorios
iptables -t nat -A POSTROUTING -s 10.8.0.0/16 -d 172.20.0.0/16 -j MASQUERADE

# 4. Start OpenVPN using the provided configuration
# We use exec to replace the shell process, preserving PID 1 for correct signal handling (SIGTERM)
if [ -z "$1" ]; then
    echo "[ERROR] No configuration file specified. Usage: entrypoint.sh /etc/openvpn/server.conf"
    exit 1
fi

echo "[INFO] Handing control over to OpenVPN with configuration: $1"
exec openvpn --config "$1"
