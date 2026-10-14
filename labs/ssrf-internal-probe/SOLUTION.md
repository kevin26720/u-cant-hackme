# SSRF: sondeo interno

## Descripción
La aplicación "WebStatus Checker" permite a los usuarios introducir una URL y el servidor realiza una petición HTTP a esa dirección para mostrar el estado y contenido. No existe validación del destino, por lo que es vulnerable a **Server-Side Request Forgery (SSRF)** según CWE-918.

Dentro del mismo contenedor, en `127.0.0.1:3001`, hay un pequeño servicio HTTP simulado que devuelve el contenido de `/flag.txt`. El puerto 3001 no está expuesto al exterior, pero el servidor vulnerable puede acceder a él.

## Pasos para explotar

1. Abre la aplicación en tu navegador (normalmente en `http://<IP-del-reto>/`).
2. Observa que hay un formulario donde puedes introducir una URL.
3. En lugar de una URL externa, introduce `http://127.0.0.1:3001/`.
4. Haz clic en "Comprobar".
5. El servidor hará una petición al servicio interno y mostrará en el resultado el contenido de `/flag.txt`.
6. La flag aparecerá en el cuerpo de la respuesta, con el formato `CTF{...}`.

## Remediación
Para mitigar SSRF en aplicaciones NestJS (y Node.js en general) se recomienda:

- **Validar y filtrar las URLs de entrada**:
  - Permitir únicamente los esquemas `http` y `https`.
  - Bloquear direcciones IP privadas, de loopback, enlace local y rangos reservados (127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, etc.).
  - Usar una biblioteca como `ipaddr.js` o `net.isIP` para comprobar si una IP es privada.
- **Usar listas blancas de dominios permitidos** si la funcionalidad solo necesita acceder a ciertos sitios.
- **Deshabilitar redirecciones automáticas** o validar cada redirección.
- **Aislar la lógica de peticiones en un entorno restringido** (p. ej., un microservicio con permisos limitados y sin acceso a la red interna).
- **Aplicar cortafuegos a nivel de sistema** para limitar las conexiones salientes del contenedor.

### Ejemplo de validación en código NestJS

