# Resultados crudos de las pruebas del módulo VPN

Salida cruda (texto) de cada script de `scripts/vpn-tests/`; es el destino por defecto de `OUT`. Solo están las ejecuciones válidas; las descartadas y sus motivos están en `Documentacion-VPN/06-Pruebas/datos-crudos/`. Informe consolidado: `Documentacion-VPN/06-Pruebas/INFORME-CONSOLIDADO-PRUEBAS-VPN.md`. Se revisó que no contienen claves, tokens ni contraseñas.

| Script | Salida |
|---|---|
| `vpn-reconnect-test.sh` | `salida-cruda-reconexion.txt` |
| `vpn-load-test.sh` | `salida-cruda-carga.txt` |
| `vpn-load-100-test.sh` | `salida-cruda-carga-100.txt` |
| `vpn-isolation-revocation-test.sh` | `salida-cruda-integracion-aislamiento.txt` (+ `-mutacion`, `-mutacion-t4`) |
| `vpn-security-test.sh` | `salida-cruda-seguridad-tunel.txt` |
| `vpn-availability-test.sh` | `salida-cruda-disponibilidad-ronda1-1rep.txt`, `-ronda3-c1b-sin-medir.txt`, `-ronda4-c2-backoff.txt`, `-mitigacion-connect-retry.txt` |
