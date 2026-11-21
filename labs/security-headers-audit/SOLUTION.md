# Solución: Cabeceras y cookies

## Vulnerabilidad

La aplicación no envía cabeceras de seguridad (CSP, X-Frame-Options, HSTS, X-Content-Type-Options) y su
cookie de sesión se crea sin `HttpOnly`, `Secure` ni `SameSite` (CWE-1004, CWE-614, CWE-693). Lo más
grave: el rol del usuario se guarda en una cookie que controla el cliente (`role=guest`) y el servidor
confía en ese valor para autorizar (CWE-565). Basta con cambiarla a `admin`.

## Herramientas

Navegador (F12: pestañas Red y Aplicación/Almacenamiento) o `curl`.

## Pasos

1. Abre la aplicación (panel de "TechNova Solutions") e inicia sesión como invitado.
2. Audita las cabeceras de la respuesta:

   ```bash
   curl -i -X POST http://<IP>/login
   ```

   No aparecen cabeceras de seguridad y la respuesta fija `Set-Cookie: role=guest; Path=/`, sin
   `HttpOnly`.
3. Como la cookie no es `HttpOnly`, se puede editar desde la consola del navegador
   (`document.cookie = "role=admin; path=/"`) o enviarla a mano con el rol elevado:

   ```bash
   curl -b 'role=admin' http://<IP>/admin
   ```

4. La página de administración muestra la flag.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

Guardar el rol en el servidor (sesión) o en un token firmado, nunca en una cookie que el cliente puede
editar; marcar las cookies con `HttpOnly; Secure; SameSite=Lax`; y añadir las cabeceras de seguridad
(por ejemplo con `helmet` en Express).
