# Solución: File Upload: Path Traversal

## Vulnerabilidad

Dos fallos en el mismo servicio de ficheros:

- La subida solo comprueba la cabecera `Content-Type` que envía el cliente (CWE-434), que se puede
  falsear.
- La descarga construye la ruta con `os.path.join("/app/uploads", <lo que sigue a /uploads/>)` sin
  normalizarla (CWE-22, path traversal): con `../` se sale del directorio de subidas y se lee cualquier
  fichero que el proceso pueda abrir.

La flag está en `/root/flag.txt`.

## Herramientas

`curl` (con `--path-as-is`) o Burp Suite.

## Pasos

1. Sube cualquier imagen para ver dónde queda: la página la enlaza como `/uploads/<nombre>`.
2. Intenta salir del directorio. Navegadores y `curl` eliminan los `../` antes de enviar la petición,
   así que hay que pedir que no lo hagan:

   ```bash
   curl --path-as-is http://<IP>/uploads/../../../root/flag.txt
   ```

   La respuesta es el contenido del fichero, con la flag.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

Normalizar la ruta y comprobar que sigue dentro del directorio permitido (`os.path.realpath` y comparar
el prefijo), guardar las subidas con un nombre generado por el servidor y validar el contenido real del
fichero, no la cabecera del cliente.
