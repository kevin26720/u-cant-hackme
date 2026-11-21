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
