# 🐳 Diagrama de Despliegue UML

Este es un **Diagrama de Despliegue** formal de acuerdo al estándar UML. A diferencia de un diagrama de flujo o arquitectura, este diagrama muestra cómo el software está distribuido en los nodos de hardware, los entornos de ejecución (Docker Engine), los contenedores (`<<Container>>`) y las interfaces físicas/virtales (Puertos y Sockets).

![UML Deployment](https://kroki.io/plantuml/svg/eJydVc1u2kAQvu9TjHwih4BJSNVakdU0UCVVQiiQ9Fgt3oFsMbPW7tohqvJIfYq-WDVeiCAipIoP1nq--fk8nvn82XlpfbnIhZtrKqSVC7iXpB6s9h4JpjJ3uIGRUeiwgE68YbSS5mw8iYVgB4guyaMl9NCCISroLflRRvBbAADIzBsLUc_5UmlJHqHRlxXOpDL2IALpoHRoN10vZDZHC427QR_Oc43kMTje14B4Whceoa20Mha-_v3jdGagcaWpXMKFcf4ggtPTLlY6wzRdUSmM9RCNzweQHMdxXOcs-LSB3nYHkLTbnzoB5dMG2qqkbdmSWsowlaYz2bx2VHwStWfg1q0doEczTchcekvMSq8NQY8qbQ0tkPwzNb6eDyGDLIqfhP7B2DnHf7FazRD6wbIVyFdmFoUhJA9R5qeHU2vIIymOPDfkpSa0acpU19CLBPUHsF5PZeYh6uPSN385OCuKaMvtaetpH4UJf62dDFbIGwSc_zaCs8Hlf9dX0suJdBjKF8b5mUW3o76a7C09CJGj71fQ_vDetzd5LhdyR_EA7CVwdXUN10Zh7l6r_vTa0FQFvT40kEA7bn5sxs24ddR5a4RMgVQVtOMVqoL28r8pkHh5eT_RvreDuZxAo6tJLnRmDnbQyOWkvZfHXZkTWjnJcd8ch1O417epyRVaiFq5nNTjw3oCXW2R9enxubi7MzmLEesXHB6mQUsggYvxeCCCWAU7qwgkcNsdCBGc2LxeRBFwNlUFCfG8oGxZ70oCw95oDC34MRJrG-NqAgmwpJ10jo-2kNWgBbTd7hx3xHYkSxYksFKqs8ElNLjD1uQHIoDNZhq6nHD3LUqP0IIR_0XSVAieg1NOtfLpn41haEqvabZdatWsOs0QpUpTUYe8xK5NSR7Y44byRy7xGUmVi_wf-q3dEw)

### Elementos Estructurales:
*   **Nodos (Nodes):** Representan el hardware físico (Servidor Linux) y el motor de ejecución (Docker Engine).
*   **Componentes (Components):** Cada contenedor que levantamos en tu `docker-compose.yml` está listado como componente en tiempo real.
*   **Artefactos (Artifacts):** Es el software corriendo por dentro de ese contenedor (La API de NestJS, el servidor de Postgres, el worker de RabbitMQ y la integración con DeepSeek).
*   **Vínculos (Communication Paths):** Demostrando cómo el Backend accede al montaje físico en disco del volumen `/labs` y cómo se conecta al proxy seguro `docker-socket-proxy` (`tcp://dockerproxy:2375`) para aislar los derechos de creación dinámica de otros componentes (`<<Create>>`), previniendo exposición directa del socket de Docker.
