# Writeup: Crypto Starter: Broken Caesar Cipher

## Attack vector

The home page shows the secret message encrypted with a Caesar cipher whose shift is "secret".
The service also encrypts any text you send (`POST /encrypt`), which reveals the shift at once.
The shift is 13 (ROT13), so encrypting the ciphertext again decrypts it.

## Tools

- `curl`, `tr` (or CyberChef's ROT13)

## Steps

### 1. Find the shift with a chosen plaintext

```bash
curl -s -d "message=abc" http://TARGET/encrypt | grep -o 'Encrypted: <code>[^<]*'
# Encrypted: <code>nop    -> a->n: shift 13
```

### 2. Decrypt the message

```bash
curl -s http://TARGET/ | grep -o 'Encrypted message: <code>[^<]*' | sed 's/.*<code>//' \
  | tr 'A-Za-z' 'N-ZA-Mn-za-m'
```

## Flag

The decrypted message is the flag, generated for each lab instance:
`CTF{CAESAR_IS_BROKEN_<16 hex chars>}`.
