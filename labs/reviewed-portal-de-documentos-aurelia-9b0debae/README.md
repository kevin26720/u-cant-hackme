# Portal de Documentos Aurelia

Reto web **didáctico** de Path Traversal (CWE-22). Es una aplicación vulnerable a
propósito que corre aislada en un contenedor, sin conexiones salientes; el único
objetivo es leer la flag guardada dentro del propio contenedor.

- **Stack:** Python 3.11.9 (solo librería estándar), imagen `python:3.11.9-slim-bookworm`.
- **Puerto:** 80 · **Usuario:** `ctfplayer` (sin privilegios) · **Dificultad:** easy · **Puntos:** 150.
- **Objetivo:** leer `/flag.txt`. Formato de la flag: `CTF{...}`.

## Enunciado

Aurelia Logística publica sus documentos internos en un portal. El visor lee el
archivo indicado en el parámetro `doc`, y los desarrolladores añadieron un filtro
para impedir que se salga del directorio de documentos. ¿Es suficiente?

## Ejecución local

```bash
docker build -t portal-documentos-aurelia .
docker run --rm -p 8080:80 portal-documentos-aurelia
# http://localhost:8080
```

## Archivos

| Archivo | Contenido |
|---|---|
| `app.py` | Servidor HTTP del portal (contiene la vulnerabilidad) |
| `docs/` | Documentos de ejemplo que sirve el visor |
| `Dockerfile` | Imagen del reto y flag |
| `HINTS.json` | Tres pistas progresivas |
| `SOLUTION.md` | Solución paso a paso y remediación |
