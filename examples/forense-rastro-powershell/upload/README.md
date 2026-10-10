# Rastro en PowerShell

## Escenario

El equipo de respuesta a incidentes aisló una estación Windows después de
detectar una autenticación fuera del horario habitual. Se conservaron tres
fuentes de evidencia textual. Debes reconstruir la secuencia y encontrar el
indicador que el atacante intentó ocultar.

## Objetivo

1. Identifica la cuenta y la hora de la autenticación sospechosa.
2. Localiza el proceso que inició PowerShell.
3. Revisa el historial y detecta el argumento codificado.
4. Decodifica el valor como Base64 usando UTF-8.
5. Envía el resultado con el formato `CTF{...}`.

## Archivos

- `evidence/security_events.csv`: eventos de inicio de sesión.
- `evidence/process_tree.csv`: relación padre-hijo de procesos.
- `evidence/powershell_history.txt`: comandos recuperados.
- `SHA256SUMS`: integridad de las evidencias.

No se necesita Docker, una máquina virtual ni acceso a Internet. El reto puede
resolverse con herramientas estándar de línea de comandos.
