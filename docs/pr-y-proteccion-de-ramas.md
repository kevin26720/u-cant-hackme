# PR a master y protección de ramas

Textos para copiar en GitHub. Contexto: `docs/plan-despliegue.md`.

## 1. Texto del PR

**Base:** `master` ← **Compare:** `hardening/vpn-openvpn-haproxy` (83 commits, 1266 archivos al 13/12/2026).

**Título:**

```
Hardening de plataforma y VPN, frontend nuevo y pipeline master/produccion
```

**Descripción:**

```markdown
## Qué incluye

- **Hardening de plataforma:** auth, cabeceras, límites de recursos y despliegue (`docs/hardening-despliegue.md`).
- **Módulo VPN (OpenVPN + HAProxy):** revocación efectiva, HAProxy dinámico y nodos endurecidos. Pruebas unitarias nuevas de revocación (`backend/internal/vpn`) y scripts de prueba en `scripts/vpn-tests/`.
- **Frontend** (rama `kreighner-last-front-v1.2`, fusionada sin conflictos): admin, tickets, comunidad, ranking, recompensas y lootboxes.
- **Pipeline de despliegue:** runner self-hosted, `deploy-server.sh` con comprobación de la regla de iptables contra los labs.
- **Esquema de ramas:** `master` integra y solo prueba; `produccion` es la única rama que se despliega (`docs/plan-despliegue.md`).

## Cambios de riesgo a revisar

- `.github/workflows/deploy.yml`: ya no despliega desde `hardening/vpn-openvpn-haproxy`; solo `produccion`. **No** hay trigger `pull_request` (repo público: un fork no debe ejecutar código en el runner).
- `scripts/deploy-server.sh`: nuevo chequeo `iptables -C`. Con el sudo actual de `ctf_server` avisa sin verificar (ver `docs/hardening-despliegue.md`, punto 2).
- Se retiran del repositorio `.admin_token.txt` y `frontend/.env.local`, y se añaden a `.gitignore`. El historial se reescribió para purgarlos.

## Cómo se probó

- Go (`scripts/infra-tests/go-test.sh`): todos los paquetes en verde, incluido `internal/vpn`.
- VPN en Docker local: integración 13/13, seguridad 43/43 (`Documentacion-VPN` no está en el repo; resumen en `scripts/vpn-tests/resultados/`).
- **No verificado antes del PR:** jest del frontend (sin red en la máquina local) y el despliegue en el servidor. Lo ejecutará el job `test` al hacer merge a `master`.

## Después del merge

1. Crear `produccion` desde `master` y proteger ambas ramas.
2. Primer deploy: PR de `master` a `produccion`.
```

## 2. Protección de ramas

GitHub → repo → Settings → Branches → Add branch ruleset (o classic branch protection rule). Una regla para `master` y otra para `produccion`:

| Ajuste | `master` | `produccion` |
|---|---|---|
| Require a pull request before merging | Sí | Sí |
| Required approvals | 1 (el compañero) | 1 |
| Dismiss stale approvals on new commits | Sí | Sí |
| Require status checks to pass | **No** (el workflow no corre en PR) | **No**, por la misma razón |
| Block force pushes | Sí | Sí |
| Restrict deletions | Sí | Sí |
| Do not allow bypassing | Sí, también administradores | Sí |
| Quién puede hacer push | Solo por PR | Solo por PR; opcionalmente solo Kevin |

Notas:

- Exigir "status checks" sin que corran en PR bloquearía todos los merges. Si se quieren checks obligatorios, `test` debe correr en un runner de GitHub y no en el del servidor.
- Con "Block force pushes" activo no se puede repetir una purga de historial sin desactivarlo antes.
- Si Kevin es el único administrador y no quiere depender del compañero, dejar las aprobaciones en 0.
- Crear `produccion` desde `master` ya con el merge hecho: `git branch produccion master` y `git push origin produccion`. Ese push dispara `ci-deploy` (test y deploy), así que hacerlo cuando se quiera el primer despliegue.
- Settings → Actions → General: mantener activo "Require approval for all external contributors".
