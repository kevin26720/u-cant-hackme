# 🧪 Documentación de Tests — CTF Platform Frontend

> Suite completa de pruebas TDD y de seguridad para el frontend Next.js 14.

---

## Índice

1. [Stack de Testing](#1-stack-de-testing)
2. [Estructura de Archivos](#2-estructura-de-archivos)
3. [Cómo ejecutar los tests](#3-cómo-ejecutar-los-tests)
4. [Tests TDD — Resumen por módulo](#4-tests-tdd--resumen-por-módulo)
5. [Tests de Seguridad — Resumen por categoría](#5-tests-de-seguridad--resumen-por-categoría)
6. [Vulnerabilidad corregida — Open Redirect](#6-vulnerabilidad-corregida--open-redirect)
7. [Cobertura esperada](#7-cobertura-esperada)
8. [Diagramas de flujo de pruebas](#8-diagramas-de-flujo-de-pruebas)

---

## 1. Stack de Testing

| Herramienta | Versión | Rol |
|---|---|---|
| **Jest** | 29.7 | Test runner + assertions |
| **@testing-library/react** | 15.x | Render de componentes React |
| **@testing-library/user-event** | 14.x | Simulación de interacciones reales |
| **@testing-library/jest-dom** | 6.x | Matchers DOM extendidos |
| **jest-environment-jsdom** | 29.7 | Entorno DOM simulado |
| **next/jest** (SWC) | 14.x | Transform TypeScript sin ts-jest |

---

## 2. Estructura de Archivos

```
frontend/
├── jest.config.ts           ← Configuración Jest con next/jest (SWC)
├── jest.setup.ts            ← @testing-library/jest-dom + silenciar warnings
└── __tests__/
    ├── lib/
    │   ├── utils.test.ts           ← TDD: cn(), formatTimeRemaining(), sanitizeRedirect()
    │   ├── api.test.ts             ← TDD: cliente HTTP (ApiError, todos los endpoints)
    │   └── auth.test.ts            ← TDD: Zustand store (setAuth, clearAuth, loadUser)
    ├── middleware.test.ts          ← TDD: rutas públicas vs protegidas
    ├── components/
    │   ├── login-page.test.tsx     ← TDD: formulario de login (render, submit, errores)
    │   └── register-page.test.tsx  ← TDD: formulario de registro (validación, errores)
    └── security/
        ├── xss.security.test.ts              ← SEG: XSS prevention
        ├── open-redirect.security.test.ts    ← SEG: Open Redirect prevention
        ├── auth-tokens.security.test.ts      ← SEG: JWT/cookie security
        └── input-validation.security.test.ts ← SEG: inyecciones de entrada
```

---

## 3. Cómo ejecutar los tests

```bash
# Instalar dependencias (solo la primera vez)
cd frontend
npm install

# Ejecutar todos los tests
npm test

# Modo observador (re-ejecuta al guardar)
npm run test:watch

# Solo tests de seguridad
npm run test:security

# Con informe de cobertura
npm run test:coverage
```

---

## 4. Tests TDD — Resumen por módulo

### 4.1 `lib/utils.ts` — `__tests__/lib/utils.test.ts`

**Función `cn()` (className merger)**

| Test | Descripción | Tipo |
|---|---|---|
| Merge de clases | `cn('foo', 'bar')` → `'foo bar'` | Unitario |
| Conflicto Tailwind | `cn('p-4', 'p-8')` → `'p-8'` (última gana) | Unitario |
| Valores falsy ignorados | `false`, `null`, `undefined` no aparecen | Unitario |
| Sintaxis objeto | `{ 'text-red': true, 'text-blue': false }` | Unitario |
| Sin argumentos | Retorna `''` | Unitario |

**Función `formatTimeRemaining()`**

| Test | Descripción |
|---|---|
| Formato con zero-padding | `'03:25:10'` |
| Fecha pasada | Retorna `'00:00:00'` |
| Tiempo actual | Retorna `'00:00:00'` |
| Un dígito padded | `'01:01:01'` |
| Exactamente 1 hora | `'01:00:00'` |

**Función `sanitizeRedirect()` (nueva)**

| Test | Descripción | Resultado esperado |
|---|---|---|
| `/labs` | Ruta relativa válida | `/labs` ✅ |
| `https://evil.com` | URL externa | `/labs` 🛡️ |
| `//evil.com` | Protocolo relativo | `/labs` 🛡️ |
| `javascript:alert(1)` | Protocolo JS | `/labs` 🛡️ |
| `data:text/html,...` | Data URI | `/labs` 🛡️ |
| `null` / `undefined` | Valores vacíos | `/labs` 🛡️ |

---

### 4.2 `lib/api.ts` — `__tests__/lib/api.test.ts`

| Suite | Tests |
|---|---|
| `ApiError` | Hereda de Error, guarda status y message |
| `api.auth.login()` | POST correcto, retorna token, lanza 401, incluye Bearer header |
| `api.auth.register()` | POST correcto, lanza 409 en duplicado |
| `api.auth.me()` | GET con auth header, lanza 401 en inválido |
| `api.flags.submit()` | POST con flag+templateId, 400 en incorrecta, 400 en duplicada |
| `api.labs.start()` | POST con templateId, 400 si ya tiene lab |
| `api.labs.stop()` | POST a `/labs/stop/:id` |
| `api.ranking.get()` | GET con limit default (50) y custom |
| Fallback de error | Mensaje genérico cuando body no es JSON |

```mermaid
graph LR
    TEST["Test"] -->|mock fetch| APICLIENT["api client"]
    APICLIENT -->|fetch call| MOCK["Mock Response"]
    MOCK -->|ok=true| SUCCESS["✅ Returns data"]
    MOCK -->|ok=false| ERROR["❌ Throws ApiError"]
```

---

### 4.3 `lib/auth.ts` — `__tests__/lib/auth.test.ts`

| Suite | Tests |
|---|---|
| Estado inicial | `user=null`, `token=null` sin cookie; lee cookie existente |
| `setAuth()` | Guarda user/token, escribe cookie `sameSite: lax`, `expires: 1` |
| `clearAuth()` | Limpia state, llama `Cookies.remove('token')` |
| `loadUser()` | Llama `/auth/me` con token, limpia state en error 401 |

---

### 4.4 `middleware.ts` — `__tests__/middleware.test.ts`

| Suite | Tests |
|---|---|
| Rutas públicas | `/`, `/login`, `/register`, `/ranking` → no redirige |
| Rutas protegidas sin token | `/labs`, `/admin`, etc. → 307 a `/login` |
| Param `redirect` | URL incluye `?redirect=<pathname>` codificado |
| Rutas protegidas con token | No redirige |

---

### 4.5 Componentes — Login y Register

**Login (`__tests__/components/login-page.test.tsx`)**

| Suite | Tests |
|---|---|
| Rendering | Email input, password input, botón submit, link a /register |
| Submit exitoso | Llama `api.auth.login`, llama `setAuth`, toast success, redirige |
| Redirect param | Redirige a `/profile` si `?redirect=/profile` |
| Submit fallido | Toast error con mensaje ApiError, mensaje genérico, no redirige |
| Loading state | Botón deshabilitado, texto "AUTHENTICATING..." |

**Register (`__tests__/components/register-page.test.tsx`)**

| Suite | Tests |
|---|---|
| Rendering | Email, password, confirm-password, botón, link a /login |
| Submit exitoso | Llama `api.auth.register`, toast success, redirige a /login |
| Mismatch contraseñas | Toast error, no llama API |
| Errores API | Mensaje 409 conflict, mensaje genérico |

---

## 5. Tests de Seguridad — Resumen por categoría

### 5.1 XSS — `__tests__/security/xss.security.test.ts`

```mermaid
graph TD
    ATK["🏴‍☠️ Atacante"]
    ATK -->|"<script>alert(1)</script> en respuesta API"| API["API Response"]
    ATK -->|"javascript: en URL"| URL["URL Parameter"]
    ATK -->|"<img onerror=...> en flag"| INPUT["User Input"]

    API -->|"returned as raw string"| SAFE1["✅ Texto escapado por React"]
    URL -->|"sanitizeRedirect()"| SAFE2["✅ Bloqueado → /labs"]
    INPUT -->|"React textContent"| SAFE3["✅ No ejecutado en DOM"]
```

| Test | Payload | Resultado esperado |
|---|---|---|
| API response con `<script>` | `<script>alert("xss")</script>` | Retornado como texto, no ejecutado |
| API error con `<img onerror>` | `<img src=x onerror=alert(1)>` | Mensaje de error como string |
| React renderiza como texto | `<script>alert(1)</script>` | Visible como texto, no como `<script>` |
| `javascript:` en redirect | `javascript:alert(document.cookie)` | Sanitizado a `/labs` |
| `data:` URI en redirect | `data:text/html,<script>` | Sanitizado a `/labs` |
| Token en DOM | `<script>window.__token=...</script>` | Escapado como texto |

---

### 5.2 Open Redirect — `__tests__/security/open-redirect.security.test.ts`

**Contexto de la vulnerabilidad:**

```mermaid
sequenceDiagram
    actor Attacker
    actor Victim
    participant CTF as CTF Platform
    participant Evil as evil.com

    Note over Attacker,Evil: SIN protección (VULNERABLE)
    Attacker->>Victim: Envía link: /login?redirect=https://evil.com
    Victim->>CTF: Login exitoso
    CTF->>Victim: router.push("https://evil.com") ⚠️
    Victim->>Evil: Redirigido ← robo de sesión

    Note over Attacker,CTF: CON protección (SEGURO)
    Victim->>CTF: Login con ?redirect=https://evil.com
    CTF->>CTF: sanitizeRedirect("https://evil.com") = "/labs"
    CTF->>Victim: router.push("/labs") ✅
```

| Payload | Resultado |
|---|---|
| `/labs` | ✅ `/labs` |
| `https://evil.com` | 🛡️ `/labs` |
| `//evil.com` | 🛡️ `/labs` |
| `\\evil.com` | 🛡️ `/labs` |
| `javascript:alert(1)` | 🛡️ `/labs` |
| `JAVASCRIPT:alert(1)` | 🛡️ `/labs` |
| `  javascript:alert(1)` | 🛡️ `/labs` (con espacios) |
| `data:text/html,<h1>XSS</h1>` | 🛡️ `/labs` |
| `vbscript:msgbox(1)` | 🛡️ `/labs` |

---

### 5.3 Auth Tokens — `__tests__/security/auth-tokens.security.test.ts`

```mermaid
graph TD
    subgraph SECURE["✅ Almacenamiento seguro"]
        COOKIE["Cookie\n(js-cookie)\nsameSite: lax\nexpires: 1 día"]
    end
    subgraph INSECURE["❌ NO usar — bloqueado en tests"]
        LS["localStorage"]
        SS["sessionStorage"]
        URL["URL param ?token=..."]
    end

    TOKEN["JWT Token"] --> COOKIE
    TOKEN -.->|"Tests verifican que NO se usa"| LS
    TOKEN -.->|"Tests verifican que NO se usa"| SS
    TOKEN -.->|"Tests verifican que NO se usa"| URL
```

| Test | Descripción |
|---|---|
| Token en cookie | `Cookies.set('token', ...)` es llamado |
| NO en localStorage | `localStorage.getItem('token')` es `null` |
| NO en sessionStorage | `sessionStorage.getItem('token')` es `null` |
| `sameSite: 'lax'` | Protección CSRF básica |
| `expires: 1` | Sesión de 1 día, no indefinida |
| Logout limpia cookie | `Cookies.remove('token')` llamado en clearAuth |
| Token inválido → limpieza | loadUser borra cookie en error 401 |
| Token NO en URL | fetch URL no contiene `?token=` |

---

### 5.4 Input Validation — `__tests__/security/input-validation.security.test.ts`

| Categoría | Payload probado | Comportamiento |
|---|---|---|
| **Flag** | SQL: `' OR 1=1; DROP TABLE flags;--` | 400 del servidor, cliente no crashea |
| **Flag** | XSS: `<script>alert(1)</script>` | 400 del servidor, cliente no crashea |
| **Flag** | Unicode: `🚀💣🔑 ñéü` | 400 del servidor, cliente no crashea |
| **Flag** | 10.000 caracteres | 400 del servidor, cliente no crashea |
| **Email** | SQL: `admin'--` | 400 del servidor |
| **Email** | XSS: `<script>@test.com` | 400 del servidor |
| **Password** | Null-byte: `pass\x00word` | 400 del servidor |
| **Prototype** | `__proto__[admin]` | 401, `{}['admin']` sigue siendo `undefined` |
| **CRLF** | `user@test.com\r\nX-Injected: header` | 401 del servidor |
| **JSON** | Caracteres especiales en flag | Correctamente JSON.stringify'd |
| **Content-Type** | Todas las peticiones POST | Siempre `application/json` |

---

## 6. Vulnerabilidad corregida — Open Redirect

### Descripción

**CWE-601: URL Redirection to Untrusted Site ('Open Redirect')**

### Código vulnerable (antes)

```tsx
// src/app/(auth)/login/page.tsx — ANTES (VULNERABLE)
const redirect = searchParams.get('redirect') || '/labs';
// ...
router.push(redirect);  // ⚠️ Puede ser https://evil.com
```

### Código corregido (ahora)

```tsx
// src/app/(auth)/login/page.tsx — AHORA (SEGURO)
import { sanitizeRedirect } from '@/lib/utils';

const redirect = sanitizeRedirect(searchParams.get('redirect'));
// ...
router.push(redirect);  // ✅ Siempre ruta relativa
```

### Función sanitizeRedirect

```ts
// src/lib/utils.ts
export function sanitizeRedirect(url: string | null | undefined): string {
  const DEFAULT = '/labs';
  if (!url) return DEFAULT;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/')) return DEFAULT;   // Bloquea URLs absolutas
  if (trimmed.startsWith('//')) return DEFAULT;   // Bloquea //evil.com
  const lower = trimmed.toLowerCase();
  if (lower.includes('javascript:') ||            // Bloquea javascript:
      lower.includes('data:') ||                  // Bloquea data:
      lower.includes('vbscript:')) return DEFAULT; // Bloquea vbscript:
  return trimmed;
}
```

### Escenario de ataque bloqueado

```
GET /login?redirect=https://phishing.com/steal-creds HTTP/1.1

Resultado SIN fix: router.push("https://phishing.com/steal-creds") ❌
Resultado CON fix: router.push("/labs")                            ✅
```

---

## 7. Cobertura real (última ejecución)

> `npm run test:coverage` — 10 suites · **151 tests · 151 PASSED ✅**

```
File                           | % Stmts | % Branch | % Funcs | % Lines | Notas
-------------------------------|---------|----------|---------|---------|------------------------
middleware.ts                  |   100   |   100    |   100   |   100   | ✅ Cobertura total
app/(auth)/login/page.tsx      |   100   |   100    |   100   |   100   | ✅ Cobertura total
app/(auth)/register/page.tsx   |   100   |   100    |   100   |   100   | ✅ Cobertura total
lib/auth.ts                    |   100   |   100    |   100   |   100   | ✅ Cobertura total
lib/api.ts                     |    50   |    50    |    38   |    50   | ⚠️ Rutas de lab/admin pendientes
lib/utils.ts                   |    90   |    70    |   100   |    96   | ⚠️ Una rama edge-case (L36)
```

> Las páginas admin, dashboard y componentes UI no tienen tests de componente aún — el foco
> fue la capa de lógica (`lib/`) y los flujos de autenticación más críticos.

---

## 8. Diagramas de flujo de pruebas

### Ciclo TDD aplicado

```mermaid
graph LR
    R["🔴 RED\nEscribir test\nque FALLA"]
    G["🟢 GREEN\nEscribir código\nmínimo para pasar"]
    B["🔵 REFACTOR\nMejorar código\nsin romper tests"]

    R --> G --> B --> R

    R -.->|"Ejemplo: sanitizeRedirect\npara Open Redirect"| G
```

### Pirámide de tests

```
         ┌──────────────────────────────┐
         │    🔐 Security Tests (44)    │  ← XSS, Redirect, Auth, Input
         │  xss · open-redirect ·       │
         │  auth-tokens · input-valid   │
         ├──────────────────────────────┤
         │   🧩 Component Tests (52)    │  ← Integración UI + lógica
         │   LoginPage · RegisterPage   │
         ├──────────────────────────────┤
         │      🔧 Unit Tests (55)      │  ← Más rápidos, mayor cantidad
         │  utils · api · auth ·        │
         │  middleware                  │
         └──────────────────────────────┘
                  Total: 151 tests ✅
```

### Mocking strategy

```mermaid
graph TB
    subgraph UNIT["Tests Unitarios"]
        FETCH["global.fetch\n(mock)"]
        COOKIE["js-cookie\n(mock)"]
        API["lib/api\n(mock)"]
        ROUTER["next/navigation\n(mock)"]
    end

    subgraph SUT["Sistema bajo prueba"]
        UTILS["lib/utils.ts"]
        APICLIENT["lib/api.ts"]
        AUTH["lib/auth.ts"]
        MW["middleware.ts"]
        LOGIN["LoginPage"]
    end

    FETCH --> APICLIENT
    COOKIE --> APICLIENT
    COOKIE --> AUTH
    API --> AUTH
    API --> LOGIN
    ROUTER --> LOGIN
```
