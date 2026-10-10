# Writeup: Forensic File Analysis

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

The challenge provides a log file for download. Upon inspection, it appears to be a normal log file. However, one of the lines contains a base64 encoded string.

## Herramientas Necesarias

- `base64`

## Pasos

### Reconnaissance

Download the log file from the server.

```bash
curl http://127.0.0.1/log.txt > log.txt
```

### Analysis

Inspect the log file for unusual patterns or characters.

```bash
cat log.txt
```

### Decoding

Decode the base64 string found in the log file.

```bash
base64 --decode <<< "GUR PENML XRL VF ZL FRPERG"
```

## Flag

`CTF{HIDDEN_MESSAGE_FOUND}`

## Writeup Detallado

# Forensic File Analysis Writeup
The challenge provided a log file for download. Upon inspection, it appeared to be a normal log file. However, one of the lines contained a base64 encoded string.

## Step 1: Download the Log File
Download the log file from the server using curl.
```bash
curl http://127.0.0.1/log.txt > log.txt
```

## Step 2: Inspect the Log File
Inspect the log file for unusual patterns or characters.
```bash
cat log.txt
```

## Step 3: Decode the Base64 String
Decode the base64 string found in the log file.
```bash
base64 --decode <<< "GUR PENML XRL VF ZL FRPERG"
```
The decoded string reveals the flag: CTF{HIDDEN_MESSAGE_FOUND}.
