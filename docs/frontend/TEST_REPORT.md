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
