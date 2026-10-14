# Solución: Enumeración de endpoints

## Resumen
El reto consiste en descubrir rutas sensibles a través de filtraciones en `robots.txt`, comentarios HTML y `sitemap.xml`, encadenando pistas hasta llegar a un endpoint de depuración que expone la flag.

## Pasos

1. **Visitar la página principal**  
   Accede a `http://<IP>/`. Observa el código fuente (Ctrl+U).  
   En los comentarios HTML se lee:  
   `<!-- /dev/backup contiene copias de seguridad internas -->`  
   y al final:  
   `<!-- Enlace interno: /dev/backup -->`  
   Esto revela una ruta oculta.

2. **Consultar robots.txt**  
   Ve a `http://<IP>/robots.txt`.  
   El contenido muestra:  
