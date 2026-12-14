# Solución: Digital Footprint: Hidden Tracker

## Vector de ataque

`/logs/access.log` (formato combinado) mezcla el tráfico normal de la tienda con un cliente "píxel de
seguimiento" (`10.13.37.66`) que exfiltra datos: cada petición a `/static/pixel.gif` lleva un número de
secuencia (`seq`) y 8 caracteres hexadecimales (`d`). Los trozos se registran desordenados. Ordenados
por `seq`, unidos y descodificados de hexadecimal, forman la flag.

## Herramientas

- `curl`, `awk`, `sort`, `grep`, `xxd`

## Pasos

```bash
curl -s http://OBJETIVO/logs/access.log -o access.log
# Peticiones por IP de cliente: la que no encaja
awk '{print $1}' access.log | sort | uniq -c | sort -n
# Sus peticiones
grep '^10.13.37.66' access.log | head
# Reconstruir: ordenar por seq, unir d y descodificar
grep -o 'pixel.gif?seq=[0-9]*&d=[0-9a-f]*' access.log \
  | sed -E 's/.*seq=([0-9]+)&d=([0-9a-f]+)/\1 \2/' | sort -n | awk '{printf "%s", $2}' | xxd -r -p; echo
```

## La flag

Se genera para cada instancia del reto: `CTF{hidden_in_logs_<16 caracteres hexadecimales>}`.
