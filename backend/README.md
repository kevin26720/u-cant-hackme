# CTF Platform API (Go)

Migración del backend NestJS (`../backend`) a Go. Misma API HTTP (`/api/...`), mismos
namespaces socket.io (`/terminal`, `/prompt-chat`) y mismo esquema de base de datos.

- Router: chi · DB: pgx + sqlx · JWT: golang-jwt · Docker: SDK oficial · WebSockets: socket.io v4 para Go
- Swagger UI: `http://localhost:4000/api/docs` · JSON: `/api/docs-json`

## Ejecutar

```bash
go run ./cmd/server          # usa las mismas variables de entorno que el backend Nest
```

El esquema se aplica solo al arrancar (`internal/db/schema.sql`, idempotente, compatible con
las tablas que creaba TypeORM).

## Regenerar la documentación Swagger

Las rutas se documentan con anotaciones `swaggo` sobre cada handler. Tras cambiarlas:

```bash
go install github.com/swaggo/swag/cmd/swag@latest
swag init -g cmd/server/main.go -o docs --parseInternal --parseDependency
```

## Estructura

| Paquete | Contenido |
| --- | --- |
| `cmd/server` | arranque, rutas, CORS, jobs en segundo plano |
| `internal/auth` | registro/login (Logto), GitHub OAuth, JWT, guards |
| `internal/labs`, `scanner` | plantillas, cofres, ciclo de vida de instancias Docker |
| `internal/flags`, `ranking`, `bitacora`, `koth`, `community`, `events`, `news`, `payments` | módulos de negocio |
| `internal/admin`, `review`, `generator` | administración, revisión por RabbitMQ/DeepSeek, generación con IA |
| `internal/ws`, `promptinj` | terminal interactiva y Prompt Injection Arena (socket.io) |
| `internal/docker`, `vpn`, `logto`, `storage`, `llm` | clientes de infraestructura |

## Tests

```bash
go test ./... -p 1
```

Los tests de integración usan PostgreSQL (`TEST_DATABASE_URL`, por defecto
`postgres://ctf_user@localhost:55432/ctf_test`) y se omiten solos si no hay base de datos.
Cubren expiración de labs, cofres, flags, KotH, auth/roles, VPN (.ovpn), escáner, revisión (ZIP),
pagos, generador y arena de prompt injection. Hay además un test que verifica que las redes de
los labs (172.20.0.0/16) coincidan con lo que la VPN enruta.
