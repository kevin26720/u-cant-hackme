# Solución: Forensic File Analysis: Hidden Message

## Vector de ataque

`/log.txt` es un log del sistema de 400 líneas. Todas menos una repiten un pequeño conjunto de mensajes
normales; la distinta (de `backupd`) está codificada en ROT13 y contiene la flag (`CTF{` se convierte en
`PGS{`).

## Herramientas

- `curl`, `grep`, `tr` (o CyberChef)

## Pasos

```bash
curl -s http://OBJETIVO/log.txt -o log.txt
# Las líneas del principio ya apuntan a ROT13 ("Or does it?"). Busca la línea que no es como las demás:
cut -d: -f4- log.txt | sort | uniq -c | sort -n | head
grep backupd log.txt
# Descodifícala
grep backupd log.txt | cut -d: -f4- | tr 'A-Za-z' 'N-ZA-Mn-za-m'
# note to self: the key is CTF{...}
```

## La flag

Se genera para cada instancia del reto: `CTF{HIDDEN_MESSAGE_FOUND_<16 caracteres hexadecimales>}`.
