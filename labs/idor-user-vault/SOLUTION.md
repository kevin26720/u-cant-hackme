# Solución: Web: Insecure Direct Object Reference (IDOR)

## Vulnerabilidad

Referencia directa insegura a objetos (CWE-639, OWASP A01: control de acceso roto). El endpoint
`/api/notes?user_id=<id>` comprueba que hay una sesión iniciada, pero no que el `user_id` pedido sea el
del usuario de esa sesión. Cualquier usuario autenticado lee las notas privadas de cualquier otro.

## Herramientas

Navegador (herramientas de desarrollo) o `curl`.

## Pasos

1. Inicia sesión con la cuenta de invitado que aparece en la página (`guest` / `guest`).
2. En el panel, la consulta de notas usa `/api/notes?user_id=<tu id>`.
3. Cambia el identificador por el del administrador (`1`):

   ```bash
   curl -c c.txt -d 'username=guest&password=guest' http://<IP>/login
   curl -b c.txt 'http://<IP>/api/notes?user_id=1'
   ```

   Entre las notas del administrador hay una clasificada con la flag.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

Comprobar en el servidor, en cada petición, que el recurso pertenece al usuario de la sesión (o que su
rol le permite verlo). Mejor aún: no aceptar el `user_id` del cliente y tomarlo de la sesión.
