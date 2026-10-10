# Solución del autor — no subir este archivo

1. El evento 4624 remoto muestra la cuenta `FINANCE\\svc_backup` a las 02:13:41Z.
2. `cmd.exe` inicia `powershell.exe` según `process_tree.csv`.
3. El historial contiene una cadena Base64 asignada a `$indicator`.
4. Al decodificarla como UTF-8 se obtiene:

`CTF{powershell_history_never_lies}`

Comprobación:

```bash
python verify.py 'CTF{powershell_history_never_lies}'
```
