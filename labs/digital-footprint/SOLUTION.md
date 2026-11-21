# Solución: Digital Footprint: Metadata Mishap

## Vector de ataque

El PDF filtrado (`/document.pdf`) conserva los metadatos de la herramienta que lo generó. El campo
`Author` delata a quien lo filtró y el campo `Subject` contiene la flag, guardada como cadena
hexadecimal de PDF (`<...>`): un simple `strings | grep CTF` no la encuentra, pero cualquier lector de
metadatos sí.

## Herramientas

- `curl` y `exiftool` o `pdfinfo` (poppler-utils), o `xxd`

## Pasos

```bash
curl -s -o document.pdf http://OBJETIVO/document.pdf
exiftool document.pdf      # Author: John Doe, Subject: CTF{...}
# o bien
pdfinfo document.pdf
# o a mano: el diccionario Info está en texto plano dentro del fichero
grep -a '/Subject' document.pdf | sed -E 's/.*\/Subject <([0-9a-f]+)>.*/\1/' | xxd -r -p
```

## La flag

Es el asunto (Subject) del documento, generado para cada instancia del reto:
`CTF{leaked_by_john_doe_<16 caracteres hexadecimales>}`.
