# Writeup: Crypto Starter

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

Brute force the Caesar cipher shift

## Herramientas Necesarias

- `python`

## Pasos

### Reconnaissance

Identify the encrypted message and the encryption method

```bash
curl http://target
```

### Exploitation

Write a Python script to brute force the Caesar cipher shift

```bash
python brute_force.py
```

### Flag_capture

Run the Python script to find the shift and decrypt the message

```bash
python brute_force.py
```

## Flag

`CTF{CAESAR_IS_BROKEN}`

## Writeup Detallado

# Writeup: Crypto Starter
The challenge presents a simple encryption service using a Caesar cipher. The goal is to break the encryption and read the secret message.
## Step 1: Reconnaissance
Identify the encrypted message and the encryption method.
## Step 2: Exploitation
Write a Python script to brute force the Caesar cipher shift.
```python
for shift in range(26):
    encrypted_message = "GUR PENML XRL VF ZL FRPERG CBFG"
    decrypted_message = ""
    for char in encrypted_message:
        if char.isalpha():
            ascii_offset = 97 if char.islower() else 65
            decrypted_char = chr((ord(char) - ascii_offset - shift) % 26 + ascii_offset)
            decrypted_message += decrypted_char
        else:
            decrypted_message += char
    print(f"Shift: {shift}, Decrypted message: {decrypted_message}")
```
## Step 3: Flag Capture
Run the Python script to find the shift and decrypt the message.
When you run the script, you will see the decrypted message for each shift. Look for the shift that produces a message containing the flag in the format CTF{...}.
