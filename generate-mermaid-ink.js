const fs = require('fs');

const d1 = `graph TD
    classDef ext fill:#e8f4fd,stroke:#2196F3,color:#fff
    classDef rou fill:#fef3c7,stroke:#F59E0B
    classDef back fill:#f0fdf4,stroke:#16A34A
    classDef vic fill:#fce7f3,stroke:#DB2777

    subgraph EXT[Entorno Estudiante]
        PC[Laptop del Hacker]:::ext
    end
    INT((1194 UDP))
    subgraph DOCKER[Docker Engine]
        OVPN[ctf-openvpn Gateway]:::rou
        subgraph NET_APP[app_network]
            NEST[Backend NestJS]:::back
        end
        subgraph NET_VPN[vpn_network]
            V1[Victima 1 SQLi]:::vic
        end
    end
    PC --> INT
    INT --> OVPN
    NEST -. API .-> V1
    NEST -. Certs .-> OVPN
    OVPN --> Iptables --> NET_VPN
`;

const d2 = `sequenceDiagram
    participant E as Laptop Hacker
    participant N as API Backend
    participant O as Contenedor VPN
    participant V as Victima Docker

    E->>N: Iniciar Lab
    N-->>V: Crea contenedor (10.8.0.10)
    N-->>E: Entregar config OVPN
    
    E->>O: Connect UDP 1194
    O-->>E: Sesion generada (IP 10.8.0.5)
    
    E->>O: Escaneo Nmap 10.8.0.10
    O->>V: Enruta capa 2
    V-->>O: Respuesta TCP Mapeada
    O-->>E: Port scan results
`;

const d3 = `sequenceDiagram
    participant V as Victima Docker
    participant H as Laptop Hacker
    
    H->>H: NC escucha 9001
    H->>V: Inyecta Payload RCE HTTP
    Note right of V: bash TCP Reverse Shell 10.8.0.5
    
    V->>H: Solicita conexion a laptop
    Note left of H: ¡Magia! La VPN redirige correctamente
    H-->>V: Conexion Aceptada
    V->>H: Shell Activa
`;

function getInkUrl(code) {
    const jsonStr = JSON.stringify({ code: code, mermaid: { theme: 'default' } });
    // Usamos base64url para evitar que caracteres especiales de base64 como '+' y '/' se dañen en la URL al generar la ruta.
    const b64 = Buffer.from(jsonStr).toString('base64url');
    return `https://mermaid.ink/img/${b64}`;
}

const url1 = getInkUrl(d1);
const url2 = getInkUrl(d2);
const url3 = getInkUrl(d3);

const content = `# 📡 Arquitectura Profunda de la VPN

---

## 1. Topología de Red

![Topologia](${url1})

---

## 2. Flujo de Ataque

![Flujo Conexión](${url2})

---

## 3. Reverse Shell Bidireccional

![Reverse Shell](${url3})
`;

fs.writeFileSync('d:\\cibersistema\\VPN_ARQUITECTURA.md', content);
console.log('Fixed Base64Url done!');
