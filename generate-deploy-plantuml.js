const fs = require('fs');
const zlib = require('zlib');

const plantumlDiag = `@startuml
skinparam handwritten false
skinparam nodesep 40
skinparam ranksep 50

node "Internet / Red Externa" {
    actor "Estudiante (Navegador)" as user
    actor "Hacker (VPN Cliente)" as hacker
}

cloud "DeepSeek API" as deepseek

node "Servidor Físico (Linux Host)" <<Device>> {
    port "TCP :3000" as p3000
    port "UDP :1194" as p1194
    port "/var/run/docker.sock" as dsock

    node "Docker Engine" <<Execution Environment>> {
        
        node "app_network" <<Bridge Network>> {
            component "ctf-frontend" <<Container>> as frontend {
                artifact "Next.js App"
            }
            
            component "ctf-backend" <<Container>> as backend {
                artifact "NestJS API"
            }
            
            database "ctf-postgres" <<Container>> as db {
                artifact "PostgreSQL 16"
            }
        }
        
        node "vpn_network" <<Bridge Network : 10.8.0.0/24>> {
            component "ctf-openvpn" <<Container>> as vpn {
                artifact "OpenVPN Server"
            }
            
            component "ctf-lab (Dinamico)" <<Container>> as lab1 {
                artifact "Vulnerable App"
            }
        }
    }
    
    folder "/labs" <<Host Directory>> as labsVol
}

user --> p3000 : HTTP
hacker --> p1194 : UDP

p3000 --> frontend
p1194 --> vpn

frontend --> backend : REST / WS
backend --> db : TCP 5432
backend --> deepseek : HTTPS 443

backend --> dsock : Docker API (Control)
dsock ..> lab1 : <<Create / Start>>

vpn <--> lab1 : NAT Routing

backend --> labsVol : <<Read>>
lab1 --> labsVol : <<Mount ReadOnly>>

@enduml`;

function getKrokiUrl(code, type = 'plantuml') {
    const data = Buffer.from(code, 'utf8');
    const compressed = zlib.deflateSync(data);
    const result = compressed.toString('base64url');
    return "https://kroki.io/" + type + "/svg/" + result;
}

const url = getKrokiUrl(plantumlDiag);

const content = "# 🐳 Diagrama de Despliegue UML\n\n" +
"Este es un **Diagrama de Despliegue** formal de acuerdo al estándar UML. A diferencia de un diagrama de flujo o arquitectura, este diagrama muestra cómo el software está distribuido en los nodos de hardware, los entornos de ejecución (Docker Engine), los contenedores (`<<Container>>`) y las interfaces físicas/virtales (Puertos y Sockets).\n\n" +
"![UML Deployment](" + url + ")\n\n" +
"### Elementos Estructurales:\n" +
"*   **Nodos (Nodes):** Representan el hardware físico (Servidor Linux) y el motor de ejecución (Docker Engine).\n" +
"*   **Componentes (Components):** Cada contenedor que levantamos en tu `docker-compose.yml` está listado como componente en tiempo real.\n" +
"*   **Artefactos (Artifacts):** Es el software corriendo por dentro de ese contenedor (La API de NestJS, el servidor de Postgres, el worker de RabbitMQ y la integración con DeepSeek).\n" +
"*   **Vínculos (Communication Paths):** Demostrando cómo el Backend accede al montaje físico en disco del volumen `/labs` y cómo se conecta al `/var/run/docker.sock` para tener derechos de creación dinámica de otros componentes (`<<Create>>`).\n";

fs.writeFileSync('d:\\cibersistema\\DOCKER_DEPLOYMENT.md', content);
console.log('UML Deployment diagram written with PlantUML!');
