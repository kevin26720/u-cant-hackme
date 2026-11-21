# Solución: Crypto Challenge: Caesar's Cipher

## Vector de ataque

La página principal muestra la flag cifrada con César. El desplazamiento se elige al azar cuando arranca
el reto, pero la misma página cifra cualquier mensaje con ese desplazamiento (un oráculo de texto
elegido). César solo tiene 25 claves, así que incluso sin el oráculo la fuerza bruta es inmediata.

## Herramientas

- `curl`, `tr` o unas líneas de Python

## Pasos

### 1. Leer la flag cifrada

```bash
curl -s http://OBJETIVO/ | grep -o 'Encrypted flag: <code>[^<]*'
```

### 2. Sacar el desplazamiento con el oráculo

```bash
curl -s -d "message=a" http://OBJETIVO/ | grep -o 'Encrypted message: <code>[^<]*'
# por ejemplo <code>h  -> a->h: desplazamiento 7
```

### 3. Descifrar

```python
def dec(s, k):
    return "".join(chr((ord(c) - b - k) % 26 + b) if c.isalpha() else c
                   for c in s for b in [97 if c.islower() else 65])
print(dec("<flag cifrada>", 7))
```

Las letras se desplazan; los dígitos y los símbolos (`{`, `_`, `}`) no: `CTF` se convierte en algo como
`JAM`, que también delata el desplazamiento.

## La flag

Se genera para cada instancia del reto: `CTF{CAESAR_IS_WEAK_<16 caracteres hexadecimales>}`.
