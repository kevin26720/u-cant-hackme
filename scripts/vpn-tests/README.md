# Pruebas del módulo VPN

Aquí va solo el código. Cada corrida escribe sus salidas en `resultados/`, que git ignora; los informes y resultados se guardan con la documentación del módulo.
Las pruebas de este módulo forman parte de la US-31 (tarea 2: reconexión; tarea 3: carga; el resto son pruebas adicionales del mismo cierre).

## Cómo ejecutarlas

Con la plataforma y el clúster locales levantados, desde Git Bash en la raíz del repositorio:

```bash
scripts/vpn-tests/run-tests.sh seguridad     # o unitarias, integracion, conexion, disponibilidad, carga, todas
```

- **Solo en un entorno sin usuarios:** varias detienen, matan o congelan nodos y HAProxy.
- `disable-stops-lab`, `capture-lab`, `lab-access`, `multilab`, `admin-sessions`, `revoke-api` y `crl-renewal` piden `LAB_ADMIN_USER` y `LAB_ADMIN_PASS` (administrador local).
- `capture-lab` necesita un reto web que devuelva HTML (`TEMPLATE_ID`); con el reto por defecto falla su control L0.
- `internet` necesita que los contenedores resuelvan nombres y salgan a Internet.
- Una prueba sola: `bash scripts/vpn-tests/vpn-<nombre>-test.sh`.

## Unitarias (Go)

| Archivo en `backend/internal/` | Funciones `Test` | Cubre |
|---|---|---|
| `vpn/vpn_test.go` | 14 | Perfil `.ovpn`, certificados, ACL, tráfico, CRL |
| `vpn/revoke_handler_test.go` | 20 | Rutas con autenticación, emisión, revocación y corte de sesiones |
| `vpn/cert_renewal_test.go` | 4 | Certificados vencidos y emisión concurrente |
| `vpn/session_details_test.go` | 6 | Lectura de sesiones |
| `vpn/vpn_kill_test.go` | 1 | Validación del nombre del certificado |
| `admin/vpn_sessions_test.go` | 3 | Consulta de sesiones del administrador |

La interfaz tiene además `frontend/__tests__/components/vpn-modal.test.tsx` y `admin-vpn-sessions.test.tsx`.

## Contra el clúster real

Cada script es `vpn-<nombre>-test.sh`.

### Integración

| Nombre | Comprueba | Requisito |
|---|---|---|
| `isolation-revocation` | Aislamiento entre usuarios y revocación con OpenVPN real | RF-01, RF-04, RNF-08 |
| `revoke-api` | Revocación por la API | RF-04, RNF-05 |
| `disable-stops-lab` | Desactivar un usuario detiene sus laboratorios | RF-04, RF-05 |
| `lab-access` | Acceso a un laboratorio real, también tras reconectar | RF-06, RNF-03 |
| `multilab` | Varios usuarios y laboratorios a la vez, sin fugas | RF-01, RNF-03 |
| `admin-sessions` | Consulta de sesiones por la API | RNF-10 |
| `session-visibility` | Retraso con que aparece una sesión en la lectura en vivo de los nodos | RNF-10 |
| `crl-renewal` | El backend renueva la CRL sin cortar sesiones ni admitir revocados (reinicia el backend) | RF-04, RNF-03 |

### Conexión y desconexión

| Nombre | Comprueba | Requisito |
|---|---|---|
| `reconnect` | Reconexión ante caída de nodo y corte de red | RNF-04 |
| `alt-remote` | Segunda entrada por el 443 | RNF-04, RNF-11 |
| `restrictive-network` | Cliente que solo puede salir por TCP 80 y 443 | RNF-11 |
| `persistence` | Dirección de túnel al reconectar | RNF-04 |
| `internet` | DNS y navegación con el túnel activo | RNF-13 |
| `splittunnel` | Solo la ruta de laboratorios va por el túnel | RNF-13 |

### Disponibilidad y fallos

| Nombre | Comprueba | Requisito |
|---|---|---|
| `availability` | Caída de HAProxy, de nodos y reinicio del clúster | RNF-03 |
| `components` | Caída del backend y protección de la PKI | RNF-03 |
| `fault-isolation` | Caída brusca y pérdida de red sin afectar a otros | RNF-03, RNF-04 |
| `haproxy-hang` | HAProxy colgado | RNF-03, RNF-04 |
| `iface-order` | Nodo reiniciado con redes de laboratorio | RNF-03 |

### Seguridad

| Nombre | Comprueba | Requisito |
|---|---|---|
| `security` | Cifrado, rechazo de credenciales, exposición y aislamiento de los nodos respecto a la plataforma | RF-02, RNF-01, RNF-02 |
| `secrets` | Secretos fuera del repositorio, imágenes y nodos | RNF-05 |
| `capture` | Sin texto en claro fuera del túnel | RNF-01 |
| `capture-lab` | Lo mismo usando un laboratorio real | RNF-01 |
| `node-pki` | La llave de la CA no está en los nodos | RNF-05 |

### Carga

| Nombre | Comprueba | Requisito |
|---|---|---|
| `load` | 10, 25 y 50 túneles | RNF-06 |
| `load-100` | 100 túneles sostenidos | RNF-06 |
| `load-fault` | Caída de un nodo con 100 túneles | RNF-03, RNF-06 |
| `lab-rtt` | Latencia al laboratorio con 100 túneles | RNF-06 |
| `origin-limit` | Límite de conexiones por origen | RNF-06 |

`medir-retraso-sesiones.py` mide el retraso de la consulta de sesiones (RNF-10).

## Fuera de estas pruebas

Verificación manual (RF-03 en los tres sistemas operativos, RF-07 con usuarios), despliegue y documentos (RNF-07, RNF-09, RNF-12). RNF-11 no se ha probado desde una red restrictiva real.
