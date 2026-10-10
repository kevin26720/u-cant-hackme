const fs = require('fs');
const zlib = require('zlib');

const diag = `graph TD
    classDef frontend fill:#3b82f6,color:#fff,stroke:#1d4ed8
    classDef backend fill:#10b981,color:#fff,stroke:#047857
    classDef db fill:#f59e0b,color:#fff,stroke:#b45309
    classDef vpn fill:#8b5cf6,color:#fff,stroke:#5b21b6
    classDef ai fill:#ec4899,color:#fff,stroke:#be185d
    classDef ext fill:#1f2937,color:#fff,stroke:#000

    User((Estudiante Web)):::ext
    Hacker((Hacker VPN)):::ext
    DEEPSEEK[DeepSeek API]:::ai

    subgraph HOST [Physical Host / Servidor]
        SOCK((/var/run/docker.sock))
        VOL[(Volumen Local: /labs)]
        
        subgraph COMPOSE [Docker Compose]
            FE[Frontend Next.js:3000]:::frontend
            BE[Backend NestJS:4000]:::backend
            DB[(PostgreSQL 16:5432)]:::db
            OVPN[OpenVPN:1194 UDP]:::vpn
        end
        
        subgraph DYN [Contenedores Dinamicos]
            LAB1[Lab Instancia 1]
            LABN[Lab Instancia N]
        end
    end

    User -->|HTTP TCP 3000| FE
    FE -->|WebSocket/API 4000| BE
    Hacker -->|UDP 1194| OVPN
    
    BE -->|SQL TCP 5432| DB
    BE -->|HTTPS 443| DEEPSEEK
    BE -->|Gestión| OVPN
    
    BE -->|Orquesta Contenedores| SOCK
    SOCK -.-> LAB1
    SOCK -.-> LABN
    
    VOL -. Montaje ReadOnly .-> LAB1
`;

function getKrokiUrl(code) {
    const data = Buffer.from(code, 'utf8');
    const compressed = zlib.deflateSync(data);
    const result = compressed.toString('base64url');
    return "https://kroki.io/mermaid/svg/" + result;
}

const url = getKrokiUrl(diag);

const content = `# 🐳 Diagrama de Despliegue Docker (Docker Compose)

Este documento representa cómo está acoplada la plataforma a nivel de contenedores y puertos físicos de acuerdo a la receta del tu actual \`docker-compose.yml\` de la plataforma.

---

## Topología de Contenedores

![Diagrama de Despliegue](${url})

---

### Resumen de la Orquestación

*   **Frontend (Puerto 3000):** Cliente en Next.js. Habla únicamente con el puerto 4000 de NestJS.
*   **Backend NestJS (Puerto 4000):** Es el cerebro de la operación. Consume \`Postgres\` para guardar progreso, consume a \`DeepSeek\` para inteligencia artificial local y tiene acceso al sagrado \`/var/run/docker.sock\`.
*   **Docker Socket (/var/run/docker.sock):** Al montar esto en el backend, permitimos que el código TypeScript levante, escanee o destruya laboratorios virtuales en vivo. NestJS actúa como su propio Orquestador (Kubernetes-lite).
*   **Volumen de Labs (\`/labs\`):** Montado desde tu disco local hacia los contenedores. Contiene los Dockerfiles y assets.
*   **OpenVPN (Puerto 1194):** Puerta de entrada independiente en UDP. Mapea al estudiante de afuera hacia adentro a la \`vpn_network\`.
`;

fs.writeFileSync('d:\\cibersistema\\DOCKER_DEPLOYMENT.md', content);
console.log('Deployment docs written!');
