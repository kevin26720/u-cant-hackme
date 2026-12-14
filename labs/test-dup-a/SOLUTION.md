# Solución: Forensic Analysis: Hidden Messages

## Vector de ataque

`/log` es el registro de peticiones del servidor web: cada línea de petición va seguida del `User-Agent`
del cliente. Una petición `POST /contact` lleva la flag como User-Agent.

## Herramientas

- `curl`, `grep`, `sort`, `uniq`

## Pasos

```bash
curl -s http://OBJETIVO/log -o log.txt
# Lista los User-Agent vistos y cuántas veces aparecen: el raro aparece una sola vez
grep '^User-Agent:' log.txt | sort | uniq -c | sort -n
```

## La flag

Es el User-Agent raro, generado para cada instancia del reto:
`CTF{HIDDEN_IN_PLAIN_SIGHT_<16 caracteres hexadecimales>}`.
