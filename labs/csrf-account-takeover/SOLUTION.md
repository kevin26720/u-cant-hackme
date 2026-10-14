# Solución: CSRF - Cambio de estado sin token

## Objetivo
Obtener la flag almacenada en `/flag.txt` explotando una vulnerabilidad CSRF en el endpoint `/change-email`.

## Análisis de la aplicación
1. Accede a la aplicación web (normalmente en `http://<IP>`). La aplicación te redirige a `/account`, donde se muestra un panel de cuenta del usuario "victima" con su email actual (`victima@example.com`).
2. Observa el formulario para cambiar el email. No contiene ningún campo oculto tipo token anti-CSRF, solo el campo `email`.
3. Inspecciona las cabeceras de las peticiones (p. ej., con las herramientas de desarrollador del navegador). Verás que la cookie de sesión se envía automáticamente en cada petición al mismo origen, pero no hay verificación del origen de la petición.

## Vulnerabilidad
El endpoint `/change-email` (métodos GET y POST) procesa el parámetro `email` y actualiza la sesión sin comprobar si la petición proviene de un formulario legítimo de la propia aplicación. Esto permite a un atacante forjar una petición desde otro sitio que, al ser enviada por la víctima autenticada, se ejecuta con su sesión.

## Explotación paso a paso
1. **Asegúrate de tener una sesión activa** visitando `http://<IP>/account`. La aplicación crea automáticamente una sesión de "victima" si no existe.
2. **Crea una página HTML maliciosa** (p. ej., `csrf.html`) que auto-envíe un formulario GET al endpoint vulnerable. Ejemplo:
