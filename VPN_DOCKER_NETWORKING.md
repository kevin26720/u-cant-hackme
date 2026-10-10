# 🌐 Topología de Red: ¿Cómo sale a Internet un contenedor VPN?

Es una excelente pregunta. Si Docker crea redes aisladas para sus contenedores, ¿cómo demonios puede el contenedor VPN hablar con el mundo real para que tú te conectes desde tu casa?

La respuesta reside en la arquitectura nativa del **Kernel de Linux**, específicamente en cómo Docker manipula las reglas de **Iptables** y hace **NAT** (Traducción de Direcciones de Red).

---

## 1. El Mito del Aislamiento Total

Cuando despliegas el contenedor `ctf-openvpn` dentro de tu red (`app_network`), es cierto que se le asigna una IP completamente interna, por ejemplo `172.18.0.2`. Desde el punto de vista del contenedor, no existe Internet, solo ve esa red pequeña.

Sin embargo, en el archivo `docker-compose.yml`, configuramos esta línea crítica:
```yaml
ports:
  - "1194:1194/udp"
```

Esa simple línea le dice a Docker: *"Perfora un agujero desde la interfaz de red pública del servidor físico real y conéctalo al contenedor"*.

---

## 2. El Flujo de "Entrada" (Inbound): Desde tu Laptop al Servidor

Cuando desde tu casa ejecutas `openvpn ctf.ovpn`, la petición viaja por la infraestructura de tu país y llega al VPS o Servidor donde tienes la plataforma CTF alojada.

Aquí ocurre el primer gran truco de magia, el **Port Forwarding via DNAT**:

1. El paquete llega a la tarjeta de red del Servidor Cloud (Ej: IP pública `203.0.113.50`).
2. El sistema operativo (Linux) revisa la tabla de firewall (`iptables -t nat`).
3. Ve una regla inyectada silenciosamente por Docker: *"Cualquier paquete UDP 1194 entrante a la IP pública, módificale el destino (Destination NAT) para que apunte a `172.18.0.2`"*.
4. El puente de red de Docker (`docker0` o el bridge particular) toma el paquete modificado y lo lanza directo a dentro del contenedor OpenVPN.

El contenedor de OpenVPN recibe el paquete, lo abre, verifica y sella el túnel contigo. **Para el Contenedor, fue como si el atacante le hubiera hablado internamente!**

---

## 3. El Flujo de "Salida" (Outbound): Del VPN al Internet

Al revés: ¿Qué pasa cuando el contenedor VPN tiene que responderte (Enviarte resultados del ataque, o devolverte shells)?

1. El contenedor lanza el paquete a su "Default Gateway", que es el Bridge de Docker.
2. El paquete sale del entorno puro de Docker y llega a la máquina Host física.
3. El Host revisa sus tablas `iptables`. Aplica otra magia de Docker llamada **MASQUERADE** (SNAT).
4. El Host agarra el paquete, borra la remitente `172.18.0.2`, y firma el paquete poniendo su propia IP pública (`203.0.113.50`).
5. El paquete vuela y llega a tu portátil en casa. Tu portátil ve la IP pública del servidor CTF y asume que es el Servidor real quien le responde.

---

## 4. La Regla de los Tres Mundos del Contenedor VPN

De forma simplificada y abstracta, nuestro único contenedor de OpenVPN es capaz de tocar 3 "universos" simultáneamente gracias a lo anterior:

1. **La Pata Pública (Mediante NAT de Docker):** Habla con el Internet real para recibir a los Hackers externos y devolver paquetes en el puerto 1194.
2. **La Pata de Gestión (`app_network`):** Como está atado también a la red de backend, el código Node.js (NestJS) le puede inyectar configuraciones por debajo del capó de forma muy veloz sin ir a Internet.
3. **La Pata de Laboratorios (`vpn_network`):** Su pata mágica interna, donde inyecta las peticiones crudas del hacker (ej. el escaneo TCP/80 de un reto web) directamente a IPs aisladas (ej.`10.8.0.11`).

### Resumen
No importa cuán enterrada o metida en subredes privadas esté un contenedor en Docker. Siempre que levantes un puerto (`ports: - "HOST:CONTENEDOR"`) y el host base posea Internet entrante, el Kernel interceptará los paquetes físicos de las placas de red madre y los inyectará quirúrgicamente al contenedor, ocultando absolutamente toda esta complejidad al software.
