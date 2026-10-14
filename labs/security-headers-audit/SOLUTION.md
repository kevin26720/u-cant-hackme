# Solución: Cabeceras y cookies

## Descripción de la vulnerabilidad
La aplicación no establece cabeceras de seguridad (CSP, X-Frame-Options, HSTS, X-Content-Type-Options) y la cookie de sesión se crea sin los flags **HttpOnly**, **Secure** ni **SameSite** (CWE-1004, CWE-614, CWE-693). Además, el rol se almacena en una cookie manipulable por el cliente (`role=guest`) y el servidor confía en ese valor para la autorización.

## Pasos para explotar la vulnerabilidad

1. **Abrir la aplicación**  
   Accede a `http://localhost` (o la IP del contenedor). Verás un panel de "TechNova Solutions" con un botón para iniciar sesión como invitado.

2. **Auditar las cabeceras de respuesta**  
   Usa las herramientas de desarrollo del navegador (F12 → pestaña Red) o `curl -v` para inspeccionar las respuestas. Por ejemplo:
