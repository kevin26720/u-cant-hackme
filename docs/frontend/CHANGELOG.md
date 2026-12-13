# Frontend changelog

## Phase 9B — "mis retos" and the settings page

Backend counterpart: Phase 9A (`docs/infra-docker/TEST_REPORT.md`, section 9.1): the upload quota,
`GET /labs/community/mine`, `DELETE /labs/community/{id}`, `users.reduce_motion` and
`PATCH /auth/me/settings`.

### "mis retos" (community tab of /mapa)

- A **"mis retos"** pill sits to the right of **"subir reto"**, with the same style. Each one opens its
  view in the slot the grid uses, and turns into "ver retos" to go back.
- The view (`frontend/src/components/skill-tree/my-challenges.tsx`) lists **every** challenge the user
  uploaded, rejected and failed ones included (owner's decision after 9A). It shows:
  - the quota: "3/5 subidos". The note says which challenges count and that reviews in progress cannot
    be cancelled; with the quota full it asks the user to delete one;
  - one row per challenge, with name, category, difficulty, points and a chip: "en revisión · N %",
    "publicado", **"reto deshabilitado por un admin"**, "rechazado" or "falló";
  - for a disabled challenge, the explanation "un admin decidió que no se puede desplegar. sigue
    contando para tu cupo hasta que lo borres". Owner's definition: "disabled" means only that an admin
    decided it cannot be deployed. It does not mean that the challenge is off or that nobody is playing
    it;
  - rejected and failed challenges dimmed, with the review's message and "no cuenta para tu cupo";
  - **"borrar"** only on published and disabled challenges, with an inline confirmation ("sí, borrar" /
    "cancelar"). After a delete it reloads the list, the community grid and the unlocks. A failed delete
    shows the backend's message.
  - While a review is in progress, the list asks again every 5 s.
  - For an admin (no quota) it shows "N subidos (sin límite)" and never the full-quota note.
- Upload form (`challenge-upload-form.tsx`): "retos subidos: N/5" next to the requirement. With the
  quota full it shows the backend's reason ("Tienes 5/5 retos subidos: borra uno de los tuyos…"), keeps
  the form disabled and adds a **"ver mis retos"** link. The link is not shown for other refusals.
- `frontend/src/lib/api.ts` / `types.ts`: `labs.communityMine()`, `labs.communityDelete(id)` (id
  URL-encoded), `auth.updateSettings()`, `uploaded`/`max_uploaded` in the eligibility, and the
  `MyChallenge` types.

### Settings: /ajustes and "menos animaciones"

- The sidebar's **"ajustes"** entry is no longer a disabled placeholder. It opens the new route
  `/ajustes` (`frontend/src/app/ajustes/page.tsx` + `frontend/src/components/settings/settings-screen.tsx`),
  with the same header and sidebar as /ranking. The route needs a session (middleware).
- First setting: a **"menos animaciones"** switch (`role="switch"`) with its explanation. It is saved in
  the account (`PATCH /auth/me/settings`), so it follows the user to any browser. If the operating
  system already asks for reduced motion, the page says so: that preference is always honoured, with
  the switch on or off.
- Applied everywhere through `frontend/src/lib/reduced-motion.ts` and `MotionProvider` (root layout):
  - `MotionProvider` keeps `<html data-reduce-motion>` in step with the signed-in user. It also
    remembers the last value in `localStorage`, so a reload does not animate until `/auth/me` answers.
    framer-motion gets `reducedMotion="always"` when either source asks for it.
  - CSS (`globals.css`): every existing `prefers-reduced-motion` rule is repeated under
    `:root[data-reduce-motion]`. That covers the node pulse, the progress-bar fill, the arrow nudge, the
    marquee, the HUD animations, the reveals and the shake. Tailwind's `animate-pulse`, `animate-ping` and
    `animate-bounce` stop too (for both sources); `animate-spin` stays, since it marks work in progress. The blinking green cursor
    (`.term-cursor`, `.term-cursor-h`) is hidden, not just stopped, for both sources.
  - Scripts: `prefersReducedMotion()` (OS **or** account) replaces the eight
    `matchMedia('(prefers-reduced-motion: reduce)')` checks: hacker text, panther matrix, matrix
    background, globe, landing terminal demo, challenge map, terminal ticker, `use-typewriter`.
  - `Typewriter` shows the whole text at once and no cursor, and reacts if the setting changes while it
    is on screen.
  - The skill tree's SVG layer no longer renders the `animateMotion` lights that travel along lit
    branches.
  - The /mapa splash drops its 2.5 s minimum.

### Decisions outside the plan

- The setting is mirrored as an attribute on `<html>`, not with a React context. CSS needs it there
  anyway, and the canvas effects that only check once at start can read it without re-rendering.
- The last value is remembered in `localStorage` (not a secret: one boolean) to avoid a flash of
  animation on reload.
- The OS preference now hides the terminal cursor too. Before, it only stopped blinking.

### Crate progress in the challenge panel (owner's decision)

- The detail panel of every challenge used to read "Recompensa: N ptos + cofre misterioso". After F7
  (first crate at 200 points; a root is worth about 100) that promised something solving does not give.
  The owner chose to replace it with "Recompensa: N ptos · cuenta para tu próximo cofre", plus a
  **points bar towards the next crate**: better crates need more points.
- `frontend/src/components/skill-tree/crate-progress.tsx` reads `GET /labs/crates/status` and draws one
  bar with three marks: bronze (1 crate), silver (2) and elite (3). The legend says "bronce a 200 pts ·
  plata a 500 pts · élite a 900 pts", or "listo para abrir" for a quality the player can already open.
  The player's points fill the bar; an unsolved challenge's points show lighter on top ("tienes 130 pts;
  con este reto, 230"). Signed-in players only.
- The thresholds (`frontend/src/lib/crate-progress.ts`, `pointsForCrates`) mirror `labs.earnedBoxes` in
  the backend. A goal is the points at which earned + bonus credits − spent reaches the crate's cost.
  The two must be kept in step: there is no shared source.

## Phase 9C — scale of the screens outside "retos"

- **Problem:** ranking, eventos, comunidad, recompensas, login and register were laid out 1:1 on the
  Figma artboard of 1920 px and read as zoomed in. The owner sees them right at **50 % browser zoom on
  1920×1080**. The "retos" screen (/mapa) was already right and is not touched.
- **Fix** (`frontend/src/app/globals.css`, "UI SCALE"): CSS `zoom: var(--ui-scale)` on the class
  `ui-scale`, applied to the `<main>` of ranking, eventos, comunidad, recompensas and ajustes, and to
  the whole auth layout (login and register). The shared header and sidebar keep the size they have on
  "retos". `zoom` scales fonts, boxes and the px floors of every `clamp()`. Inside a scaled box,
  `min-h-screen` is compensated: `calc(100vh / var(--ui-scale))`.
- **Factor** (owner's decision, "todo proporcional"): everything looks as at 1920 multiplied by
  width / 1920.
  - Ranking, eventos and recompensas size themselves in `vw`/`cqw`. Under `zoom: 0.5` they already
    shrink with the screen below 1920, so they keep 0.5 there.
  - Comunidad, ajustes, login and register use fixed sizes (or a capped container). They add the class
    `ui-scale-fixed`, whose factor is 0.5 × width / 1920 in steps, using each step's lower bound: 1366 →
    0.356, 1600 → 0.4, 1920 → 0.5.
  - Above 1920 (owner's question about 1440p and 4K) both kinds use 0.5 × width / 1920: 2560 → 0.667,
    3840 → 1. Without this the screens would have kept their 1080p size on larger screens.
  - Under 1200 px (the mobile layouts) the factor is 1, as before.
- **Settings page:** /ajustes (9B) used normal sizes, which became tiny once scaled. Its sizes are now on
  the artboard, like the other screens (title 36 px, text 28 px, a twice-as-large switch), so at 1920 it
  looks as it did in 9B.
- Not scaled: /mapa ("retos", the owner's reference), the shared header and sidebar, the landing page
  and the admin view (an in-page view of /mapa).

## Phase 10A — the "eventos" screen (proportion, no example data, Quito time)

Scope: only `/eventos` (`frontend/src/components/events/`). The admin's event creation (`admin-events-tab.tsx`),
the shared header and sidebar, and the visual style (colours, borders, type) are untouched.

### Proportion
- **Problem:** the day columns were as tall as their banners plus a fixed spacer, so with a few events the
  calendar ended well above the bottom of the screen (491 px of empty strip at 1920×1080, 324 px at 1366×768).
- **Fix** (`event-calendar-grid.tsx`): the scroll box is a flex column and the grid is its `flex-1` child, with
  the last row set to `minmax(clamp(40px,10vh,100px), 1fr)`. The column cells span from row 2 to the last line
  (`2 / -1`), so they always run down to the bottom of the screen, with many events, few or none; with many the
  box scrolls as before. The remaining distance to the edge is `<main>`'s own `pb-3`.
- `gridRows()` builds the row template and leaves out `repeat(0, …)`, which is invalid CSS: the browser drops the
  whole declaration and the columns collapse. (Found in the first browser check of the empty state.)
- One- and two-day banners centre their text over the whole width (the design's right-hand text block only fits
  a wide banner); long titles are cut at two lines in the banner and three in the side list.

### No example data, real events
- Removed: `MOCK_EVENTS`, the pinned week (`WEEK_START`, `TODAY_DAY`), `formatWeekDay`, the "TITULO EVENTO n" cards
  and the whole made-up detail (tasks "nombre_reto", 30 % progress, the "2d/ 4h34m" clock, the "****" requirements).
- The screen reads `GET /events` (public; only the active events), on load and every 60 s.
  `events-calendar.ts` turns each row into an event with a status — **live**, **upcoming** ("bloqueado") or
  **ended** ("finalizado") — and `placeInWeek()` gives the column it starts in and how many it covers (an event
  from last week starts in LUN, one that ends next week stops at DOM; other weeks stay out of the grid but in
  the side list). An event with no `ends_at` lasts the day it starts.
- Empty states: "no hay eventos por ahora" over the empty columns and "sin eventos" under the calendar card;
  "no hay eventos esta semana" when there are events, none this week; "cargando eventos…" and "no se pudieron
  cargar los eventos" for the load.
- Detail of an event (`event-detail-data.ts`, `buildEventDetail`): title, description and a real clock — "El evento
  terminará en:" / "comenzará en:" / "ya terminó" — ticking every second. The platform stores no tasks,
  requirements or progress per event yet, so those come out empty and the screen says "este evento todavía no
  tiene tareas"; "RECOGER TODO" is disabled, the progress is 0 % and the requirements block is hidden. The side
  list and the selection logic are unchanged.

### Quito time
- `frontend/src/lib/quito-time.ts`. Every date on the screen — the week, the marked day, the "inicio - fin" of a
  banner, the status of each event, the clocks — is computed in `America/Guayaquil` (UTC-5, no daylight saving)
  through `Intl.DateTimeFormat` with that zone, so it does not depend on the visitor's browser zone: at 22:00 in
  Quito on Saturday, when UTC is already Sunday, SÁB is still marked.
- Week: Monday to Sunday of the current Quito date, with its `DD-MM-AAAA`. Re-read every 30 s (so the marked day
  and every status change at midnight, Quito time). Until the browser has the time (the server render) the headers show a dash and
  nothing is marked, so the server and the client render the same.

### Decisions outside the plan
- The screen reads the real `/events` instead of only emptying the mock: an empty screen with no source would
  never show anything, and the endpoint and the admin form to feed it already exist.
- A banner's date line is `DD-MM HH:MM - DD-MM HH:MM` (no year), to fit a 1–3 column banner.
- The statuses "bloqueado" / "finalizado" reuse the design's locked banner.

Not changed, seen on the way: a visitor without a session who opens `/eventos` is sent to `/login`
(`/auth/me` answers 401), although the route is listed as public in the middleware.

## Phase 10B — "NUEVO EVENTO": audit, Quito-time fix and banner picker

**Audit.** The admin form (`admin-events-tab.tsx`) calls `api.events.create` → `POST /events`
(admin only) and the row lands in the Postgres table `events`. `GET /events` (public) returns the
active events ordered by `starts_at`, and `/eventos` places them on the Quito week. The storage and
submit flow were kept; the wiring was correct except for one real bug.

**Bug fixed — date offset.** The form used `new Date(<datetime-local>).toISOString()`, which reads
the typed time in the *browser's* zone, so an admin outside Ecuador saved the wrong instant (the
admin list also printed with the browser's zone). Now `quitoInputToIso` (in `lib/quito-time.ts`)
reads the field as Quito wall clock (UTC-5, no DST) and the list prints with `formatQuitoFull`.
Added a frontend check "el fin debe ser posterior al inicio" (the backend has no such validation).

**Banner picker.** New column `events.banner varchar(32)` (NULL = classic, idempotent
`ADD COLUMN IF NOT EXISTS`), field `banner` in `events.CreateRequest`/`UpdateRequest`
(`omitempty,alphanum,max=32`) and `models.Event`; Swagger updated. Frontend: a radiogroup in the form
with three options, resolved by `event-banners.ts` (unknown id → classic):
- `clasico` ("candado"): the existing lock images (default).
- `radar` ("radar de amenazas"): `public/eventos/banners/radar.svg`, rings + sweep + blips.
- `bandera` ("captura la bandera"): `public/eventos/banners/bandera.svg`, gold hexagon badge with a flag.
Both SVGs are 3530×300 so the emblem fits from 1 to 7 day columns; they are greyed (`grayscale-[0.6]`)
when the event is not live. The calendar banner and the detail hero use the same art.

**Tests.** Backend `events_test.go` (store/list/update/validation of `banner`); jest 296/296;
`quito-time`, `events-screen` and `admin-events-tab` suites also pass under TZ UTC, Asia/Tokyo,
America/Mexico_City and America/Guayaquil (`JEST_TZ=… bash scripts/infra-tests/frontend-test.sh`).
Browser: `scripts/infra-tests/ui-10b.sh` (browser zone Asia/Tokyo) — 19 ok, 0 fallaron.
Evidence: `evidence/jest-10b.txt`, `frontend-build-10b.txt`, `ui-10b.txt`, `ui-10b/`.

## Phase 10C — event tasks (3 per event), claims, "RECOGER TODO" and the chest animation

**Structure.** Every event has exactly 3 tasks (`events.tasks`, jsonb; `models.EventTask`). Today there is one
kind, `solve_challenges` ("solve `required` challenges of `category` from `source`"); `kind` travels with each task so
other kinds or more tasks can be added later without touching the rest. Per task, the admin sets: challenges required
(1-10), category (web / forense / cripto = `web` / `forensics` / `crypto`), origin (oficial / comunitario / ambos =
`author_id` NULL / not NULL / any), points (0-1000, 100 suggested) and the chest reward: `mystery` (80 % common /
20 % special, rolled by the server at claim time), `common` or `special` assured. Left out of the request, the server
applies the default three (web, forense, cripto; 1 challenge, 100 pts, mystery). Events created before get them by the
idempotent backfill in `schema.sql`. Tasks of an event cannot be edited once somebody has claimed.

**Temporary, bounded progress.** Everybody takes part automatically (no sign-up). `flags.Service` has a `SolveHook`
(set in `main.go` to `events.Service.RecordSolve`) called after a flag is accepted; a failing hook is only logged, so
the map and the flags never depend on events. `RecordSolve` writes to `event_task_progress` only for events that are
live now (`is_active`, start ≤ now < end; an event with no end lasts its Quito day, the calendar rule), one row per
challenge, for the first task that matches and still needs challenges, and never more rows than the task requires
(a challenge counts once per event; a solve before the event, outside its window or for a non-matching origin/category
adds nothing). The rows are deleted by `CleanupEnded` (every 5 min in the background and whenever progress is read) as
soon as the event ends or is switched off, and with the event or the user (FK cascade).

**Claims and points.** `GET /events/{id}/progress`, `POST /events/{id}/tasks/{idx}/claim`, `POST /events/{id}/claim-all`
(signed-in player). A claim only works while the event is live, needs the task completed, and writes a permanent row in
`event_task_claims` (UNIQUE event/user/task: no double claim) plus a chest in `user_chests` (`source='event'`, cost 0).
"Recoger todo" takes only the completed, unclaimed tasks. The response says if that claim completed the event
(`eventCompleted`). Points of the claims are added to the **ranking** (`ranking.go`) and to the **redeemable balance**
(`labs.redeemablePoints`, also `flags.Progress.TotalPoints`); redeeming a chest only adds to `user_chests.cost`, so the
balance drops and the ranking does not. Claims survive the event (and its deletion: `event_id` becomes NULL). The
Creador eligibility rule was left on challenge points only.

**Frontend.** `event-tasks.ts` (labels and form options), `use-event-progress.ts` (reads the server: on mount, every
20 s, on focus and on `ctf:progress`), `task-card.tsx` (prompt, "n/m retos" bar, "Ir al mapa", green check when
completed, the reward footer becomes a button "Reclamar: 100 ptos" when claimable, "reclamada ✔" afterwards),
`event-tasks-panel.tsx` ("RECOGER TODO (n)", off with nothing pending), `event-complete-overlay.tsx` (the animation of a
solved challenge: terminal "evento completado" with the points, then each chest the event gave, with the `cc-*` styles,
the celebration gate and reduced motion). The event bar is completed tasks / 3 (0, 33, 67, 100 %). The admin form got the
3-task section. `useCountUp` is now exported from the challenge overlay.

**Tests and checks.** Backend: `tasks_test.go`, `flags_test.go` (hook), `ranking_test.go`. jest 311/311 (new
`event-tasks.test.tsx`, more in `admin-events-tab.test.tsx`). Browser: `scripts/infra-tests/ui-10c.sh` — 27 ok, 0
fallaron. Swagger updated by merging the events part into `backend/docs` (a full `swag init` also rewrites unrelated
definitions because `flags` and `review` both define `SubmitResponse`). Evidence: `evidence/jest-10c.txt`,
`frontend-build-10c.txt`, `ui-10c.txt`, `ui-10c/`.

## Phase 10D — type scale of the "eventos" detail view

The `<main>` of /eventos runs under `zoom: 0.5` (Phase 9C), so a 16 px text read as 8 px. The global zoom is shared with other screens and was left alone; the `clamp()` sizes of the event view were raised instead (about 1.9x at the 1920 cap, floors 14-15 px):

- task card: description 1.55vw (max 32px), counter 1.35vw, "Ir al mapa" 1.55vw, reward label 1.55vw, chest/"reclamada" line 1.2vw, chest icon 3vw, check badge 3.6vw; footer is `min-h` (grows instead of clipping), more padding/gaps, description keeps room for the badge.
- console text 1.55vw, title bar and dots larger, shorter gap before "REQUISITOS".
- banner countdown 2.7vw; "TAREAS" and "PROGRESO" 2.7vw (still above the body text); percentage 2.1vw; progress bar thicker.
- "RECOGER TODO" 1.75vw with a taller button and a larger icon; error and empty-state text 1.35-1.45vw.

No logic changed. Files: `task-card.tsx`, `event-tasks-panel.tsx`, `event-console.tsx`, `event-progress-bar.tsx`, `event-detail-view.tsx`. Evidence: `evidence/jest-10d.txt` (311/311), `frontend-build-10d.txt`, `ui-10d.txt` (ui-10c.sh, 27 ok), screenshots in `evidence/ui-10d/`.

## Phase 11A — chest opening animations in /recompensas

"ABRIR" and "ABRIR TODOS" used to grant the reward silently (a line of text). They now play an opening, one per kind of chest, in a modular layer under `components/rewards/opening/`:

- `opening-types.ts` — `OpeningReward` (id, type, title, subtitle, image, color, note): what a chest gave, independent of the API; `OpeningProfile`: how a kind of chest opens.
- `opening-profiles.ts` — one entry per chest kind (colours, texts, charge time, particles, rings, rays, shake class). A new chest kind is one entry.
- `opening-rewards.tsx` — presenters by reward `type` (`extra-challenge` today; any other type uses a generic card and a label, so banners / avatars / nicknames / badges need no change to the animation) and `rewardFromOpenResult`, the only place that knows the labs response (the portrait and colour of the unlocked extra come from the same unlock list the map reads).
- `crate-opening-overlay.tsx` — the overlay: charge stage then reveal stage; a click during the charge skips it; a batch plays "caja 1 de N" with "saltar todo"; Esc closes; it holds a celebration slot like the other celebrations.
- `globals.css` — `co-*` keyframes, with the usual reduced-motion rules (account setting and OS).

**Common chest** (cyan, ≈2 s): the chest drops, shakes harder and harder while a "descifrando caja…" bar fills; then a flash, a 16-particle burst and the reward card pops in.
**Special chest** (gold, ≈3.2 s): three expanding rings while it charges, a violent shake that grows, "rompiendo el cifrado especial…"; the reveal adds a second wider ring of 30 particles, a rotating crown of rays behind the card and a light shine over its border.
**Reduced motion**: no charge stage; the dialog opens on the revealed reward and nothing moves.

`rewards-screen.tsx` keeps its logic (status/points, counters, redeem, notice text, inventory reload); it only collects the results of the opened chests and shows the overlay. No backend change.

Tests: `__tests__/components/crate-opening.test.tsx` (11). Browser: `scripts/infra-tests/ui-11a.sh` (+ `ui/ui_11a.py`, 13 ok). Evidence: `evidence/jest-11a.txt` (322/322), `frontend-build-11a.txt`, `ui-11a.txt`, `ui-11a/`.

## Phase 11B — inventory without burned-in cosmetics, unequip, neon outline, default avatar

- **Inventory** (`rewards/cosmetics-catalog.ts`, `rewards/inventory.ts`): the estandarte, the TOP 1 insignia and the Hacker avatar that were hardcoded for everyone are now `COSMETIC_POOL`, the pool of possible chest rewards (the opening animation already accepts any reward type). `buildInventory({ isCreator, ownedIds })` is what a player has: a new account has nothing but the default "Pantera" apodo (`DEFAULT_NICKNAMES`, not in the pool, never lost). The Creador badge (`CREATOR_BADGE`) is not in the pool either: it shows only while the player has the Creador status (300 points or 3 solved challenges), so whoever already earned it keeps it. `ownedIds` is empty until the chests/backend give cosmetics. RETOS EXTRAS is untouched.
- **Unequip**: nothing is equipped at the start; clicking the equipped item again unequips it (`toggleEquipped`), in the four categories. Estandartes are now buttons (`aria-pressed`).
- **Equipped indicator**: the green check (and its two svgs) is gone; the equipped asset gets a neon-green outline + glow around its own contour (`.inv-equipped`, slow pulse, static with "menos animaciones"), also on estandartes.
- **Default avatar** (`components/profile-avatar.tsx`): without an equipped avatar, Comunidad (posts, comments, featured users, moderators) and Ranking (podium, rows) show a neon-green circle with the initial of the name, like the header button; with `avatarUrl` they show that artwork. The old placeholder avatar images were removed. The podium lost its -11 px negative margin because the solid circle was clipped by the scroll wrapper.
- Tests: `inventory-cosmetics.test.tsx` (13), `creator-badge.test.tsx` updated; jest 335/335; browser `ui-11b.sh` 10 ok. Evidence: `jest-11b.txt`, `frontend-build-11b.txt`, `ui-11b.txt`, `ui-11b/`.

## Phase 11C — equipped cosmetics are saved by the backend

The equipped cosmetic lived in the component state and was lost on every reload. It is now stored per player.

- **Database** (`schema.sql`, idempotent): `user_cosmetics` (cosmetics obtained, filled by the chests later) and `user_equipped_cosmetics` (one row per player and category: banner, badge, avatar, nickname; unequipping deletes the row). Both `ON DELETE CASCADE` on the user.
- **Package `internal/cosmetics`**: the catalog is in code (ids shared with `frontend/.../cosmetics-catalog.ts`). `GET /api/cosmetics/me` → `{owned, equipped}`; `PUT /api/cosmetics/me/equipped {category, id|null}` equips or unequips (400 unknown id / wrong category, 403 not owned). Ownership = the default apodo (`nk-pantera`, always) + the Creador badge while the player has the status (injected from the same eligibility the upload form uses; admins have none) + the rows of `user_cosmetics`. A worn cosmetic that is no longer owned is not reported. `Service.Grant` is what a chest will call to give a cosmetic (idempotent; the Creador badge and Pantera cannot be granted).
- **Ranking**: `GET /api/ranking` rows now carry `avatar`, `banner`, `badge` and `apodo` (catalog ids, null when nothing is worn) so Ranking and Comunidad can draw the worn avatar (`avatarUrlFor(id)`) or the default green circle with the initial.
- **Frontend**: `api.cosmetics.get/equip`; `/recompensas` loads what the player owns and wears, equips at once, saves with the PUT and goes back (with the server's message) if it is refused; the inventory is built from the server's `owned` list.
- Swagger: the new paths/definitions and the new `ranking.Entry` fields were merged into `backend/docs` as pure additions (a full `swag init` still churns unrelated definitions).
- Tests: Go `cosmetics_test.go` (7) + `TestRankingExposesEquippedCosmetics`; jest `rewards-equipped.test.tsx` (6); jest 341/341; browser `ui-11c.sh` 11 ok (equip 3, reload, a new session, unequip, refusals). Evidence: `jest-11c.txt`, `go-test-11c.txt`, `frontend-build-11c.txt`, `ui-11c.txt`, `ui-11c/`.
- Not done yet: Comunidad's posts API does not return the author's avatar (its screen is still mock data), and the Ranking screen still draws `mockRanking`; both only need to map the ids above when they go live.

## Phase 11D — audit: ranking (monthly) vs redeemable balance

Audit of the two kinds of points; result and fixes:

- **Already correct**: the redeemable balance (`labs.redeemablePoints`, shown in /recompensas through `crateStatus.points`) = lifetime earnings (challenges + event rewards) − `SUM(user_chests.cost)`. Redeeming a chest only inserts a `user_chests` row with its cost; opening a chest costs nothing; the ranking never reads `user_chests`. The frontend only shows `status.points` in /recompensas and never reads the ranking; nothing else displays points from the other source.
- **Gap 1 — the ranking was not monthly**: it summed every point ever earned, although the screen reads "TOP X MENSUAL". `GET /ranking` now orders by `monthlyPoints` (points earned in the current month, Quito time; challenge solves + event-task rewards) and shows `totalPoints` (lifetime) beside it. `?period=all` gives the lifetime ranking, an unknown period is a 400. The redeemable balance stays lifetime on purpose (it does not reset each month).
- **Gap 2 — event-only players**: the old query joined on solved flags, so a player whose points came only from events was missing. Both earnings now go through one dated stream, so they rank.
- Frontend: `RankingEntry` type matches the API (it still declared an `email` the API never sent), `api.ranking.get(limit, period)`; the /ranking screen is still mock data (next phase).
- Tests: Go `TestRankingIsMonthlyAndSeparateFromTheRedeemableBalance`, `TestRankingListsAPlayerWithOnlyEventPointsThisMonth`, `TestRedeemableBalanceIsLifetimeEarningsMinusRedeemedChests`; jest `rewards-points.test.tsx` (2) + the api test updated; jest 344/344. Evidence: `jest-11d.txt`, `frontend-build-11d.txt`, `go-test-11d.txt`. Swagger: `/ranking` and `ranking.Entry` updated in `backend/docs` by merging only those blocks.
- Known limitation: a replay that improves an old solve (`points_awarded` rises) is credited to the month of the first solve, because `user_flags.submitted_at` is not rewritten.

## Phase 11E — /ranking connected to the real board and to the player's personalization

- **Burned-in values removed**: `mockRanking` (KREIGHNER, "PANTERA", `5000 Pts`), the fixed estandarte of every card (`/ranking/fondo-fila.png`, file deleted) and the always-printed apodo.
- **Real board** (`ranking/use-ranking.ts`, `ranking/ranking-model.ts`): `GET /ranking?period=month` (10 places), read when the screen opens, every 30 s, when the tab returns and on `PROGRESS_EVENT` (a solve / event reward). `buildRanking` orders by the points of the month (ties keep the server's order), numbers the places and resolves each player's worn ids to artwork/text: avatar → image or the green circle with the initial; estandarte → card background under a 40 % scrim, none = plain dark card; apodo → line under the nickname, none = nothing drawn. The signed-in player is always on the board while there is room (0 points if they have none this month). Places without a player stay as the dashed empty slots, in the podium and in the list; "TOP N MENSUAL" follows the real place (places 1-3, as in the design). Layout and styles untouched.
- **Shared personalization state** (`lib/cosmetics-store.ts`, zustand): what the player owns and wears. /recompensas now reads and edits this store (optimistic equip, PUT, rollback on refusal) and /ranking draws the signed-in player from it, so equipping or unequipping shows at once on /ranking after navigating (no reload, no new request needed) and is the same after a reload (the server saved it).
- Tests: `ranking.test.tsx` (8), `rewards-*` tests use the store; jest 352/352 (see `jest-11e.txt`); browser `ui-11e.sh` 9 ok (clean row with initial circle and real 100 points; equip in /recompensas → /ranking shows apodo + estandarte + avatar; ordered by points; reload keeps it; unequip cleans it). Evidence: `jest-11e.txt`, `frontend-build-11e.txt`, `ui-11e.txt`, `ui-11e/`.

## Phase 12A — /comunidad without burned-in data (real feed, publishing, badge, featured users, active admins)

- **Burned-in data removed**: `mockPosts` (Lorem ipsum, gold medal), `mockFeaturedUsers`, `mockModerators`, the sample reply, the `medalla`/share assets (`icono-compartir.svg` deleted). The feed now comes from `GET /api/community/posts/me` and shows an empty state ("Aún no hay publicaciones…") when there is none; the sidebar sections show their own empty text.
- **Create-post box** (`create-post-box.tsx`): PUBLICAR button (neon green, disabled while the text is invalid or while sending), live counter `n/1000` (turns red in the last 100), textarea `maxLength=1000`, minimum 10 characters. Image: PNG, JPG/JPEG or WEBP, max 2 MB, checked by MIME **and** extension before anything is sent; clear messages ("Formato no permitido: usa una imagen PNG, JPG o WEBP." / "La imagen supera el máximo de 2 MB."); preview with a remove button.
- **Server-side validation** (`community/extras.go`): `POST /community/posts/{id}/image` (multipart, author only) decides the type from the file's bytes (`http.DetectContentType`, never from the client's name/type), rejects other types and anything over 2 MB, stores it in `community_post_images`; `GET …/image` serves it with `nosniff` and a `default-src 'none'` CSP. Post content is now capped at 1000 characters server-side (was 8000); the title is optional and derived from the first line.
- **Reactions**: the share button is gone. 👌 is the existing like; 😒 and 😂 are persisted in the new `community_reactions` (`POST/DELETE /community/posts/{id}/reactions/{meh|laugh}`); counters and "mine" come from the API; optimistic, rolled back on failure.
- **Comments**: closed by default ("Comentarios (n)"), loaded on open from the real API, with an input (2–500 characters, counter) to answer; no burned-in replies.
- **Badge on the avatar**: posts/comments/sidebar rows carry the author's equipped `avatar` and `badge` ids (`models.AuthorRef` + `user_equipped_cosmetics`). `BadgeMark` draws only that badge (TOP 1 art or the Creador vector) and nothing when none is equipped; no avatar → the green circle with the initial.
- **USUARIOS DESTACADOS**: `GET /community/top-authors` — `COUNT(*) GROUP BY author` of `community_posts`, top 10, ties by the older first post (no stored counter needed; index `community_posts_author_idx` added). Shows `X post(s)`.
- **MODERADORES ACTIVOS** (title kept): `POST /community/presence` heartbeat (every 60 s from `useShellUser`, i.e. the screens that use the shell: eventos, ranking, recompensas, comunidad, ajustes) stores `user_presence.last_seen_at`; `GET /community/active-admins` lists users with `role='admin'` seen in the last 5 minutes. Role refinements (moderator / superAdmin / operationalAdmin) are pending: today everything with role `admin` counts.
- Swagger: new paths and the changed `community.*` / `models.AuthorRef` definitions merged into `backend/docs` as additions.
- Tests: Go `TestTopAuthorsActiveAdminsAndImages`, `TestExtraReactionsAreCountedPerUser` (all suites pass, `go-test-12a.txt`); jest `community.test.tsx` (12), 364/364 (`jest-12a.txt`); build OK (`frontend-build-12a.txt`); browser `ui-12a.sh` 14 ok (`ui-12a.txt`, `ui-12a/`).
- Known limits: pages outside the shell hook (e.g. the skill map) do not send the heartbeat; images live in Postgres (`bytea`, ≤ 2 MB) — move to MinIO if the volume grows; the feed loads the latest 50 posts (no pagination in the UI yet).

## Phase 12B — admin panel: instancias and auditoría tabs; legacy admin pages removed

- **Check before removing**: nothing referenced the legacy pages (`/users`, `/instances`, `/audit`) except their own `DashboardShell`; no link, test, middleware rule or doc depended on them. `DashboardShell` and its exclusive helpers (`labs-loading-overlay`, `labs-top-progress`, `lib/wheel-ui.store`) had no other importer.
- **Added to the panel** (`skill-tree/admin/`): `admin-instances-tab.tsx` (running labs from `GET /admin/instances`: lab, player, IP, expiry; "destruir" with confirmation → `DELETE /admin/instances/{id}`; refresh button + every 15 s; error and empty states) and `admin-audit-tab.tsx` (`GET /admin/audit`, latest 100: action, user, date, details; refresh; error and empty states). Tab order: instancias, auditoría, usuarios, eventos, retos, subir reto; the panel opens on instancias. Same look as the other tabs (`--st-*`).
- **Removed**: `app/(admin)/{users,instances,audit}/page.tsx`, `app/(admin)/layout.tsx`, `components/layout/*`, `lib/wheel-ui.store.ts`. The three URLs now answer 404. The generic shadcn primitives (`ui/table`, `badge`, `button`, `skeleton`) are no longer imported anywhere; left in place.
- Tests: `admin-ops-tabs.test.tsx` (9); jest 373/373 (`jest-12b.txt`); build OK (`frontend-build-12b.txt`); browser `ui-12b.sh` 7 ok (`ui-12b.txt`, `ui-12b/`).
- Still pending (not touched): the audit log only records template actions; the users tab has no error state; no role model beyond `user`/`admin`.

## Phase 12C — audit trail of everything users and admins do

- **Central recording** (`backend/internal/audit`): a middleware on the `/api` router writes one `audit_logs` row for every write request (POST / PUT / PATCH / DELETE) of a signed-in user, whatever the module, with `module` (retos, eventos, comunidad, recompensas, ajustes, admin), `actor_role` (the role at that moment, so admin actions can be told apart), the HTTP `status` and metadata (route, route ids and a short allow-list of harmless body fields such as `templateId`, `type`, `category`/`id`, `reduce_motion`, event `title`). Request bodies are never stored: a submitted flag, a password or a token cannot end up in the log. Unauthenticated requests (login) are not attributed. Refused attempts (403, e.g. a normal user on an admin route) are recorded too. Keep-alives (lab/KotH heartbeat, presence, token refresh, logout) are skipped.
- **How it learns the user**: `httpx.ActorSlot` (context) is filled by `auth.Required` through `httpx.ReportActor`; an unlisted route is still recorded under the module of its first path segment, so a new route is never silently missing.
- **Existing explicit entries** (`template.enable/disable/update/delete`, `community.delete`) keep their richer data (names) and now also carry role/module/status; the middleware skips those routes to avoid duplicates. `PATCH /admin/templates/{id}` is now logged for every change (previously only enable/disable).
- **API**: `GET /admin/audit?module=&role=&limit=` (limit 1–500, default 100); rows now include `nickname`, `actor_role`, `module`, `status`.
- **Panel** (`admin-audit-tab.tsx`, `audit-labels.ts`): module filter (todo / retos / eventos / comunidad / recompensas / ajustes / admin), "solo admins" toggle, plain-Spanish action labels, nickname, **admin actions with an amber side bar, tinted background and an ADMIN chip**, and a red "denegado" / "falló" chip for refused or failed requests.
- **Also fixed**: `schema.sql` used `chest_kind_enum` (Phase 10C) before creating it, so a brand-new database failed to apply the schema; the type is now created before its first use (idempotent).
- Tests: Go `audit_test.go` (3: module/role/status, secrets never stored, admin role + denied attempts, no attribution without login); jest `admin-ops-tabs.test.tsx` (12); full Go suite green (`go-test-12c.txt`), jest 375/375, build OK; browser `ui-12c.sh` 8 ok (`ui-12c.txt`, `ui-12c/`).
- Known limits: only writes are recorded (reads such as opening a page are not); WebSocket actions are not covered; the table grows without retention (a purge policy is still to be decided); the panel shows the latest 200 rows without pagination.

## Phase 12D — admin "usuarios" tab: error handling, no self switch-off, nickname

- **Errors** (`admin-users-tab.tsx`): a failed load shows the server's message with an "actualizar" button (it used to stay on the loading placeholders forever); a refused switch shows why and leaves the list unchanged; an empty list says "no hay usuarios.".
- **Own account**: the own row is marked "(tú)" and has no switch. The server refuses it too: `ToggleUser(actor, id)` answers 400 "No puedes desactivar tu propia cuenta" when they match (an admin who did would lock themselves out); the list the interface hides is not the only protection.
- **Admins**: switching another admin off asks for confirmation (`deactivateAdminText`); switching a normal user off or anyone on does not.
- **Nickname**: `GET /admin/users` now returns `nickname` (`admin.AdminUser`); the row shows it with the email below, or the email alone when there is none.
- Swagger: `/admin/users`, `/admin/users/{id}/toggle-active` and the audit changes of Phase 12C (`/admin/audit` parameters, `admin.AuditEntry`, `admin.AdminUser`) merged into `backend/docs`.
- Tests: Go `admin/users_test.go` (2); jest `admin-ops-tabs.test.tsx` (19 in total), jest 382/382 (`jest-12d.txt`); build OK; full Go suite green (`go-test-12d.txt`); browser `ui-12d.sh` 8 ok (`ui-12d.txt`, `ui-12d/`).
- Not covered: the last-admin case (another admin can still switch the only other admin off); roles beyond `user`/`admin` are the next step.
