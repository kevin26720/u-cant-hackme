# Writeup: Digital Footprint

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

Log analysis to find the hidden flag

## Herramientas Necesarias

- `curl`

## Pasos

### Reconnaissance

Start the server and access it using a web browser or curl to see the logs.

```bash
curl http://localhost:80/
```

### Exploitation

Make a GET request to the server with the query parameter 'flag=CTF{hidden_in_logs}' to find the flag.

```bash
curl http://localhost:80/?flag=CTF{hidden_in_logs}
```

## Flag

`CTF{hidden_in_logs}`

## Writeup Detallado

# Writeup: Digital Footprint
## Introduction
The challenge provides a web server that hosts logs. The goal is to analyze the logs to find the hidden flag.
## Solution
1. Start the server and access it using a web browser or curl to see the logs.
2. Make a GET request to the server with the query parameter 'flag=CTF{hidden_in_logs}' to find the flag.
## Conclusion
The flag is hidden in a single log entry and can be found by making a specific GET request to the server.
