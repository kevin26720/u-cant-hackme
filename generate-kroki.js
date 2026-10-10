const fs = require('fs');
const zlib = require('zlib');

const d1 = `graph TD
    classDef ext fill:#e8f4fd,stroke:#2196F3,color:#000
    classDef rou fill:#fef3c7,stroke:#F59E0B
    classDef back fill:#f0fdf4,stroke:#16A34A
    classDef vic fill:#fce7f3,stroke:#DB2777

    subgraph EXT
        PC[Laptop del Hacker]:::ext
    end
    INT((1194 UDP))
    
    subgraph DOCKER
        OVPN[ctf-openvpn Gateway]:::rou
        subgraph NET_APP
            NEST[Backend NestJS]:::back
        end
        subgraph NET_VPN
            V1[Victima 1 SQLi]:::vic
        end
    end
    
    PC --> INT
    INT --> OVPN
    NEST -.-> V1
    NEST -.-> OVPN
    OVPN --> V1
`;

const d2 = `sequenceDiagram
    participant E as Laptop Hacker
    participant N as API Backend
    participant O as Contenedor VPN
    participant V as Victima Docker

    E->>N: Iniciar Lab
    N-->>V: Crea contenedor
    N-->>E: Config OVPN
    
    E->>O: Connect 1194
    O-->>E: Sesion generada
    
    E->>O: Escaneo Nmap
    O->>V: Enruta capa 2
    V-->>O: Respuesta TCP
    O-->>E: Port scan results
`;

const d3 = `sequenceDiagram
    participant V as Victima Docker
    participant H as Laptop Hacker
    
    H->>H: NC escucha 9001
    H->>V: Payload Reverse Shell
    Note right of V: bash TCP Reverse Shell
    
    V->>H: Solicita conexion a laptop
    H-->>V: Conexion Aceptada
    V->>H: Shell Activa
`;

function getKrokiUrl(code) {
    const data = Buffer.from(code, 'utf8');
    const compressed = zlib.deflateSync(data);
    const result = compressed.toString('base64url');
    return "https://kroki.io/mermaid/svg/" + result;
}

const url1 = getKrokiUrl(d1);
const url2 = getKrokiUrl(d2);
const url3 = getKrokiUrl(d3);

const content = "# 📡 Arquitectura Profunda de la VPN\n\n" +
"---\n\n" +
"## 1. Topología de Red\n\n" +
"![Topologia](" + url1 + ")\n\n" +
"---\n\n" +
"## 2. Flujo de Ataque\n\n" +
"![Flujo Conexión](" + url2 + ")\n\n" +
"---\n\n" +
"## 3. Reverse Shell Bidireccional\n\n" +
"![Reverse Shell](" + url3 + ")\n"

fs.writeFileSync('d:\\cibersistema\\VPN_ARQUITECTURA.md', content);
console.log('Update via Kroki ok!');
