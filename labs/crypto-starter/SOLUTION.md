# Solución: Crypto Starter: Broken Caesar Cipher

## Vector de ataque

La página principal muestra el mensaje secreto cifrado con César y un desplazamiento "secreto". El
servicio también cifra cualquier texto que le envíes (`POST /encrypt`), lo que delata el desplazamiento
al momento. Es 13 (ROT13), así que cifrar otra vez el texto cifrado lo descifra.

## Herramientas

- `curl`, `tr` (o el ROT13 de CyberChef)

## Pasos

### 1. Sacar el desplazamiento con un texto elegido

```bash
curl -s -d "message=abc" http://OBJETIVO/encrypt | grep -o 'Encrypted: <code>[^<]*'
# Encrypted: <code>nop    -> a->n: desplazamiento 13
```

### 2. Descifrar el mensaje

```bash
curl -s http://OBJETIVO/ | grep -o 'Encrypted message: <code>[^<]*' | sed 's/.*<code>//' \
  | tr 'A-Za-z' 'N-ZA-Mn-za-m'
```

## La flag

El mensaje descifrado es la flag, generada para cada instancia del reto:
`CTF{CAESAR_IS_BROKEN_<16 caracteres hexadecimales>}`.
