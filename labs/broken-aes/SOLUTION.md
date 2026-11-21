# Solución: Crypto Challenge: Broken AES

## Vector de ataque

`POST /encrypt` (campo de formulario `data`, en hexadecimal) devuelve
`base64(AES-128-ECB(clave, data || token))`. La clave es aleatoria y nunca sale del servidor, pero:

- ECB cifra cada bloque de 16 bytes por separado: bloques de texto iguales dan bloques cifrados iguales.
- El token secreto (la flag) se añade detrás de datos que controla el atacante.

Juntas, las dos cosas permiten el ataque clásico **ECB byte a byte**: la flag se recupera de byte en
byte sin conocer nunca la clave.

## Herramientas

- Python 3 (basta la biblioteca estándar)

## Pasos

### 1. Confirmar ECB

```bash
curl -s -d "data=$(printf 'A%.0s' {1..32} | xxd -p)" http://OBJETIVO/encrypt | base64 -d | xxd
# los dos primeros bloques de 16 bytes son idénticos -> ECB
```

### 2. Recuperar el token byte a byte

Para el siguiente byte desconocido, envía `15 - (len(conocido) % 16)` bytes de relleno: el byte
desconocido pasa a ser el último de un bloque cuyos otros 15 bytes conoces. Después construye ese mismo
bloque con todos los últimos bytes posibles y compara. Enviando todos los bloques candidatos en una
misma petición basta una petición por byte:

```python
import base64, urllib.parse, urllib.request
URL = "http://OBJETIVO/encrypt"

def enc(b):
    body = urllib.parse.urlencode({"data": b.hex()}).encode()
    return base64.b64decode(urllib.request.urlopen(URL, body).read())

known, cands = b"", [bytes([c]) for c in range(32, 127)]
while not known.endswith(b"}"):
    pad = b"A" * (15 - len(known) % 16)
    prefix = (pad + known)[-15:]
    ct = enc(b"".join(prefix + c for c in cands) + pad)
    blocks = [ct[i:i + 16] for i in range(0, len(ct), 16)]
    target = blocks[len(cands) + len(known) // 16]
    known += next(c for i, c in enumerate(cands) if blocks[i] == target)
print(known.decode())
```

## La flag

El token es la flag, generada para cada instancia del reto:
`CTF{ECB_MODE_IS_INSECURE_<16 caracteres hexadecimales>}`.
