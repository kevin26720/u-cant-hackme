# Solución: Deserialización Insegura (node-serialize / CVE-2017-5941)

## Vulnerabilidad

Deserialización de datos no confiables (CWE-502, CVE-2017-5941). El servicio **PerfilManager** guarda y
restaura perfiles con la librería `node-serialize`. Al deserializar, esa librería reconstruye las
funciones de un objeto serializado evaluándolas con `eval()`. Si una de esas funciones está escrita como
una función que se invoca a sí misma (IIFE, termina en `()`), se ejecuta sola durante la
deserialización: ejecución remota de código en el servidor.

## Herramientas

`curl` (o Burp Suite) y la propia página.

## Pasos

1. **Reconocimiento.** Abre la aplicación (`http://<IP>/`). Hay dos operaciones:
   - `POST /save` serializa un objeto `{name, email}` y te devuelve la cadena serializada.
   - `POST /restore` recibe esa cadena en el campo `profile` y la deserializa.

   Haz primero una operación legítima para ver el formato: guarda un perfil y restáuralo.
2. **Observa el formato.** En la cadena que devuelve `/save`, las funciones aparecen precedidas por un
   marcador especial de `node-serialize`. Ese marcador es la vía: una propiedad cuyo valor sea una
   función marcada así se evalúa al restaurar (la pista 3 del reto indica la forma exacta del marcador y
   de la IIFE).
3. **Construye el perfil malicioso.** Prepara una cadena serializada en la que una propiedad sea una
   función autoinvocada que, al evaluarse, ejecute una orden del sistema para leer `/flag.txt` (en Node,
   a través del módulo `child_process`). Envíala a `/restore` en el campo `profile`:

   ```bash
   curl -X POST http://<IP>/restore -H 'Content-Type: application/json' -d @perfil.json
   ```

   donde `perfil.json` contiene `{"profile": "<cadena serializada con la función>"}`.
4. La respuesta incluye el resultado de la orden, es decir, el contenido de `/flag.txt` con la flag.

## La flag

Cambia en cada instancia: tiene la forma `CTF{..._<16 caracteres hexadecimales>}`.

## Cómo se corrige

No deserializar datos controlados por el usuario con librerías que evalúan código. Usar un formato de
datos puro (`JSON.parse`, que no ejecuta nada) y validar el esquema del objeto recibido.
