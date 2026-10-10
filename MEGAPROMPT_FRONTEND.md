# MEGAPROMPT — Frontend "CiberSistema / U CAN'T HACK ME"
### Para pegar en Lovable, v0 (o Bolt/Cursor). Versión 1.0 — basada en el código real del proyecto.

> **Cómo usar este documento**
> - **Lovable:** pegá las secciones 0 a 12 completas en el primer mensaje. Después iterá pantalla por pantalla usando la sección 13 ("Prompts incrementales").
> - **v0:** v0 rinde mejor por pantalla. Pegá SIEMPRE las secciones 0, 2, 3, 4 (contexto + design system) y encima **una sola** subsección de la 6 (la pantalla que querés generar). Ver sección 14.
> - Todo lo que dice `EXACTO` no se negocia: son valores tomados del producto real.

---

## 0. TL;DR / Brief de una línea

Construí **CiberSistema**, una plataforma web de entrenamiento en ciberseguridad ofensiva (estilo HackTheBox / TryHackMe) cuyo corazón NO es una lista de retos sino un **mapa de habilidades tipo árbol de talentos de videojuego** (referencia: *Star Wars Jedi: Fallen Order*): una constelación de 45 nodos que salen de un tronco común y se abren en 3 ramas de colores (forense, web, cripto), navegable con pan/zoom, donde cada nodo es un reto CTF que se desbloquea al completar sus prerrequisitos.

Estética: **consola de operaciones militar / terminal hacker**. Fondo azul-negro casi puro, un acento verde ácido, tipografía monoespaciada, texto en minúsculas, efectos de máquina de escribir, cursores parpadeantes, scanlines sutiles. Cero degradados decorativos, cero glassmorphism, cero neón por todos lados: el glow está **reservado** para estados activos.

---

## 1. Stack técnico obligatorio

```
Next.js 15 (App Router, carpeta src/, output standalone)
React 19 + TypeScript 5 (strict)
Tailwind CSS 3.4 + tailwindcss-animate  (darkMode: 'class', SIEMPRE dark)
framer-motion 12          → animaciones de landing y transiciones de página
lucide-react              → íconos de UI (línea, strokeWidth 1.75–2.2)
react-zoom-pan-pinch 4    → pan/zoom del mapa de habilidades (NO usar react-flow para el mapa)
zustand 4                 → estado global de auth (store useAuth)
js-cookie                 → token JWT en cookie 'token'
sonner                    → toasts (theme dark, position bottom-right)
@radix-ui/react-{dialog,dropdown-menu,label,select,separator,slot,tabs}
class-variance-authority + clsx + tailwind-merge  → helper cn()
@xterm/xterm + @xterm/addon-fit  → terminal embebida (pantalla de laboratorio)
socket.io-client          → logs en vivo del contenedor
```

Reglas de estructura:
- Alias de import `@/*` → `src/*`.
- Un componente = un archivo. Nada de archivos de 800 líneas salvo el mapa.
- Todo componente con hooks o eventos lleva `'use client'`.
- Comentarios en el código: en español, explicando **por qué**, no **qué**.
- Textos de UI en **español neutro**, en **minúsculas** dentro de la app (el landing sí usa capitalización normal).

---

## 2. Sistema de diseño — TOKENS EXACTOS

Hay **dos paletas** que conviven. No las mezcles.

### 2.1 Paleta A — "HTB dark" (landing pública + formularios de auth)

```css
:root {
  --background: #0D1117;   --foreground: #FFFFFF;
  --card: #141A21;         --card-foreground: #FFFFFF;
  --popover: #141A21;      --popover-foreground: #FFFFFF;
  --primary: #9FEF00;      --primary-foreground: #0D1117;   /* verde lima HTB */
  --secondary: #1C2128;    --secondary-foreground: #FFFFFF;
  --muted: #1C2128;        --muted-foreground: #8B949E;
  --accent: #9FEF00;       --accent-foreground: #0D1117;
  --destructive: #F85149;  --destructive-foreground: #FFFFFF;
  --warning: #E3B341;      --warning-foreground: #0D1117;
  --success: #9FEF00;
  --border: #1F2937;       --input: #0D1117;   --ring: #9FEF00;
  --radius: 0.75rem;
}
```
- `body` lleva además un halo sutil: `background-image: radial-gradient(circle at 50% 0%, rgba(159,239,0,0.05), transparent 50%)`.
- Scrollbar custom: 6px, track `#0D1117`, thumb `#30363D`, hover `#484F58`.
- `*:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }`

### 2.2 Paleta A' — "auth-panel-light" (SOLO el panel del formulario de login/registro)

Una clase `.auth-panel-light` **sobrescribe los mismos tokens** para que el markup del formulario no cambie nada y se vuelva claro:

```css
.auth-panel-light {
  --background:#FFFFFF; --foreground:#0D1117;
  --card:#F6F8FA;       --card-foreground:#0D1117;
  --popover:#FFFFFF;    --popover-foreground:#0D1117;
  --secondary:#F3F4F6;  --secondary-foreground:#0D1117;
  --muted:#F3F4F6;      --muted-foreground:#6B7280;
  --border:#E5E7EB;     --input:#FFFFFF;
  font-family: var(--font-jetbrains-mono), monospace; /* look "hacker mono" en el form */
}
```

### 2.3 Paleta B — "skill tree" (toda la app logueada: /mapa, ranking, eventos, admin)

```css
:root {
  --st-bg-base:      #0B1220;   /* fondo del canvas y de los inputs */
  --st-bg-panel:     #101a2e;   /* fondo de tarjetas/paneles */
  --st-border:       #1b2019;
  --st-accent:       #6dff3c;   /* verde ácido — acento único de la app */
  --st-accent-dim:   #2f6e1c;
  --st-accent-glow:  rgba(109,255,60,0.35);
  --st-text-primary: #e5e5e5;
  --st-text-secondary:#6b7280;
  --st-locked-fill:  #23272c;
  --st-locked-border:#3a3f45;
  --st-radius-card:  0.625rem;

  /* Un color neón por rama (categoría) */
  --forense-base: #22d3ee;  /* cian   — investigativo/clínico */
  --web-base:     #3b82f6;  /* azul eléctrico */
  --cripto-base:  #8b5cf6;  /* violeta */

  /* Eje de "temperatura" que cruza todas las ramas */
  --st-color-warning:  #f59e0b;  /* ámbar: "casi lo tenés" / progreso medio */
  --st-color-critical: #ef4444;  /* rojo: SOLO nodos finales/boss y bloqueos duros */
}
```
Espejo en JS (para SVG, que necesita hex real y no `var()`), archivo `src/lib/skill-tree-theme.ts`:
```ts
export const skillTreeTheme = {
  bgBase:'#0B1220', bgPanel:'#101a2e', border:'#1b2019',
  accent:'#6dff3c', accentDim:'#2f6e1c',
  textPrimary:'#e5e5e5', textSecondary:'#6b7280',
  locked:'#3a3f45', lockedDim:'#23272c', trunk:'#5a6472',
  warning:'#f59e0b', critical:'#ef4444',
} as const;
// helpers obligatorios:
withAlpha(hex, a)      // '#6dff3c' + .35 → 'rgba(109,255,60,0.35)'
dim(hex, factor)       // oscurece hacia negro (nodo "available": mismo tono, más apagado)
lockedTint(hex, .07)   // gris azulado #a8b0bd mezclado 7% con el color de rama
```

### 2.4 Reglas de color (críticas)

1. **Un solo acento** por superficie. En la app es `--st-accent`; el color de rama solo tiñe lo que pertenece a esa rama.
2. **Rojo = crítico de verdad.** Nunca para progreso, nunca para "difícil" genérico. Solo: nodos finales/boss alcanzables, error de bloqueo, usuario desactivado, notice de error.
3. **Ámbar = "casi"**. Nodo bloqueado a un solo prerrequisito, barra de progreso entre 60% y 89%, top-3 del ranking.
4. **Glow = estado activo**, jamás cromo decorativo. Las tarjetas (`GlowCard`) NO tienen glow pese al nombre: fondo plano + borde 1px.
5. Sin degradados decorativos. Los únicos degradados permitidos son máscaras de desvanecido (bordes de un ticker, máscara radial de la textura de puntos).
6. Sombras siempre neutras (negro), nunca coloreadas:
```css
--depth-1: 0 2px 8px  rgba(0,0,0,.25);
--depth-2: 0 4px 16px rgba(0,0,0,.35);
--depth-3: 0 8px 24px rgba(0,0,0,.45);
--depth-4: 0 16px 40px rgba(0,0,0,.55);
```

---

## 3. Tipografía

Cargar con `next/font/google` y exponer como variables CSS:

| Variable | Fuente | Uso |
|---|---|---|
| `--font-inter` | Inter | `font-sans` / `font-heading` — landing, párrafos, botones, labels |
| `--font-fira-code` | Fira Code | `font-code` / `font-mono` — snippets, comandos |
| `--font-jetbrains-mono` | JetBrains Mono 500 | `font-terminal` — **toda la app logueada** y el panel de auth |
| `--font-chakra-petch` | Chakra Petch 400/500/600/700 | HUD angular (títulos de mapa alternativos) |
| `--font-share-tech-mono` | Share Tech Mono | lecturas de terminal, contadores, tags |
| `--font-barlow-condensed` | Barlow Condensed | superficies HUD condensadas |
| `--font-doto` (axes `['ROND']`) | Doto | `.font-hud` — **solo** títulos grandes y contadores numéricos ≥16px |

Reglas:
- `.font-hud { font-family: var(--font-doto); font-variation-settings:'ROND' 100; }` — **nunca** en párrafos, nav, botones ni inputs.
- En la app logueada, todo el chrome usa `font-terminal`, `lowercase`, `tracking-wide` (0.15em–0.24em en títulos de sección).
- Jerarquía de tamaños en la app: títulos de sección `text-sm uppercase tracking-[0.2em]`; contenido `text-xs`; valores destacados `text-lg font-semibold`; micro-etiquetas `text-[10px] uppercase tracking-widest`.

Config de Tailwind (`extend.fontFamily`):
```ts
sans:    ['var(--font-inter)','system-ui','sans-serif'],
heading: ['var(--font-inter)','system-ui','sans-serif'],
display: ['var(--font-doto)','var(--font-inter)','sans-serif'],
code:    ['var(--font-fira-code)','monospace'],
mono:    ['var(--font-fira-code)','monospace'],
terminal:['var(--font-jetbrains-mono)','monospace'],
```

---

## 4. Sistema de movimiento

Tokens:
```css
--anim-instant: 80ms; --anim-fast: 140ms; --anim-mid: 260ms; --anim-slow: 440ms;
--anim-ease-tactical: cubic-bezier(0.22, 1, 0.36, 1);
```

Keyframes que hay que implementar **tal cual** (clases utilitarias en `globals.css`):

| Clase | Qué hace | Dónde |
|---|---|---|
| `.st-node-pulse` | glow del nodo late 10px↔18px, 2.2s ease-in-out infinito, color vía `--st-node-glow` inline | todo nodo desbloqueado |
| `.st-node-current-pulse` | scale 1↔1.05 + glow 16px↔20px, 2s | nodo "estás acá" (icono `start`) |
| `.st-node-unlock` | scale .75→1.18→1 + flare de glow, 560ms | al desbloquearse |
| `.st-edge-draw` | `stroke-dashoffset: var(--st-edge-length) → 0`, 620ms | la línea se "dibuja" hacia el hijo recién desbloqueado |
| `.st-branch-in` / `.st-branch-out` | fade + translateY ±8px, 260/180ms | cambio de rama/tab |
| `.st-led-pulse` | opacidad 1↔.55 + glow, 2.4s | LED "status: online" |
| `.st-dot-pulse` | opacidad 1↔.35, 1.8s | punto de color en tarjetas de categoría |
| `.st-progress-fill` | `width: 0 → var(--st-progress-target)`, 900ms, delay 150ms | barra de progreso al montar |
| `.st-arrow-nudge` | translateX 0↔-6px + opacidad, 1.4s | retícula "seleccioná un nodo" |
| `.st-marquee-scroll` | translateX -50%→0, 14s lineal, contenido duplicado para loop invisible | ticker de estadísticas |
| `.shake-err` | 320ms; **incluye `translate(-50%,-50%)` en cada keyframe** porque el nodo ya está centrado con transform | click en nodo bloqueado |
| `.term-cursor` | bloque 8px×1em, `cursor-blink 1s step-end infinite` | cursor de terminal |
| `.term-cursor-h` | 1em×4px, para texto en `writing-mode: vertical-rl` | lomo vertical del login |
| `.ui-fade-up` / `.js-reveal` | fade + translateY(14–26px), 560–720ms `cubic-bezier(.22,1,.36,1)` | landing al hacer scroll |

**Obligatorio:** un bloque `@media (prefers-reduced-motion: reduce)` que ponga `animation: none !important; transition: none !important;` en TODAS esas clases, y que fuerce `.js-reveal { opacity:1 !important; transform:none !important; }`.

Trampa conocida: la propiedad shorthand `animation` de una clase **reemplaza** a la de otra clase en el mismo elemento. Nunca apiles dos clases de animación en el mismo nodo; elegí una con un ternario.

---

## 5. Arquitectura de rutas

```
src/app/
  layout.tsx                 → <html lang="es" class="dark ...vars">, MotionProvider, <Toaster/>
  globals.css
  page.tsx                   → LANDING pública (ES/EN por ?lang=)
  (auth)/layout.tsx          → split-screen: panel de marca + panel claro del formulario
  (auth)/login/page.tsx
  (auth)/register/page.tsx
  mapa/page.tsx              → PANTALLA PRINCIPAL (SkillTreeScreen)
  mapa/loading.tsx           → <TerminalSplash/>
  (admin)/layout.tsx
  (admin)/users|templates|instances|audit/page.tsx   → tablas admin heredadas
```

`middleware.ts`:
```ts
const publicPaths = ['/login','/register','/mapa'];  // '/mapa' público mientras se desarrolla
// sin cookie 'token' → redirect a /login?redirect=<pathname>
export const config = {
  matcher: ['/((?!api|socket.io|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)'],
};
```

`next.config.mjs` — proxy al backend para que no haya CORS jamás:
```js
output: 'standalone',
async rewrites() {
  return {
    beforeFiles: [
      { source: '/socket.io',        destination: `${backendUrl}/socket.io/` },
      { source: '/socket.io/:path*', destination: `${backendUrl}/socket.io/:path*` },
    ],
    afterFiles: [ { source: '/api/:path*', destination: `${backendUrl}/api/:path*` } ],
    fallback: [],
  };
}
```

---

## 6. Especificación pantalla por pantalla

### 6.1 Landing pública `/`

Layout de una sola columna, `max-w-6xl mx-auto px-6`, paleta A, `font-sans`.

**Bilingüe sin librería de i18n:** un objeto `CONTENT: Record<'es'|'en', {...}>` y el idioma sale de `useSearchParams().get('lang')` (default `es`). Los links internos conservan el idioma: `withLang(path)` y `toSection('#about')`. Envolver todo en `<Suspense>` (obligatorio por `useSearchParams`).

Secciones, en orden:
1. **Nav sticky** (`h-16`, `border-b`, `bg-background/90 backdrop-blur-md`, `z-50`): a la izquierda un círculo lima de 28px con `<ShieldCheck/>` + "CiberSistema"; centro: Nosotros / Módulos / Plataforma; derecha: toggle pill `ES|EN` + botón pill lima "Entrar". En mobile: hamburguesa `<Menu/>`/`<X/>` con `aria-expanded`/`aria-controls`, panel desplegable.
2. **Hero** `min-h-[85vh]`, `flex flex-col justify-center`. H1 `text-4xl md:text-6xl font-semibold leading-[1.05]` en dos líneas, la segunda en `text-primary`. Bajada `text-base md:text-lg text-muted-foreground max-w-lg`. Dos CTAs pill: "Crear cuenta" (lima, con `<ArrowRight/>`) y "Conocer más" (borde). A la derecha, oculto bajo `lg`, un **globo terráqueo de puntos animado en canvas** (`GlobeCanvas`, `opacity-60`, `pointer-events-none`). Entrada con framer-motion: `initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{duration:.4}}`.
3. **"Qué incluye"** — grid de 3 tarjetas `rounded-2xl border border-border bg-card p-6`, cada una con un ícono en círculo `bg-secondary text-primary` de 40px. Contenido EXACTO:
   - *Aislamiento total* — "Cada usuario o equipo trabaja en su propia red Docker dedicada."
   - *Terminal Kali* — "Máquina atacante en el navegador con Nmap, Python y Netcat preinstalados."
   - *Acceso híbrido* — "Conéctate por puertos públicos o descarga tu perfil OVPN para usar tus herramientas locales."

   Aparecen con `whileInView`, `viewport={{once:true, margin:'-50px'}}`, delay `i*0.08`.
4. **Sobre la plataforma** — una tarjeta grande con eyebrow lima + H2.
5. **Misión / Visión** — 2 tarjetas `min-h-[220px]`, label arriba y texto abajo (`justify-between`).
6. **Widget de noticias cyber** (`CyberNewsWidget`) — consume `GET /api/news?limit=20` (fuentes NVD/CISA), muestra título, resumen, severidad y fecha; degrada a un estado vacío silencioso si falla.
7. **CTA final** — tarjeta centrada `p-12 md:p-16` con dos botones.
8. **Ticker inferior** — franja `bg-card border-t`, marquesina infinita con framer-motion `animate={{x:[0,-2000]}} transition={{ease:'linear',duration:30,repeat:Infinity}}`, con máscaras de degradado de 24 en ambos extremos (`from-card to-transparent`). Frases: "Sistema activo", "Monitoreo de red", "Enlace cifrado", "Sandbox listo", "Retos nuevos cada semana".

### 6.2 Auth `/login` y `/register` — split screen

`lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`, `font-terminal`.

**Panel izquierdo (marca), oculto bajo `lg`,** fondo `#0B1220`:
- Animación de **pantera en partículas** (`PantherDisintegrate`, canvas): la silueta de un PNG transparente se desintegra en partículas verde fósforo `#2ECC71` y se vuelve a rearmar en loop. Detrás de un feature flag local `FEATURE_FLAGS.newPantherAnimation`; en `false` cae a `PantherMatrix` (silueta en matriz de puntos con dígitos binarios). **No borres la implementación vieja: queda como rollback.**
- Isotipo 28px arriba a la izquierda (`opacity-80`).
- **Lomo vertical** con el lema `U CAN'T HACK ME`: `[writing-mode:vertical-rl] rotate-180`, `text-[min(5.5vh,3.75rem)] font-bold uppercase tracking-[0.15em] text-white/90`. Contenedor anclado con `top-14 bottom-32` (no con altura fija) y `overflow-hidden`, para que nunca se solape con la consola de abajo. Usa `HackerText`: cada tanto "descifra" el texto (scramble → resolve).
- **TerminalTicker** abajo a la izquierda (`w-96 text-xs text-slate-300`): líneas falsas de log que se escriben solas.
- **CornerParticles** en la esquina inferior derecha (donde va a morir el chorro de partículas).

**Panel derecho (formulario)** con clase `auth-panel-light`, centrado, `max-w-[400px]`:
- Logo + wordmark "U CAN'T HACK ME" arriba, linkeado a `/`.
- H1 con efecto **typewriter** (`useTypewriter('Iniciar sesión', 35)`) + `.term-cursor`, y un `<span class="sr-only">` con el texto completo para lectores de pantalla.
- Fila de 3 botones sociales (Google / Apple / GitHub). **Solo GitHub funciona** (`<a href="/api/auth/github">`); los otros disparan `toast.info('X — aún no está conectado, solo GitHub funciona por ahora')`.
- Botón "Continuar con SSO" (`<KeyRound/>`) → mismo toast de "próximamente".
- Separador "O" con líneas.
- Campos: email (`type=email`, `autoComplete=email`, placeholder `tucorreo@ejemplo.com`) y contraseña con toggle de visibilidad (`<Eye/>`/`<EyeOff/>`, `aria-pressed`).
- Checkbox "Recuérdame" (default `true`; si está desmarcado la cookie es de sesión, si está marcado dura 30 días) + link "¿Olvidaste tu contraseña?" (toast de próximamente).
- Submit **azul** `bg-blue-600 text-white` (deliberadamente NO lima), con `<Loader2 className="animate-spin"/>` y texto "Iniciando sesión…".
- Pie: "¿No tienes cuenta? Regístrate".
- Callback de GitHub: si la URL trae `github_token`, `github_user_id`, `github_email`, `github_role`, hidratar el store, `toast.success('Autenticado con GitHub')` y navegar al `redirect`.
- El `redirect` SIEMPRE pasa por `sanitizeRedirect()` (ver §9).
- Debajo del formulario, `AuthLegalFooter` (términos/privacidad).

### 6.3 **`/mapa` — la pantalla principal (el 80% del producto)**

Componente raíz `SkillTreeScreen`, `h-screen flex flex-col overflow-hidden font-terminal`, fondo `--st-bg-base`, texto `--st-text-primary`.

#### 6.3.1 Secuencia de arranque (no la simplifiques)
1. `mapa/loading.tsx` muestra `<TerminalSplash/>` mientras baja el chunk JS.
2. Ya montado, `SkillTreeScreen` **precarga todas las imágenes** del mapa (retratos de raíz, los 12 íconos-concepto, el isotipo, los 2 GIFs de feedback) con un hook `usePreloadImages(srcs)`.
3. El splash tiene un **piso de 2500ms** (`SPLASH_MIN_MS`) aunque las imágenes ya estén en caché: si no, parpadea.
4. Cuando `imagesReady && minTimeElapsed`: el mapa se monta **debajo** y el splash hace cross-fade encima (`transition-opacity duration-500`), y se desmonta a los 700ms. El flip de opacidad va dentro de un `requestAnimationFrame` para que el navegador alcance a pintar el frame inicial. **Nunca** un ternario duro `ready ? mapa : splash`: se ve como un corte seco.

`TerminalSplash`: pantalla completa `#0B1220`, la pantera en partículas de 160px, y abajo `$ cargando` con `.term-cursor` verde, `text-xs uppercase tracking-[0.2em]`.

#### 6.3.2 Chrome de la pantalla
- **Header** full-width, `border-b`, `px-6 py-3`: izquierda isotipo 20px + `U CAN'T HACK ME` en `text-sm font-semibold uppercase tracking-[0.24em]` color acento. Derecha: LED de 8px con `.st-led-pulse` + `status: online` (la palabra "online" en acento).
- **Rail de íconos** a la izquierda, `w-24`, borde derecho, fondo `rgba(255,255,255,0.02)`. Botones verticales (ícono 22px + etiqueta `text-[10px] uppercase`): **mapa** (`Map`), **eventos** (`Calendar`), **ranking** (`Trophy`), **ajustes** (`Settings`, `disabled`, `title="Próximamente"`, `opacity-40 cursor-not-allowed`), y **admin** (`ShieldCheck`, `mt-auto`) que **solo se renderiza si `user.role === 'admin'`**.
- Cuerpo: `main` con `max-w-6xl mx-auto`, `flex flex-col gap-4`, y una `DotMatrixTexture` en la esquina inferior derecha (grid de puntos del color acento, `opacity: .12`, `background-size: 14px 14px`, con máscara radial que se desvanece hacia el centro; puro CSS, sin canvas).

#### 6.3.3 Modelo de datos del mapa (fixture local — `data.ts`)

```ts
type NodeStatus = 'locked' | 'available' | 'in_progress' | 'completed';
type Branch = 'forense' | 'web' | 'cripto';

interface SkillNode {
  id: string;              // `${branch}-${maskId}`
  branch: Branch;
  color: string;           // color de su rama, resuelto en build-time
  x: number; y: number;    // coordenadas de canvas (no px de pantalla)
  size?: number;           // diámetro en px; define también el "nivel"
  icon: string;            // clave de ICON_IMAGES
  image?: string;          // retrato de raíz (PNG transparente, sin círculo)
  title: string;
  description: string;
  status: NodeStatus;
  progress?: { current: number; total: number };
  isRoot?: boolean;
  isFinal?: boolean;       // jefe de rama
  prerequisiteIds: string[];
  templateId?: string;     // UUID de un lab REAL del backend; undefined = solo fixture
}
interface SkillEdge { from: string; to: string; }
interface TrunkLine { x1:number; y1:number; x2:number; y2:number; color:string; branch:Branch; }
```

Constantes EXACTAS:
```ts
CANVAS_WIDTH = 1750;  CANVAS_HEIGHT = 1550;
TRUNK_POINT = { x: 881, y: 989 };   // punto donde nacen las 3 ramas
BRANCH_INFO = {
  forense: { id:'forense', label:'forense', color:'#22d3ee', score:21 },
  web:     { id:'web',     label:'web',     color:'#3b82f6', score:39 },
  cripto:  { id:'cripto',  label:'cripto',  color:'#8b5cf6', score:17 },
};
```

**45 nodos, 15 por rama.** Las coordenadas están trazadas de una imagen de referencia, no inventadas. Usá estas (`maskId`, x, y, size, icono, título, estado):

**forense (cian `#22d3ee`)**

| id | x | y | size | icono | título | estado |
|---|---|---|---|---|---|---|
| 42 | 758 | 848 | 65 | start | Cadena de custodia | completed · **raíz** (`/forense.png`) |
| 40 | 572 | 820 | 37 | shield | Hash de verificación | completed |
| 34 | 591 | 712 | 37 | node | Imagen bit a bit | completed |
| 38 | 505 | 781 | 37 | eye | Metadatos EXIF | completed · templateId real |
| 28 | 591 | 634 | 37 | bulb | Timestamps del sistema de archivos | in_progress 2/4 |
| 35 | 404 | 723 | 65 | heart | Análisis de memoria RAM | locked |
| 20 | 507 | 545 | 65 | gem | Análisis de disco | locked |
| 19 | 305 | 547 | 37 | lock | Registro de eventos | locked |
| 27 | 254 | 636 | 37 | key | Artefactos del registro de Windows | locked |
| 11 | 356 | 458 | 37 | skull | Detección de anti-forense | locked |
| 17 | 238 | 508 | 37 | node | Captura de tráfico (PCAP) | locked |
| 26 | 187 | 597 | 37 | chain | Correlación de eventos | locked · **final** · templateId real |
| 10 | 289 | 419 | 37 | bulb | Reconstrucción de la línea de tiempo | locked · **final** |
| 5 | 138 | 331 | 65 | question | Análisis de malware | locked · **final** |
| 16 | 40 | 509 | 62 | gem | Informe pericial | locked · **final** |

**cripto (violeta `#8b5cf6`)**

| id | x | y | size | icono | título | estado |
|---|---|---|---|---|---|---|
| 39 | 881 | 781 | 66 | start | Fundamentos de cifrado | completed · **raíz** (`/cripto.png`) |
| 29 | 744 | 636 | 37 | bulb | César y sustitución | completed · templateId real |
| 30 | 1017 | 636 | 37 | node | XOR y operaciones a nivel de bit | completed |
| 21 | 744 | 563 | 37 | eye | Análisis de frecuencias | completed · templateId real |
| 22 | 1017 | 563 | 37 | question | Cifrado de Vigenère | in_progress 1/3 |
| 13 | 812 | 489 | 66 | key | RSA: fundamentos | locked |
| 14 | 949 | 490 | 65 | heart | Hashing y colisiones | locked |
| 6 | 744 | 344 | 37 | chain | Módulos RSA compartidos | locked |
| 8 | 1017 | 344 | 37 | node | AES en modo ECB | locked · templateId real |
| 2 | 743 | 270 | 37 | lock | Padding oracle | locked |
| 7 | 880 | 344 | 37 | gem | Factorización de claves débiles | locked |
| 4 | 1017 | 270 | 37 | bulb | Curvas elípticas: fundamentos | locked |
| 0 | 811 | 125 | 67 | key | Longitud de clave insuficiente | locked · **final** |
| 3 | 880 | 270 | 38 | skull | Ruptura de RSA real | locked · **final** |
| 1 | 949 | 125 | 67 | gem | ECC mal implementada | locked · **final** |

**web (azul `#3b82f6`)**

| id | x | y | size | icono | título | estado |
|---|---|---|---|---|---|---|
| 44 | 1054 | 880 | 66 | start | Reconocimiento | completed · **raíz** (`/web.png`) · templateId real |
| 36 | 1221 | 743 | 37 | shield | Cabeceras y cookies | completed |
| 43 | 1239 | 852 | 37 | eye | Enumeración | completed 5/5 |
| 32 | 1221 | 664 | 37 | question | IDOR | available |
| 41 | 1307 | 813 | 37 | gem | Inyección SQL | in_progress 3/5 · templateId real |
| 24 | 1305 | 577 | 66 | flag | XSS almacenado | locked · templateId real |
| 37 | 1407 | 755 | 65 | node | Path Traversal | locked · templateId real |
| 15 | 1456 | 490 | 37 | skull | Command Injection | locked · templateId real |
| 25 | 1507 | 578 | 37 | key | JWT / sesiones | locked 0/3 · templateId real |
| 33 | 1558 | 668 | 37 | node | SSRF (opcional) | locked |
| 12 | 1522 | 451 | 37 | shield | CSRF | locked |
| 18 | 1574 | 539 | 37 | question | XXE (XML External Entity) | locked |
| 31 | 1625 | 629 | 37 | chain | Deserialización | locked · **final** |
| 9 | 1672 | 365 | 66 | bulb | SSTI | locked · **final** |
| 23 | 1744 | 543 | 26 | skull | Cadena de RCE | locked · **final** |

Descripciones (una línea cada una, tono técnico y directo). Ejemplos EXACTOS: "Preservar la integridad de la evidencia desde el momento de la recolección." / "MD5/SHA-256 para probar que una copia forense no fue alterada." / "Extracción de datos vía consultas SQL manipuladas." / "Descifrar byte a byte abusando de los errores de relleno del servidor." / "Encadenar todo lo anterior para lograr RCE completo."

**Prerrequisitos** (aristas dirigidas `from → to`, siempre dentro de la misma rama):
- forense: 42→40; 40→34,38; 34→28; 38→35; 28→20; 35,20→19; 35→27; 20→11; 19→17; 27→26; 11,17→10; 17,10→5; 17,26→16.
- cripto: 39→29,30; 29→21; 30→22; 21→13; 22→14; 13,14→6; 14→8; 6→2; 6→7; 8→4; 2→0; 7→3; 4,3,0→1.
- web: 44→36,43; 36→43; 36→32; 43→41; 32→24; 41,24→37; 24→15; 37→25; 37→33; 15→12; 25,12→18; 33,18→31; 12,18→9; 18→23.

Derivaciones (una sola fuente de verdad, no campos duplicados):
```ts
challengeLevel(node): 'básico' | 'intermedio' | 'avanzado' | 'experto'
// size < 55 → básico ; < 65 → intermedio ; < 100 → avanzado ; resto → experto
REWARD_BY_LEVEL   = { 'básico':100,      intermedio:200,      avanzado:350,      experto:500 }
DURATION_BY_LEVEL = { 'básico':'15 min', intermedio:'25 min', avanzado:'35 min', experto:'50 min' }
toFlagToken('Cadena de custodia') === 'cadena_de_custodia'  // minúsculas, sin tildes, _ como separador
```

#### 6.3.4 El canvas del mapa (`SkillMapCanvas`)

Envoltorio `react-zoom-pan-pinch`:
```tsx
<TransformWrapper
  minScale={minScale}      // el escalado "cabe todo el árbol", calculado en vivo
  maxScale={2}
  initialScale={minScale}
  limitToBounds
  doubleClick={{ disabled: true }}
  smooth={false}                 // CRÍTICO: en modo smooth la librería multiplica step por deltaY,
  wheel={{ step: 0.08 }}         // y un mouse físico (deltaY ~100/muesca) saltaba de 0.3 a 1.8 de golpe
  panning={{ velocityDisabled: true }}  // sin inercia: un click con micro-jitter parecía un drag
>
```
- `computeContentBounds()` calcula el bounding box **real** de los nodos (radio + 12px de margen para badges, + 20px abajo para la etiqueta) y de los extremos del tronco — no el `CANVAS_WIDTH/HEIGHT`, que tiene aire de sobra.
- `FIT_PADDING = 50`, `MIN_FIT_SCALE = 0.15`, `MAX_FIT_SCALE = 1.2`, `INITIAL_ZOOM_BOOST = 1.8`.
- La vista inicial está **anclada al tronco**, no al centro geométrico: `x = ancho/2 - TRUNK_POINT.x * scale`, `y = alto*0.78 - TRUNK_POINT.y * scale`. Se entra viendo "acá empezás y hacia allá va cada rama".
- El piso de zoom-out sigue siendo el `fitScale` real, así que alejando siempre se llega al mapa completo.
- `ResizeObserver` sobre el contenedor → recentrar al cambiar de tamaño.
- **Zoom-to-node:** al seleccionar un nodo, `setTransform(x, y, clamp(minScale*2.6, 0.7, 1.7), 450)` — la cámara "hace lock" sobre el objetivo. Al deseleccionar, vuelve al encuadre general en 450ms. Este efecto depende **solo** de `selectedId` (excluí `fitToContent`/`minScale` de las deps a propósito; si no, cada resize te tira la vista de vuelta al nodo).
- Debajo de los nodos va una capa SVG (`SkillTreeSvgLayer`) que dibuja:
  - las **aristas** como splines Catmull-Rom→Bézier cúbicas pasando por los puntos trazados (nada de polilíneas rectas: se ven las facetas);
  - las **3 ramas del tronco** como polígonos rellenos de ancho variable (SVG no tiene stroke de ancho variable): cubic Bézier con el primer punto de control común (recto hacia arriba, `STEM_LEN = 150`) para que las tres salgan en la misma dirección y solo diverjan después — se lee como un tronco que se bifurca, no como una estrella de líneas. Cripto, que está casi vertical sobre el tronco, usa una variante recta para no hacer un codo.
- Debajo de cada raíz, una etiqueta con el nombre de la rama en su color, desplazada `root.size/2 + 30` (no un offset fijo, o pisa el título del nodo).

#### 6.3.5 El nodo (`SkillNodeView`)

Botón absoluto `-translate-x-1/2 -translate-y-1/2`, `flex-col items-center gap-1.5`, ancho `size + 40`.

- **Nodos con imagen** (retratos de raíz y los 12 íconos-concepto en PNG): **sin círculo, sin borde, sin relleno** — solo el arte con su propia transparencia. Seleccionado: `transform: scale(1.18)` + `filter: drop-shadow(0 0 6px color) drop-shadow(0 0 16px color60%)` (el drop-shadow sigue la silueta alfa; un box-shadow lo encuadraría en un cuadrado).
- **Nodo sin imagen** (solo `start`, flecha Lucide): disco con relleno plano (`bgPanel`, o `lockedDim` si está bloqueado) y borde `2px` (`3px` si `isFinal`).
- Color del anillo/ícono por estado:
  - `locked` + a un solo prerrequisito → **ámbar `#f59e0b`** (`nearlyUnlocked`);
  - `locked` normal → `lockedTint(colorDeRama)` (gris azulado teñido 7% con el color de rama, así "forense bloqueado" y "cripto bloqueado" no son el mismo gris);
  - `completed` o nodo actual → color de rama pleno;
  - `available` / `in_progress` → `dim(color, 0.65)`.
- `isFinal` alcanzable → el **ícono** en rojo `#ef4444` (el anillo sigue siendo del color de rama: sigue siendo esa categoría, pero marca que es la pelea grande).
- Animación: exactamente una clase. `isCurrent` (icono `start`) → `.st-node-current-pulse`; cualquier otro desbloqueado → `.st-node-pulse`; bloqueado → nada (el `nearlyUnlocked` solo lleva un glow estático ámbar de 10px).
- Badges: **raíz** → flechita en círculo del color de rama, `left:-6 bottom:-6`, 22px. **Bloqueado** → candado en círculo, `right:-4 top:-4`, 20px (26px si es final); al clickear un nodo bloqueado el candado se pone rojo y el nodo hace `.shake-err` por 340ms. **Progreso** → chip `current/total`, `right:-8 top:-8`, borde 1.5px del color de rama (nunca coexiste con el candado).
- Etiqueta debajo: `text-[16px]` (sí, 16px **en unidades de canvas** — el mapa se ve a escala 0.3–0.5, con 11px terminaba en menos de 3px reales), `max-w-[150px] truncate`, color `textPrimary` / `textSecondary` si bloqueado / color de rama si seleccionado.
- Nodos que no matchean el filtro activo: `opacity: 0.15` (atenuados, **no** ocultos, para que la forma del mapa y sus aristas sigan legibles).
- `title` del botón: `"<título> — bloqueado"` si aplica.

Íconos-concepto (`ICON_IMAGES`, PNGs en `public/`): shield→escudo, eye→ojo, heart→corazon, lock→candado, flag→bandera, skull→calavera, key→candadoLLave, gem→gema, chain→cadena, node→nodo, bulb→bombilla, question→interrogacion. Retratos de raíz: `/forense.png`, `/web.png`, `/cripto.png`. Isotipo: `/d8d47.png`.

#### 6.3.6 Barra de control sobre el mapa

Una fila `justify-between`:
- **Izquierda — pills de rama.** Píldoras grandes, `rounded-full px-4 py-1.5 text-xs font-bold uppercase`. Estado por defecto: **relleno acento** con texto `bgBase` y glow `0 0 10px accent35%`. Al activarse (spotlight): se invierte a chip navy (`bgPanel`) con texto y borde 1.5px acento y glow al 40%. Clic = alterna el spotlight de esa rama (alimenta el mismo canal `highlightedIds` que el buscador).
- **Derecha — `SearchFilterBar` + toggle mapa/grilla.**
  - Buscador: pill con `<Search/>` que se expande a input (`buscar reto por nombre...`), dropdown de hasta 4 sugerencias en vivo. Normalización sin tildes y sin mayúsculas; orden: match exacto → empieza-con → contiene. Elegir una sugerencia selecciona ese nodo (y dispara el zoom-to-node).
  - Panel de filtros (`<SlidersHorizontal/>` + contador de filtros activos): categoría (3), dificultad (básico/intermedio/avanzado/experto), estado (bloqueado/desbloqueado). Multi-selección; sin filtros → `onMatchChange(null)` = todo a opacidad plena. Botón "limpiar".
  - Click afuera cierra cualquiera de los dos dropdowns.
  - Toggle mapa ⇄ grilla: dos botones cuadrados con borde acento al 40% y glow al 25%; el activo lleva fondo `accent18%`.

#### 6.3.7 Vista grilla (`SkillGridView`)
Misma data, mismo `onSelect`. `grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5`, scroll vertical. Cada tarjeta: ícono 32px en círculo con borde del color de rama (grayscale si está bloqueada) + título `text-xs uppercase truncate` + etiqueta de rama en su color + a la derecha un ícono de estado (`CheckCircle2` completado / `Loader2 animate-spin` ámbar en progreso / `Lock` bloqueado). Seleccionada: borde del color de rama, fondo `color10%`, glow 16px. Atenuada: `opacity .3`; bloqueada: `.55`.

#### 6.3.8 Panel de detalle (columna derecha, `w-72`, `hidden md:block`)

No es un overlay flotante: es una columna fija, para no tapar el mapa. Su borde y su glow toman el color del nodo seleccionado (`borderColor: color50%`, `boxShadow: 0 0 24px color25%`).

**Estado vacío:** retícula circular de 64px con `.st-arrow-nudge` (fondo `accent10%`, borde 1.5px `accent60%`, glow 22px) con una `<ArrowLeft/>`, y debajo `seleccioná un nodo del mapa` (acento, con text-shadow) + `para ver nivel, duración y requisitos del reto`.

**Con nodo seleccionado** (`key={node.id}` para que el typewriter reinicie):
1. **Consola bash vintage:** caja `border bg-black`, esquinas ASCII `┌ ┐ └ ┘` posicionadas fuera del borde (`-top-[10px] -left-[8px]`), scanlines `repeating-linear-gradient(0deg,#fff 0,#fff 1px,transparent 1px,transparent 3px)` al 7% de opacidad, barra de título `bash — root@cibersistema: ~` con botón X. Adentro: `root@cibersistema:~# ` en acento + el título escribiéndose (`Typewriter speedMs={32}`), y la descripción en verde fósforo `#8fb98f` (`speedMs={15}`). Cromo de la consola en `#e5e9f0` (blanco roto, **no** verde).
2. **GIF de feedback:** `/reto-bloqueado.gif` o `/reto-disponible.gif` según estado, `w-full opacity-80`. Ambos archivos recortados al mismo tamaño (698×133) para que el panel no salte de alto al cambiar.
3. **Botón principal** full-width: bloqueado → fondo `--st-locked-fill`, `<Lock/>` + "bloqueado", `disabled`. Si no: fondo del color de rama, `<Play/>` + "empezar reto" / "continuar reto" / "repasar reto" según estado.
4. **Meta:** `<Gauge/> nivel: X` y `<Clock/> duración: Y` sobre un borde superior.
5. Si hay progreso: línea monoespaciada `$ inyeccion_sql --progreso=3/5` en el color de rama.
6. Si está bloqueado: caja de borde punteado con `requiere completar: <títulos separados por coma>.`

#### 6.3.9 Tarjetas de resumen (fila inferior, 3 columnas)
Una `GlowCard` por rama: retrato PNG de 20px con `drop-shadow(0 0 3px color90%)`, nombre de la rama con `<Typewriter speedMs={42}/>`, puntaje grande a la derecha, línea `X/15 nodos` (con `<CheckCircle2/>` si está al 100%) y barra de progreso de 1px de alto con `.st-progress-fill`. Color de la barra: `<60%` → `color50%`; `60–89%` → ámbar; `≥90%` → color pleno.

#### 6.3.10 Reto activo (`ChallengeBriefingCard`)
**No es una ruta nueva ni un modal:** ocupa exactamente el slot del canvas + panel (dentro de la misma `GlowCard`), y la fila de 3 tarjetas de abajo pasa a mostrar las stats del reto (`ChallengeStatCards`). Así, entrar y salir del reto nunca saca al usuario del marco de `/mapa`.

Contenido:
- `← volver al mapa`.
- Chips: rama (fondo `color15%`), nivel (borde neutro) y, si el nodo tiene `templateId`, `<CheckCircle2/> laboratorio real` en acento.
- H1 `text-2xl font-bold` + a la derecha `<Trophy/> N pts` en ámbar.
- Caja **mission briefing** con el mismo cromo bash (más grande), descripción con typewriter a 12ms.
- Acciones: si `realTemplate.delivery_mode === 'download'` → botón `<Download/> descargar archivos`; si no → `<Play/> iniciar reto` (con `<Loader2 animate-spin/>` y "iniciando…"). Al lado, un form inline: input `CTF{...}` en `font-mono` con `<Flag/>` + botón `verificar` (borde del color de rama).
- Notice de una línea bajo las acciones, coloreada según `kind`: `ok`→acento, `error`→`#ef4444`, `warn`→ámbar.
- Si el nodo **no** tiene `templateId`: nota honesta `este nodo del mapa todavía no tiene un laboratorio real asignado.` — **nunca** simules éxito.

Hook `useChallengeSession(node)`, que centraliza todo (para que la tarjeta de briefing y las stat cards sean dos JSX en dos slots distintos sin duplicar lógica):
```ts
{ flag, setFlag, notice, starting, submitting, realTemplate, loadingReal,
  connected, locked, level, duration, points, handleStart, handleSubmitFlag }
// connected = !!node.templateId
// nivel/duración/puntos vienen del template real si existe; si no, de la derivación por tamaño
// mapeo de dificultad: easy→básico, medium→intermedio, hard→avanzado, insane→experto
// sin token → 'necesitas iniciar sesión para lanzar este laboratorio.'
// éxito start → 'laboratorio en marcha — tu instancia (con acceso vía VPN) está levantándose.'
// éxito flag  → `${res.message} (+${res.points} pts)`
```

### 6.4 Vista ranking
Dentro del mismo shell. Dos bloques:
1. **Tu posición**, extraída de la lista para que sea lo primero que se ve aunque estés en el puesto 200: avatar circular de 48px con la inicial, borde y glow acento, tu alias (parte del email antes de la `@`), la palabra `pantera` en itálica acento, y a la derecha `top N general` + `X pts · Y retos`.
2. **top operators**: `<Trophy/>` + título. Filas con: puesto (medalla 🥇🥈🥉 para el top-3, si no `01`, `02`… con `padStart(2,'0')`), avatar con inicial, alias, `N retos resueltos`, un `<ChevronUp/>` acento para el #1 (`<Minus/>` gris para el resto) y los puntos con `toLocaleString()`. El top-3 lleva borde y fondo ámbar tenue (`#f59e0b` al 30%/6%).
3. Loading: 8 barras `h-14 animate-pulse`. Vacío: `<Shield/>` al 40% + `todavía no hay operadores rankeados. sé el primero en puntuar.`

### 6.5 Vista eventos
Header con `<Calendar/> eventos disponibles`, buscador pill (`buscar evento...`) y toggle lista/grilla (`<List/>` / `<LayoutGrid/>`, precedido por la palabra `vista:`). Cada evento: punto de color si su `category` coincide con una rama, título, chip `próximo` en acento si `starts_at > ahora`, descripción y `<Clock/>` con `toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})`. Vacío: `todavía no hay eventos programados.` + `vuelve pronto — acá aparecerán los CTF en vivo y competencias por tiempo limitado.`

### 6.6 Vista admin (solo `role === 'admin'`)
Tabs pill: **usuarios**, **eventos**, **subir reto** (activa = fondo acento, texto `bgBase`).
- **usuarios:** lista con email, chip de rol (violeta si admin), estado activo/desactivado, y botón `desactivar` (borde rojo) / `activar` (fondo acento). Fila de usuario inactivo con borde y fondo rojos tenues.
- **eventos:** formulario (título, descripción, categoría, `starts_at`, `ends_at` con `datetime-local`) + lista con borrado.
- **subir reto:** el flujo real de dos pasos —
  1. Se sueltan/eligen archivos (soporta carpeta vía `webkitRelativePath`) → `POST /api/admin/templates/review/metadata` → una IA (DeepSeek) **autocompleta** nombre, descripción, imagen docker, categoría, modo de entrega, puertos, dificultad, tiempo, CPU, memoria, flag y puntos; se muestran `warnings` si los hay.
  2. El admin corrige y envía → `POST /api/admin/templates/review` devuelve un `jobId`; se hace polling de `GET /api/admin/templates/review/:jobId` y se muestra una **barra de fases**: `en cola (5%) → validación (20%) → análisis deepseek (50%) → clasificación (90%) → publicación (95%)`. Veredicto final `valid` / `invalid` / `insecure` (`válido`/`inválido`/`inseguro`) con los `findings` listados por severidad (critical/high/medium/low/info). **Solo se publica si el veredicto es `valid`.**

  Además, alta de flags sueltas sobre un template existente.

### 6.7 Pantallas heredadas del dashboard (mantener, restyle a paleta B)
`(admin)/users|templates|instances|audit` con `<Table/>`; `dashboard-shell` con sidebar; `terminal-console` (xterm + socket.io para logs en vivo del contenedor); `bitacora-panel` (bitácora de pentesting por fases: reconocimiento, escaneo, acceso, persistencia, borrado de huellas).

---

## 7. Contrato de API (backend NestJS, prefijo `/api`, proxied por Next)

Cliente en `src/lib/api.ts`: `API_BASE = ''` (ruta relativa → sin CORS nunca). Cada request agrega `Authorization: Bearer <cookie token>` y `Content-Type: application/json`. Manejo de errores:
```ts
class ApiError extends Error { constructor(public status:number, message:string, public details?:any) }
// message = body.message (join si es array) || body.error || 'Request failed'
// 401 en cualquier endpoint que NO sea /auth/login ni /auth/register:
//   borrar cookie, redirigir a /login?redirect=<pathname+search>, lanzar 'Sesion expirada. Inicia sesion nuevamente.'
// 204 → {}
```

Endpoints:
```
POST   /auth/register {email,password}          POST /auth/login → {access_token, user{id,email,role}}
GET    /auth/me       GET /auth/github  GET /auth/github/callback

GET    /labs/templates            GET /labs/templates/:id       GET /labs/templates/unlocks
GET    /labs/templates/:id/artifacts/:index   (blob)
GET    /labs/crates/status        POST /labs/crates/open {type:'bronze'|'silver'|'elite'}
POST   /labs/start {templateId}   GET  /labs/active    POST /labs/stop/:id
GET    /labs/:id/logs?tail=200 → {lines[], instanceId, containerId}

POST   /flags/submit {templateId,flag} → {message, points}      GET /flags/progress
GET    /ranking?limit=50 → RankingEntry[]
GET    /events   POST /events   PATCH /events/:id   DELETE /events/:id
GET    /news?limit=20 → {items[], lastRefreshAt}
GET    /bitacora/entries?labId&limit   POST /bitacora/entries   GET /bitacora/export
GET    /community/posts?page&limit&q&tag&sort   POST /community/posts   .../comments   .../like
GET    /koth/arenas  POST /koth/arenas/:id/{claim,heartbeat,release,verify-flag}
GET    /koth/arenas/:id/{me,leaderboard}
GET    /vpn/config (blob .ovpn)   POST /vpn/generate   GET /vpn/status
GET    /payments/mock/plans  POST /payments/mock/checkout  POST /payments/mock/checkout/:id/confirm

ADMIN: POST /admin/templates | /admin/templates/review | /admin/templates/review/metadata |
       /admin/templates/upload-machine   GET /admin/templates/review/:jobId
       PATCH /admin/templates/:id   GET/DELETE /admin/instances[/:id]
       GET /admin/users   PATCH /admin/users/:id/toggle-active
       POST /admin/flags {templateId,flag,points}   GET /admin/audit
```

Tipos principales (`src/lib/types.ts`) — replicalos tal cual:
```ts
User { id, email, role:'user'|'admin', is_active, box_credits?, created_at }
LabTemplate { id, name, description?, docker_image, docker_context?,
  difficulty:'easy'|'medium'|'hard'|'insane', category?, challenge_type?:'ctf'|'machine',
  generated_by?:'manual'|'ai'|'review', delivery_mode?:'container'|'download',
  artifact_manifest?:{name,size,content_type}[], os_type?, cve_references?:string[],
  hints?:string[], solution_md?, max_time_minutes, cpu_limit, memory_limit, ports?,
  is_active, flags:Flag[], unlocked?, unlock_source?:'starter'|'box'|'admin'|'locked' }
LabInstance { id, user_id, template_id, container_id, attacker_container_id?, network_id,
  vpn_ip, host_port, started_at, expires_at, status:'running'|'stopped'|'expired'|'error', template? }
Flag { id, template_id, flag_hash, points }
EventItem { id, title, description|null, category|null, starts_at, ends_at|null, is_active, created_at }
RankingEntry { userId, email, totalPoints, solvedCount }
UserProgress { totalPoints, solvedCount, submissions[] }
AuditLogEntry { id, user_id, action, metadata, timestamp, user? }
CyberNewsItem { id, source:'NVD'|'CISA', title, summary, url, publishedAt, severity? }
BitacoraEntry { ..., phase:'reconnaissance'|'scanning'|'gaining_access'|'maintaining_access'|'covering_tracks' }
```

---

## 8. Estado global

`src/lib/auth.ts` — zustand, sin persist middleware (la cookie ES la persistencia):
```ts
useAuth = create<{ user:AuthUser|null; token:string|null; isLoading:boolean;
  setAuth(user, token, remember=true); clearAuth(); loadUser():Promise<void> }>
// setAuth: Cookies.set('token', token, { ...(remember?{expires:30}:{}) , sameSite:'lax',
//          secure: location.protocol === 'https:' })   // Docker local sirve HTTP en modo prod
// loadUser: sin cookie → isLoading:false; con cookie → GET /auth/me; si falla, borrar cookie y limpiar
```
Otros stores chicos: `labs-navigation.store.ts` (overlay/progreso de navegación entre labs), `wheel-ui.store.ts`.

---

## 9. Seguridad del frontend (no negociable)

```ts
// src/lib/utils.ts
sanitizeRedirect(url): string   // default '/mapa'
// rechaza: null/vacío, cualquier cosa que no empiece con '/', '//' (protocol-relative),
// '\', y cualquier string que contenga 'javascript:', 'data:' o 'vbscript:'
```
- Todo `?redirect=` pasa por ahí antes de un `router.push`.
- El botón de admin en el rail **solo se renderiza** para admins, y además el backend tiene `RolesGuard` en cada endpoint: defensa en profundidad, no confiar solo en la UI.
- Nunca meter el token en la URL ni en `localStorage`; cookie `sameSite: 'lax'`.
- El `matcher` del middleware excluye assets estáticos (`.*\.[\w]+$`) para que las imágenes no coman el redirect de auth.

---

## 10. Estados de carga, vacío y error (implementarlos TODOS)

| Situación | Tratamiento |
|---|---|
| Carga de listas | esqueletos `animate-pulse` con el alto real de la fila (h-12 usuarios, h-14 ranking, h-16 eventos), 3–8 filas, fondo `--st-bg-base` + borde |
| Carga de la ruta `/mapa` | `TerminalSplash` (loading.tsx + gate de precarga + cross-fade de 500ms) |
| Lista vacía | caja de borde **punteado**, ícono al 40% de opacidad, mensaje en minúsculas + una segunda línea de contexto |
| Acción en curso | `<Loader2 className="animate-spin"/>` + verbo en gerundio ("iniciando…", "verificando…") + `disabled:cursor-wait disabled:opacity-60` |
| Error de API | notice inline en rojo (formularios) o `toast.error(err.message)` (acciones sueltas) |
| Feature no conectada | mensaje honesto ("todavía no está conectado"), nunca un éxito falso |
| Sesión expirada | redirect automático a `/login?redirect=…` desde el interceptor |

---

## 11. Accesibilidad

- Todo botón solo-ícono lleva `aria-label` en español.
- La hamburguesa lleva `aria-expanded` + `aria-controls`; el toggle de contraseña, `aria-pressed`.
- Los textos con typewriter renderizan `<span aria-hidden>` para la animación y `<span className="sr-only">` con el texto completo.
- Arte, GIFs, texturas y esquinas ASCII: `aria-hidden="true"` + `alt=""`.
- Contraste mínimo 4.5:1: por eso `--muted-foreground` es `#8B949E` sobre `#0D1117` y no un gris más oscuro.
- `*:focus-visible` con anillo de 2px del color `--ring`; jamás `outline: none` sin reemplazo.
- Respetar `prefers-reduced-motion` en **todas** las animaciones (incluidos los typewriters, que en ese caso muestran el texto completo de una).

---

## 12. Reglas de contenido y tono

- App logueada: **todo en minúsculas** (`mapa`, `ranking`, `eventos`, `subir reto`, `empezar reto`, `verificar`, `bloqueado`). Los títulos de sección van en MAYÚSCULAS con `tracking-[0.2em]` (`TOP OPERATORS`, `EVENTOS DISPONIBLES`).
- Nada de lenguaje de marketing dentro de la app. Frases cortas, de operador: `status: online`, `laboratorio real`, `requiere completar: …`.
- Landing: capitalización normal, ES por defecto, EN vía `?lang=en`.
- El lema de marca es `U CAN'T HACK ME`; el producto se llama **CiberSistema**; el isotipo es una pantera.

---

## 13. Prompts incrementales para Lovable (uno por mensaje, en este orden)

1. "Armá el proyecto Next.js 15 + Tailwind con los tokens, fuentes, keyframes y helpers de las secciones 2, 3 y 4. Nada de UI todavía: solo `globals.css`, `tailwind.config.ts`, `layout.tsx`, `lib/utils.ts` y `lib/skill-tree-theme.ts`."
2. "Implementá `lib/types.ts`, `lib/api.ts` (con `ApiError` y el interceptor 401) y `lib/auth.ts` (zustand + cookie) exactamente como las secciones 7 y 8."
3. "Construí la landing `/` de la sección 6.1, bilingüe por `?lang=`."
4. "Construí el layout `(auth)` split-screen y `/login` + `/register` de la 6.2 (la animación de pantera puede ser un placeholder de canvas por ahora)."
5. "Construí `data.ts` con los 45 nodos, las aristas y `TRUNK_LINES` de la 6.3.3, más los helpers `challengeLevel`, `toFlagToken`, `REWARD_BY_LEVEL`."
6. "Construí `SkillTreeSvgLayer` + `SkillMapCanvas` + `SkillNodeView` de la 6.3.4/6.3.5 con react-zoom-pan-pinch y el zoom-to-node."
7. "Agregá el shell de `/mapa`: header, rail, splash con piso de 2.5s y cross-fade, tarjetas de resumen."
8. "Agregá `SkillNodeDetailPanel` con el cromo bash y `SearchFilterBar` + toggle mapa/grilla + `SkillGridView`."
9. "Agregá `useChallengeSession`, `ChallengeBriefingCard` y `ChallengeStatCards`."
10. "Agregá las vistas ranking y eventos."
11. "Agregá la vista admin con sus 3 tabs, incluido el flujo de subida con polling de revisión."
12. "Pasá una revisión de accesibilidad y de `prefers-reduced-motion` sobre todo lo construido."

**Advertencias para Lovable:** no agregues Supabase ni ningún backend propio — este proyecto ya tiene un backend NestJS y todo va por `/api/*` vía rewrites. No cambies la paleta ni los radios. No reemplaces `react-zoom-pan-pinch` por react-flow en el mapa.

---

## 14. Adaptación para v0

v0 genera mejor **una pantalla por vez** y asume shadcn/ui + Tailwind. Recomendaciones:

- Pegá **secciones 0, 2, 3, 4** como "system context" y luego una sola subsección de la 6.
- Pedile explícitamente: *"usá shadcn/ui solo para Button, Input, Label, Dialog, Tabs, Table, Badge, Separator y Skeleton; todo lo demás (nodo, canvas, panel de consola, tarjetas) hacelo a mano con divs y estilos inline con los tokens `--st-*`."*
- El mapa: pedilo en dos pasos — primero `SkillMapCanvas` con nodos de datos falsos y pan/zoom funcionando; después `SkillNodeView` con todos los estados. En un solo prompt suele salir simplificado.
- Si v0 no puede usar `react-zoom-pan-pinch`, aceptá un fallback con `transform: translate(x,y) scale(s)` sobre un div y handlers de `wheel`/`pointermove`, pero conservá los mismos números (`minScale` calculado por fit, `maxScale 2`, step 0.08, anclaje al `TRUNK_POINT`, `y = alto*0.78`).
- Para las imágenes PNG de los nodos, decile que use placeholders `/placeholder.svg?height=64&width=64` con los mismos nombres de clave (`shield`, `eye`, `heart`, …) para que el mapeo siga sirviendo cuando se reemplacen los assets reales.

---

## 15. Criterios de aceptación (checklist de revisión)

- [ ] `/mapa` muestra 45 nodos en 3 ramas de colores distintos que salen de un único tronco.
- [ ] La vista inicial está anclada al tronco (no centrada en el bounding box) y a ~1.8× del fit.
- [ ] Alejando con la rueda se llega al mapa completo y no más allá; una muesca de mouse no salta de golpe.
- [ ] Clickear un nodo hace zoom sobre él en 450ms; deseleccionar vuelve al encuadre general.
- [ ] Clickear un nodo bloqueado lo hace temblar **sin** que salte a la esquina superior izquierda.
- [ ] Los nodos con arte no dibujan círculo ni borde; al seleccionarse crecen y proyectan un drop-shadow con forma de silueta.
- [ ] Un nodo bloqueado a un solo prerrequisito se ve ámbar, no gris.
- [ ] Los nodos finales alcanzables tienen el ícono rojo pero el anillo del color de su rama.
- [ ] El buscador atenúa (no oculta) lo que no matchea.
- [ ] El botón "admin" no existe en el DOM para un usuario no admin.
- [ ] Iniciar un reto sin `templateId` da un mensaje honesto de "no conectado", nunca un éxito simulado.
- [ ] Con `prefers-reduced-motion: reduce` no se mueve absolutamente nada y los textos se ven completos.
- [ ] No hay ni un solo degradado decorativo ni una sombra coloreada en el chrome.
- [ ] Con el token expirado, cualquier request te lleva a `/login?redirect=<ruta previa>`.
