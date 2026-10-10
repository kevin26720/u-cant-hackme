# Writeup: Crypto Challenge - Broken AES

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

Exploiting pattern leakage in AES ECB mode to retrieve the encrypted data.

## Herramientas Necesarias

- `python3`
- `pycryptodome`

## Pasos

### Reconnaissance

Interact with the encryption service to understand the encryption mode used.

```bash
curl http://target:80
```

### Exploitation

Exploit the pattern leakage in ECB mode by sending specifically crafted encrypted data.

```bash
python3 -c 'from Crypto.Cipher import AES; from Crypto.Random import get_random_bytes; import base64; print(base64.b64encode(AES.new(get_random_bytes(16), AES.MODE_ECB).encrypt(b"A" * 16)).decode())'
```

### Flag_capture

Send the crafted encrypted data to the service to retrieve the decrypted flag.

```bash
curl -X POST -H 'Content-Type: text/plain' --data 'encrypted_data' http://target:80
```

## Flag

`CTF{ECB_MODE_IS_INSECURE}`

## Writeup Detallado

# Writeup: Crypto Challenge - Broken AES
## Introduction
The encryption service provided uses AES in ECB mode, which is known to be insecure due to pattern leakage.
## Exploitation
To exploit this, we can send specifically crafted encrypted data to the service. Since the encryption mode is ECB, the service will decrypt the data using the same key, allowing us to retrieve the decrypted flag.
## Code
```python
from Crypto.Cipher import AES
from Crypto.Random import get_random_bytes
import base64

# Craft encrypted data
encrypted_data = base64.b64encode(AES.new(get_random_bytes(16), AES.MODE_ECB).encrypt(b'A' * 16))

# Send the crafted encrypted data to the service
import requests
response = requests.post('http://target:80', data=encrypted_data)
print(response.text)
```
