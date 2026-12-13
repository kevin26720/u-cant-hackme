# Frontend test report

Evidence paths are relative to this folder (`evidence/…`). Environment: Docker Desktop on Windows 11.
Jest and `next build` run in a `node:22` container (`scripts/infra-tests/frontend-test.sh`). Browser
checks run in `mcr.microsoft.com/playwright/python:v1.49.0-noble` (headless Chromium, 1600×950), inside
the frontend container's network namespace, against the rebuilt image.

## 1. Phase 9B — "mis retos" and the settings page (2026-11-21)

What changed: `CHANGELOG.md`, Phase 9B. Backend: 9A, committed as 345a593 (no backend change in 9B).

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| JEST9B-01 | jest, whole suite. New: `my-challenges.test.tsx` (quota text, one row per state, "reto deshabilitado por un admin" and its explanation, rejected/failed "no cuenta", "borrar" only on published + disabled, confirm → delete → reload and parent told, cancel, full quota text, delete error shown, an admin sees the count "sin límite" and never "cupo lleno"); `reduce-motion.test.tsx` (account attribute and OS each enough, `localStorage` kept in step, `MotionProvider` sets/removes the attribute from the user and applies the stored value before `/auth/me`, `Typewriter` typed with a cursor by default, whole and without a cursor with the setting, reacting to a change on screen, SVG layer with 2 `animateMotion` lights → 0 with the setting while the edge stays, settings switch reads the account, saves, updates the store and `<html>`, keeps the old value and shows the error on failure, sidebar "ajustes" enabled); upload form with uploaded/max, 5/5 reason + "ver mis retos", no link for other refusals; API `mine` GET, `DELETE` with an encoded id, settings `PATCH` body; `crate-progress.test.tsx` (thresholds 200/500/900/1400/+600 as in `labs.earnedBoxes`, a new player needs 200 / 500 / 900 for bronze / silver / elite, spent crates push the goals further and credits bring them closer, the bar with the gain of an unsolved challenge, "listo para abrir", nothing when the status fails) | 199 + new, 0 failed | 230/230 (20 suites) | PASS | `evidence/jest-9b.txt` |
| BLD9B-01 | `next build` | succeeds, `/ajustes` listed | succeeds; `/ajustes` static, 4.34 kB | PASS | `evidence/frontend-build-9b.txt` |
| UI9B-01 | `scripts/infra-tests/ui-9b.sh` (new; throw-away player with, by SQL, the requirement, the forensics root solved, 5 own challenges, one disabled by an admin, one rejected and one failed review; all removed at the end): "mis retos" right of "subir reto"; 5/5; all 7 states listed; the disabled notice; 5 "borrar"; form at 5/5 with the reason and disabled fields; "ver mis retos" opens the list; deleting the disabled one → 4/5, 6 rows, `deleted_at` set; /mapa with the setting off has lights and blinking cursors; /ajustes from the sidebar, switch off → on, `<html data-reduce-motion>` and `GET /auth/me` true; /mapa with the setting on: 0 lights, 0 cursors; with the setting off, decorative CSS animations running (`cursor-blink`, `st-arrow-nudge`, from `document.getAnimations()`) and the splash taking 3.1 s; with it on, no CSS animation running (spinners left out) and the map up in 0.3 s; switched back off; the detail panel of the solved root shows the crate bar ("bronce listo para abrir | plata a 500 pts | élite a 900 pts" for 400 points); no page error | 21 | 21/21 | PASS | `evidence/ui-9b.txt`, `evidence/ui-9b/` |
| UI9B-02 | Earlier browser checks again on the new image: `ui-8e.sh` (admin upload form and actions), `ui-8f.sh`, `ui-8g.sh` (hints and writeup, typewritten panels), `ui-8h.sh` as `jugador2` | 19, 11, 17, 10 | 19/19, 11/11, 17/17, 10/10 | PASS | `evidence/ui-8e-rerun-9b.txt`, `evidence/ui-8f-rerun-9b.txt`, `evidence/ui-8g-rerun-9b.txt`, `evidence/ui-8h-rerun-9b.txt` |
| SVC9B-01 | `svc-checks.sh`, `check-orphans`, leftover e2e users / templates / reviews, `.env` values and instance flags in the evidence | 20, 0, none, none | 20/20, 0, none, none | PASS | — |

Screenshots (`evidence/ui-9b/`), each opened and checked by hand:
`1-comunidad-botones.png` (the two pills), `2-mis-retos.png` (5/5, every state, the disabled notice),
`3-subir-5de5.png` (reason and link, form disabled), `4-tras-borrar.png` (4/5), `5-mapa-normal.png`
(description being typed, cursors), `6-ajustes-apagado.png`, `7-ajustes-encendido.png` ("guardado."),
`8-mapa-menos-animaciones.png` (whole description, no cursor). Screenshots 5 and 8 also show the crate bar under "Recompensa".

Found on the way: an admin with community uploads would have seen "N/5" and "cupo lleno" in "mis retos" (the backend sends the limit to everybody; admins have none); the view now takes `isAdmin` and shows "N subidos (sin límite)". Tailwind's `animate-pulse`, `animate-ping` and `animate-bounce` (status dots, mascot, particles, landing cursors, skeletons) were outside the CSS block and now stop too. The first `docker build -q` of the frontend left no new image and printed no error;
the image was rebuilt without `-q` and its creation time checked before deploying. One jest test first
failed on the test itself: `MutationObserver` reports in a microtask, which a synchronous `act` does not
flush; it now uses `await act(async …)`.

Not probed: the node pulse (`st-node-pulse`) and the progress-bar fill were not seen running in the "off" run (this player's open nodes carry an image, which does not pulse, and the fill ends before the probe), so for them the "on" run only shows they are not running; the marquee is not on /mapa; the light pulses can only be counted (`animateMotion` elements), not seen moving in a
screenshot; the OS "reduce motion" in a real browser (covered by jest with a mocked `matchMedia`); the
landing page, the challenge map (`challenge-map`) and the canvas effects with the setting on (their check
moved to `prefersReducedMotion()` without other changes); small screens (Phase 9C); signing out and in as
another user in the same browser (the attribute follows `/auth/me`; the remembered value is replaced on
the first answer).

Rollback: image `zzzizzztemazziberzeguridad-frontend:pre-9b`. The backend (9A) keeps working with the
old frontend: the new endpoints are simply not called.

## 2. Phase 9C — scale of the screens outside "retos" (2026-11-21)

What changed: `CHANGELOG.md`, Phase 9C. The browser check reproduces the 50 % browser zoom the owner
approved as a viewport twice as large drawn at device scale factor 0.5, which is what the browser does.

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| UI9C-01 | Before the change: `scripts/infra-tests/ui-9c.sh` (new, read-only; signed in as `jugador2`, signed out for login and register) at 1920×1080, 1366×768 and the owner's reference (50 % zoom at 1920 and at 1366). Measures the title size, horizontal overflow, and header and sidebar size | baseline | page title 64 px at 1920 against 32 px at 50 % zoom (login 80 against 40); no overflow; header 72 px and sidebar 120 px on every screen | — | `evidence/ui-9c-before.txt`, `evidence/ui-9c/` (`before-*`) |
| UI9C-02 | After the change, at 1920×1080, 1600×900, 1366×768, 2560×1440 and 3840×2160: title size of every scaled screen, no horizontal overflow (page and `<main>`), header and sidebar unchanged on every signed-in screen, no page error | title about 32 px × width / 1920 (login 40 px × width / 1920); 20 checks | Ranking, eventos and recompensas: 23 / 27 / 32 / 43 / 64 px. Comunidad and ajustes: 16 / 21 / 32 / 43 / 64 px. Their title is a fixed size, so it shrinks with the factor; the vw screens' title has a 26 px floor. Login and register: 24 / 32 / 40 / 53 / 80 px. No overflow; header 72 px and sidebar 120 px everywhere; 20/20 | PASS | `evidence/ui-9c-after.txt`, `evidence/ui-9c/` (`after-*`) |
| UI9C-03 | Screenshots compared by eye with the 50 % reference, through contact sheets (one per size, 8 screens each) and the full-size screenshots where it mattered | 1920 like the reference; smaller below, larger above, same layout | 1920: ranking, eventos, comunidad, recompensas, login and register look like the reference (eventos' smallest labels are slightly smaller, from `vw` sizes without a ceiling). 1366 and 1600: same layout, smaller. 2560 and 3840: same layout, larger. Nothing cut off | PASS | `evidence/ui-9c-sheets/` |
| JEST9C-01 / BLD9C-01 | jest and `next build` | 230, succeeds | 230/230 (20 suites), succeeds | PASS | `evidence/jest-9c.txt`, `evidence/frontend-build-9c.txt` |
| UI9C-04 | `ui-9b.sh` again on the 9C image (the scaled /ajustes switch, "mis retos", the crate bar) | 21 | 21/21 | PASS | `evidence/ui-9b-rerun-9c.txt` |

Found on the way: CSS `zoom` and browser zoom treat `vw` differently. Under the browser's zoom a `vw` keeps
its share of the screen; under `zoom` it is scaled too. At 1920 this makes no difference, because the
`clamp()` maxima are calibrated for 1920. Below 1920, though, the screens built on `vw` shrink by
themselves while the fixed-size ones do not. That is why there are two factors (`ui-scale` and
`ui-scale-fixed`). The owner chose "todo proporcional" after seeing the 1366 screenshots, and asked about
1440p and 4K, which led to the factor above 1920.

Not probed:
- Firefox and Safari: the check uses Chromium; Firefox has supported `zoom` since version 126.
- Widths between the measured ones: the factor changes in steps.
- A real 4K monitor with operating-system scaling. At 150 % it reports 2560 px and at 200 % 1920 px, so
  it gets the factor of that width.
- The mobile layouts: factor 1, unchanged.
- /mapa, the header and the sidebar on 1440p and 4K: they are not scaled and keep their px size.

Rollback: image `zzzizzztemazziberzeguridad-frontend:pre-9c` (built afterwards from commit 7e56fd6, 9B, in a temporary
worktree: the image was not tagged before the first 9C rebuild).

## 3. Phase 10A — the "eventos" screen (2026-12-12)

What changed: `CHANGELOG.md`, Phase 10A. Environment as above, on the new repository
(`u-cant-hackme`, branch `kreighner-last-front-v1.2`); the browser check signs in as a throw-away player
(`e2e_ui10a`, created and removed through Logto and Postgres) and inserts three throw-away events (title
`[ui-10a] …`), also removed at the end.

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| JEST10A-01 | jest, whole suite. New: `quito-time.test.ts` (wall clock of Quito five hours behind UTC; the Quito day while UTC has turned over; Monday–Sunday week and the marked day; a week across a month and a year change; formats and countdowns; status upcoming / live / ended, with no end the Quito day; rows to events; placing on the week, clipped at both ends, other weeks left out); `events-screen.test.tsx` (starts empty with no example text; week of Quito and today; Saturday kept at 22:00 Quito; row template with and without events; real event on its banner and in the list; "bloqueado" / "finalizado"; event of another week; detail with real data, no invented tasks, disabled "RECOGER TODO", back to the calendar; count down to the start; load error) | 230 + new, 0 failed | 283/283 (26 suites) | PASS | `evidence/jest-10a.txt` |
| BLD10A-01 | `next build` | succeeds, `/eventos` listed | succeeds; `/eventos` static, 7.58 kB | PASS | `evidence/frontend-build-10a.txt` |
| UI10A-01 | Before the change, `scripts/infra-tests/ui-10a.sh` (new) against the old image at 1920×1080, 1366×768 and the owner's 50 % zoom | baseline | 491 / 324 / 1050 px between the last column and the bottom of `<main>`; "TITULO EVENTO", "Título evento" and "inicio - fin" on screen; 5 example banners with nothing loaded; today not matching Quito (fixed week of 12-10-2026) | — | `evidence/ui-10a/before-*` |
| UI10A-02 | After, same sizes, with no events and with the three temporary ones (live, upcoming, live with no end): columns down to the bottom (gap ≤ `<main>`'s padding and columns taller than half the viewport), no horizontal overflow, no example text, the marked day equals the Quito date (computed with `zoneinfo America/Guayaquil`), no page error; empty: 0 banners and only the calendar card; with events: 3 banners and 4 cards; the first event opens with its title, a real clock and "este evento todavía no tiene tareas" | 14 per size | 42/42; gap 6 px (12 under the 0.5 zoom: the padding of `<main>`); SÁB 12-12-2026 marked | PASS | `evidence/ui-10a.txt`, `evidence/ui-10a/` |

Screenshots (`evidence/ui-10a/`), each opened and checked by hand: `before-empty-1920-eventos.png` (the old
screen: example data, strip under the grid), `after-empty-1920-eventos.png` (empty, columns to the bottom,
message), `after-events-1920-eventos.png`, `after-events-1366-eventos.png` and `after-events-z50-1920-eventos.png`
(banners: live, "bloqueado", a one-day banner), `after-events-1366-detalle.png` (detail with the real clock).

Found on the way: with no events the grid rows were written `repeat(0, auto)`, which is invalid CSS; the first
browser run showed the columns and the message missing (jest had only covered the grid with events). `gridRows()`
fixes it and both cases are tested. The first browser check also showed that the admin account of the `.env` no
longer logged in (401, although it did earlier the same day), so the check uses its own throw-away player instead
of depending on that password.

Not probed: Firefox and Safari (Chromium only); sizes other than 1920, 1366 and the 50 % zoom; the mobile
layout; many events in one week (the scroll box keeps its previous behaviour; it was not exercised with more than
three); an event created or removed by an admin while the screen is open (the 60 s refresh is covered by logic,
not by a timed browser run); the midnight rollover in Quito (covered by jest through the clock, not by waiting).

Rollback: `git revert` of the Phase 10A commit; the previous image was not tagged (the stack was recreated
under the new project name), so it is rebuilt from the commit before it.

## 4. Phase 10B — "NUEVO EVENTO" and banners (2026-12-12)

| Check | Result | Evidence |
|---|---|---|
| jest (27 suites) | 296/296 | `evidence/jest-10b.txt` |
| jest quito-time / events-screen / admin-events-tab under UTC, Asia/Tokyo, America/Mexico_City, America/Guayaquil | 33/33 each | `JEST_TZ` |
| production build | OK, `/eventos` 8.16 kB | `evidence/frontend-build-10b.txt` |
| backend `go test ./internal/events/... ./internal/labs/...` | ok | `backend/internal/events/events_test.go` |
| browser (Playwright, zone Asia/Tokyo): picker, create through the form, stored dates/banner via API, Quito list, calendar banners, hero | 19 ok, 0 fallaron | `evidence/ui-10b.txt`, `evidence/ui-10b/` |

The script creates a throw-away admin player and `[ui-10b]` events and removes them at the end.

## 5. Phase 10C — event tasks (2026-12-13)

| Check | Result | Evidence |
|---|---|---|
| jest (28 suites) | 311/311 | `evidence/jest-10c.txt` |
| production build | OK, `/eventos` 9.48 kB | `evidence/frontend-build-10c.txt` |
| backend `go test ./internal/events/... ./internal/flags/... ./internal/ranking/... ./internal/labs/...` | ok (validation, rewards odds, origin/category matching, bounded progress, no counting outside the event, claim once, last claim completes the event, cleanup keeps claims, ranking with event points, failing hook does not break a flag) | `backend/internal/events/tasks_test.go` |
| browser (Playwright, zone Asia/Tokyo): form with 3 tasks, 3 cards, check, bar by thirds, claim one, double claim, RECOGER TODO, final animation (terminal + 3 chests), balance and ranking, redeem lowers only the balance, event end clears progress and keeps claims | 27 ok, 0 fallaron | `evidence/ui-10c.txt`, `evidence/ui-10c/` |

The script creates a throw-away admin, six `[ui-10c]` challenges and one `[ui-10c]` event and removes them at the end;
events that already exist are left alone.
