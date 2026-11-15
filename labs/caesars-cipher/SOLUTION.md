# Writeup: Crypto Challenge: Caesar's Cipher

## Attack vector

The home page shows the flag encrypted with a Caesar cipher. The shift is chosen at random when the
lab starts, but the same page encrypts any message with that shift (a chosen-plaintext oracle).
A Caesar cipher has only 25 keys, so even without the oracle a brute force is instant.

## Tools

- `curl`, `tr` or a few lines of Python

## Steps

### 1. Read the encrypted flag

```bash
curl -s http://TARGET/ | grep -o 'Encrypted flag: <code>[^<]*'
```

### 2. Recover the shift with the oracle

```bash
curl -s -d "message=a" http://TARGET/ | grep -o 'Encrypted message: <code>[^<]*'
# e.g. <code>h  -> a->h: shift 7
```

### 3. Decrypt

```python
def dec(s, k):
    return "".join(chr((ord(c) - b - k) % 26 + b) if c.isalpha() else c
                   for c in s for b in [97 if c.islower() else 65])
print(dec("<encrypted flag>", 7))
```

Letters move, digits and symbols (`{`, `_`, `}`) stay: `CTF` becomes something like `JAM`, which
also gives the shift away.

## Flag

Generated for each lab instance: `CTF{CAESAR_IS_WEAK_<16 hex chars>}`.
