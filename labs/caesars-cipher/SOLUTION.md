# Writeup: Crypto Challenge: Caesar's Cipher

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

The encryption method used is a simple Caesar's Cipher with a fixed shift value.

## Herramientas Necesarias



## Pasos

### Reconnaissance

Observe the encrypted flag and the encryption interface.

### Exploitation

Try to decrypt the flag by brute-forcing the shift value.

### Flag_capture

Once the shift value is found, decrypt the flag.

## Flag

`CTF{CAESAR_IS_WEAK}`

## Writeup Detallado

# Writeup: Crypto Challenge: Caesar's Cipher
## Introduction
The challenge provides an encryption/decryption service with a weak encryption method.
## Solution
1. Observe the encrypted flag: `WKHUH LV D VHFUHW`.
2. Try to decrypt the flag by brute-forcing the shift value.
3. Once the shift value is found, decrypt the flag.
## Decryption
The encrypted flag can be decrypted by shifting each letter back by the shift value.
## Flag
The decrypted flag is: `CTF{CAESAR_IS_WEAK}`
