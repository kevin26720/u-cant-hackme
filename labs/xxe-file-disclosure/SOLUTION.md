# Solución: XXE: lectura de archivos

## Descripción

La aplicación expone un servicio web en el puerto 80 con una interfaz ficticia de importación de datos (NovaFactura S.L.). El endpoint `POST /import` procesa el cuerpo de la petición como un documento XML.

El parser está configurado de forma insegura:

