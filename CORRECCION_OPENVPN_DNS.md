# Corrección de Conectividad OpenVPN: Pérdida de Internet por Conflicto de DNS (Split-Tunnel)

---

## 1. Síntoma Reportado y Diagnóstico Previo

### Síntoma
Al conectar el cliente OpenVPN mediante el archivo `.ovpn` descargado de la plataforma, el usuario logra comunicarse con el clúster VPN, pero **pierde la conexión a Internet en su máquina** (navegadores sin acceso a sitios web, servicios como Discord o mensajería inaccesibles).

### Diagnóstico Erróneo Inicial (Ancho de Banda)
Se sospechó que la velocidad del proveedor del usuario (< 30 Mbps) causaba la caída de la conexión.
- **Realidad técnica:** El consumo de una sesión VPN hacia laboratorios CTF basados en navegador o terminal SSH oscila entre **10 Kbps y 50 Kbps**. Una conexión de 30 Mbps (~3.75 MB/s) excede ampliamente los requisitos de ancho de banda. La velocidad de la red no influye en la pérdida de conectividad.

---

## 2. Causa Raíz Técnica

El fallo se debe a un **conflicto de resolución de nombres (DNS) en una arquitectura de túnel dividido (*Split-Tunnel*)**:

```
[ Cliente Windows / Linux ]
       │
       ├── Tráfico CTF (172.20.0.0/16) ────────> Túnel OpenVPN (tun0) ──> Contenedor Reto
       │
       └── Tráfico Internet General (0.0.0.0/0) ─> Router Local / Wi-Fi  ──> Internet Real
```

1. **Topología Split-Tunnel:**  
   La configuración del clúster OpenVPN está diseñada para enrutar **únicamente** el rango de los retos mediante:
   ```text
   push "route 172.20.0.0 255.255.0.0"
   ```
   El cortafuegos interno del contenedor OpenVPN (`entrypoint.sh`) bloquea explícitamente cualquier reenvío hacia Internet u otras redes:
   ```bash
   iptables -A FORWARD -i tun+ -o eth0 -j DROP
   iptables -A FORWARD -i tun+ -j DROP
   ```
   Por ende, el contenedor OpenVPN **no actúa como puerta de enlace a Internet (*Default Gateway*)**.

2. **Inyección de DNS Públicos:**  
   En las configuraciones de los tres nodos del clúster existían las directivas:
   ```text
   push "dhcp-option DNS 1.1.1.1"
   push "dhcp-option DNS 8.8.8.8"
   ```

3. **Mecanismo de Bloqueo en el Sistema Operativo del Cliente:**  
   - En sistemas Windows (especialmente con **OpenVPN Connect v3** o clientes con protección contra fugas de DNS / *block-outside-dns* activada), al recibir servidores DNS desde la VPN, el sistema operativo configura dichos DNS en el adaptador virtual TAP/Wintun y **bloquea las peticiones DNS a través de la tarjeta Wi-Fi/Ethernet física** para prevenir fugas de privacidad (*DNS Leaks*).
   - Sin embargo, las direcciones `1.1.1.1` y `8.8.8.8` no pertenecen al rango `172.20.0.0/16`. Cuando el sistema intenta resolver dominios por la VPN, las peticiones son descartadas por las reglas de `iptables` del contenedor.
   - **Efecto:** Ningún dominio (Google, GitHub, Discord, etc.) puede ser resuelto. Al usuario le parece que el Internet "murió", aunque a nivel de capa IP la conectividad siga existiendo.

---

## 3. Corrección Aplicada

Los retos del CTF se acceden exclusivamente por su dirección IP privada (`http://172.20.x.x`), por lo que **no se requiere resolución de nombres DNS dentro del túnel**.

### Archivos Modificados
Se eliminaron las directivas `push "dhcp-option DNS ..."` en los tres nodos del clúster:
- `openvpn-cluster/config/server-node1.conf`
- `openvpn-cluster/config/server-node2.conf`
- `openvpn-cluster/config/server-node3.conf`

### Diferencia (Diff)
```diff
--- a/openvpn-cluster/config/server-nodeX.conf
+++ b/openvpn-cluster/config/server-nodeX.conf
@@ -27,8 +27,6 @@ server 10.8.X.0 255.255.255.0
 topology subnet
 push "route 172.20.0.0 255.255.0.0"
-push "dhcp-option DNS 1.1.1.1"
-push "dhcp-option DNS 8.8.8.8"
 
 # Session Settings
 keepalive 10 120
```

### Resultado
Al no inyectar servidores DNS desde la VPN:
- El adaptador virtual del cliente solo recibe la ruta estática para `172.20.0.0/16`.
- El cliente mantiene los servidores DNS asignados por su router doméstico/proveedor de Internet.
- La navegación en Internet continúa operando sin interrupciones simultáneamente con el acceso a los laboratorios del CTF.

---

## 4. Despliegue y Alternativa Provisional

### Despliegue en el Servidor / Docker
Para aplicar el cambio en un entorno en ejecución, basta con reiniciar los nodos OpenVPN:
```bash
docker compose restart openvpn-node1 openvpn-node2 openvpn-node3
```
*(No requiere reconstruir imágenes, ya que los archivos `.conf` están montados como volúmenes de solo lectura).*

### Solución Temporal del Lado del Cliente (Workaround)
Si un usuario utiliza un perfil `.ovpn` antiguo que aún recibe estas directivas, puede forzar a su cliente a ignorarlas añadiendo la siguiente línea al inicio de su archivo `.ovpn`:
```text
pull-filter ignore "dhcp-option DNS"
```
