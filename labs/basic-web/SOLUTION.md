# Solución: Recon: Hidden Endpoints

## Vulnerabilidad

Información expuesta por reconocimiento (CWE-200). El servidor esconde una ruta sin enlazarla desde
ninguna página, pero la anuncia en `robots.txt`, un fichero público que cualquiera puede leer.

## Herramientas

Navegador o `curl`.

## Pasos

1. Abre la página principal: solo dice que hay una flag escondida en el servidor.
2. Pide el fichero estándar para buscadores:

   ```bash
   curl http://<IP>/robots.txt
   ```

   Devuelve `Disallow: /secret`.
3. Visita la ruta prohibida:

   ```bash
   curl http://<IP>/secret
   ```

   La respuesta contiene la flag.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

`robots.txt` no es un control de acceso. Las rutas sensibles deben exigir autenticación; no basta con
no enlazarlas.
