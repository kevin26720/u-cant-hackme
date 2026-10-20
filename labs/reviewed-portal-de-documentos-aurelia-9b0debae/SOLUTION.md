# Solución — Portal de Documentos Aurelia

**Vulnerabilidad:** Path Traversal (CWE-22) con una sanitización insuficiente
(CWE-180: la validación se hace antes de normalizar). **Dificultad:** easy.

## Resumen

El visor `/ver?doc=<archivo>` lee `/app/docs/<archivo>`. Para "protegerse" elimina
la secuencia `../` **una sola vez** con `nombre.replace("../", "")`. Como el
reemplazo no es recursivo, una entrada como `....//` se convierte en `../`.
La flag está en `/flag.txt`, dos niveles por encima de `/app/docs`.

## Paso a paso

1. Abre la portada y entra a un documento: la URL es `/ver?doc=manual-calidad.txt`.
2. Pide un archivo inexistente, por ejemplo `/ver?doc=../../flag.txt`. La página
   responde *«No existe el documento «flag.txt»»*: el filtro borró los `../`
   y el servidor buscó `/app/docs/flag.txt`. Ahora sabes que el filtro es
   un simple reemplazo de texto.
3. Una ruta absoluta (`/flag.txt`) tampoco funciona: se concatena al directorio
   base (`/app/docs//flag.txt`).
4. Esquiva el filtro con `....//`. Tras eliminar el `../` interior queda `../`:

   ```
   /ver?doc=....//....//flag.txt
   ```

   El servidor arma `/app/docs/` + `../../flag.txt` → `/flag.txt`.
5. La página muestra el contenido de `/flag.txt`:
   `CTF{el_filtro_ingenuo_no_detiene_path_traversal}`

## Remediación

No intentes "limpiar" la entrada: resuelve la ruta final y comprueba que sigue
dentro del directorio permitido, o usa una lista cerrada de documentos.

```python
import os

BASE = os.path.realpath("/app/docs")
PERMITIDOS = {"manual-calidad.txt", "politica-vacaciones.txt"}

def leer_documento(nombre):
    if nombre not in PERMITIDOS:          # lista blanca (mejor opción)
        return None
    ruta = os.path.realpath(os.path.join(BASE, nombre))
    if os.path.commonpath([BASE, ruta]) != BASE:   # defensa en profundidad
        return None
    with open(ruta, encoding="utf-8") as fh:
        return fh.read()
```

Otras medidas: ejecutar la aplicación con un usuario sin privilegios y sin acceso
de lectura a archivos sensibles, y no devolver en los errores la ruta interna.
