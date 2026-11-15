# Writeup: Crypto Challenge: Broken AES

## Attack vector

`POST /encrypt` (form field `data`, hex) returns `base64(AES-128-ECB(key, data || token))`. The key
is random and never leaves the server, but:

- ECB encrypts each 16-byte block independently: equal plaintext blocks give equal ciphertext blocks.
- The secret token (the flag) is appended to data the attacker controls.

Together this allows the classic **ECB byte-at-a-time** attack: the flag is recovered one byte at a
time without ever learning the key.

## Tools

- Python 3 (standard library is enough)

## Steps

### 1. Confirm ECB

```bash
curl -s -d "data=$(printf 'A%.0s' {1..32} | xxd -p)" http://TARGET/encrypt | base64 -d | xxd
# the first two 16-byte blocks are identical -> ECB
```

### 2. Recover the token byte by byte

For the next unknown byte, send `15 - (len(known) % 16)` filler bytes: the unknown byte becomes the
last byte of a block whose other 15 bytes are known. Then build the same block with every possible
last byte and compare. Sending all candidate blocks in one request keeps it to one request per byte:

```python
import base64, urllib.parse, urllib.request
URL = "http://TARGET/encrypt"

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

## Flag

The token is the flag, generated for each lab instance: `CTF{ECB_MODE_IS_INSECURE_<16 hex chars>}`.
