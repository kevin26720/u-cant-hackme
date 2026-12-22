# Frontend changelog

## Phase 40 — Reward catalog: review and cleanup

Review of the chest-reward work (catalog + server-side draw) before committing it; no dead code left behind.

- **Fixed:** `SeedCatalog` now switches off the rows that are no longer in `SeedItems` (a chest could keep giving an id that `Equip` refuses and the frontend cannot draw) and deletes the `extra_challenge` rows of the first version. `OpenCrate` reads the locked labs AFTER locking the user's row (two concurrent openings could pick the same extra and one got a 500 from `UNIQUE (user_id, template_id)`).
- **Removed:** `POST /labs/crates/open-all` (service, handler, audit rule, `api.labs.openAllCrates`, `CrateOpenAllResult`; the screen opens chest by chest to play each animation), `labs.SeedExtraChallenges` (rows nobody read: the draw uses the live lab list) and the `extra_challenge` value in the table's CHECK.
- **Renamed / comments:** `*-catalog-mock.ts` → `avatar-catalog.ts`, `badge-catalog.ts`, `banner-catalog.ts` (they are the real data; one comment said the opposite); comments on `is_active` now say there is no admin screen (SQL only).
- **Swagger:** `reward` field of `OpenCrateResponse`, `cosmetics.Reward` and the new summary of `POST /labs/crates/open` (edited by hand, like the earlier ones).
- **Tests:** Go `TestSeedCatalogSwitchesOffWhatTheCodeNoLongerHasAndDropsLegacyExtras`; jest `cosmetics-catalog-sync.test.ts` (4: same ids, categories, artwork paths and apodo texts in `catalog.go` and `COSMETIC_POOL`; every artwork exists). `frontend-test.sh` mounts `backend/internal/cosmetics` read-only for it.
- Verification: full Go suite OK, jest 661/661, `next build` OK; live stack: catalog 11 avatars / 12 badges / 11 banners / 15 apodos (no extra rows), chests give cosmetics and extra challenges, `open-all` answers 404, no chest → 400. Evidence: `go-test-40.txt`, `jest-40.txt`, `frontend-build-40.txt`.

## Phase 39 — Favicon con la cabeza de la pantera

- La pestaña usa la misma silueta que el encabezado (`public/logo-pantera-cabeza.png`), recortada y centrada: `src/app/icon.png` (64×64, fondo transparente), `src/app/favicon.ico` (16/32/48 px) y `src/app/apple-icon.png` (180×180 sobre #0C1222, porque iOS vuelve negra la transparencia). Next.js emite las etiquetas `<link rel="icon">` y `apple-touch-icon` con hash para la caché.
- Se eliminó `public/favicon.ico`, que era un archivo vacío de 1 byte y chocaba con el nuevo.
- Prueba nueva `__tests__/lib/favicon.test.ts` (5). `frontend-test.sh` admite `TSC=1` (solo `tsc --noEmit`).
- Verificación: jest 647/647, `next build` OK, iconos servidos con 200 (evidencia `jest-39.txt`, `frontend-build-39.txt`, `favicon-served-39.txt`, `favicon-preview-x4.png`). `tsc --noEmit` completo marca 5 errores previos, todos en archivos de `__tests__` ajenos a esta fase (el build los excluye).

## Phase 38 — terms and conditions checkbox on /register

- **Change (`(auth)/register/page.tsx`):** a required checkbox "Acepto los términos y condiciones de la plataforma" between the last field and the "Crear cuenta" button, with a link "Leer los términos" to `/documentation#terminos` (`TERMS_HREF`, new in `auth/legal-links.tsx`). The link opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), so what has been typed is not lost, and it sits outside the `<label>`, so clicking it never ticks or unticks the box. Neon focus ring like the other controls; `aria-required`, `aria-invalid` and `aria-describedby` on the error.
- **Validation:** submitting without the box is blocked in `handleSubmit` (after the existing nickname, reserved-domain and password checks, before any request): a visible `role="alert"` message "Debes aceptar los términos y condiciones para crear tu cuenta." under the box, the box gets the focus and a red outline; ticking it clears the error. The button is not disabled, so the reason is always shown. Nothing else changed: the request is the same `register(email, password, nickname)`, the backend still creates the account with the base role `user`.
- **Google / GitHub:** the same buttons sign in and register, and they leave for the provider, so a checkbox cannot apply. New `SocialTermsNotice` (`auth/social-auth.tsx`) under the buttons on `/register` and `/login`: "Al continuar con Google o GitHub aceptas los términos y condiciones de la plataforma." (link in a new tab). Informational only: buttons, links, redirects and the backend flow are untouched.
- **Limit:** the acceptance is enforced in the interface only; the backend does not store or require it (a direct API call can still register). Recording it (for example `terms_accepted_at` plus a required field in `POST /auth/register`) would be a backend change.
- **Tests:** `__tests__/components/register-terms.test.tsx` (8: unchecked labelled box right before the button, link target and no toggling, blocked submit with error and focus and no request, ticking clears it and the request is unchanged, Space key and re-blocking, other checks still first, the notice on `/register` and `/login`); the two existing register tests that submit now tick the box (and pick the recovery-code modal's checkbox, the last one). Jest 642/642, production build OK.
- **Browser check:** `scripts/infra-tests/ui-38.sh` + `ui/ui_38.py` at 1366, 1920 and 2560 px (no account is created: the form is only submitted without the box): order, label, link, blocked with error and focus and no request to `/api/auth/register`, error cleared by ticking, no overflow; the notice on `/register` and `/login`. Captures in `evidence/ui-38/`.

## Phase 37 — the left rail scrolls on short windows

- **Problem:** the rail's list had no scroll, so on short windows the entries at the bottom (AJUSTES and, for staff, ADMIN) were cut off and could not be reached.
- **Change:** in `AppSidebar` (`components/skill-tree/app-shell.tsx`) the `<nav>` gets `min-h-0 overflow-y-auto overflow-x-hidden` and the class `sidebar-scroll`; every entry gets `shrink-0`, so icons, text size and spacing stay as they were and the list scrolls instead of squeezing. `globals.css`: `.sidebar-scroll` has a thin 4 px scrollbar with a transparent track and a dark-blue thumb (`#3A4466`, neon on hover), and `scrollbar-width: thin` for Firefox. No horizontal scroll.
- **Unchanged:** navigation, the active mark (lime bar and `aria-current`), the Foro news badge, the chest and ticket badges, the ADMIN entry only for staff, and the look at 100 % on a tall window (no scrollbar appears when everything fits).
- **Tests:** `__tests__/components/sidebar-scroll.test.tsx` (4: scroll classes, every entry `shrink-0` including AJUSTES and ADMIN, no ADMIN for a player, active mark and Foro badge kept). Jest 634/634, production build OK.
- **Browser check:** `scripts/infra-tests/ui-37.sh` + `ui/ui_37.py`: at 1366 × 420 the list is 559 px tall in a 316 px area, scrolls vertically, has no horizontal scroll, AJUSTES is out of view before scrolling and fully visible after, all entries keep 70 px; at 1920 × 1080 nothing scrolls and AJUSTES is still last and marked. Captures in `evidence/ui-37/`.

## Phase 36 — /ajustes in two columns, bigger type, titles in sentence case

- **Problem:** the cards were stacked in one column capped at 1800 px, leaving a large empty area on the right; the type felt small and the card titles were lowercase.
- **Layout (new `components/settings/settings-ui.ts`, used by `settings-screen.tsx` and `security-section.tsx`):** one grid of two equal columns (`grid-cols-2 gap-8`, full width of the page, no cap), cards stretched to the same height in each row. Order: *Menos animaciones | Documentación y ayuda*, *Cambiar contraseña | Código de recuperación*, *Cuentas vinculadas | Soporte*. The two forms are paired; the documentation link and the support actions sit at the bottom of their cards (`mt-auto`), so paired cards align. Accounts that see a different set (a moderador sees the "managed by an administrator" notices, a Google/GitHub account has no password card) still fill the grid: when the number of cards is odd the last one takes the whole row (`[&>section:last-of-type:nth-of-type(odd)]:col-span-2`; `of-type` because the recovery-code modal is also a child).
- **Type scale:** titles 36 → 40 px, descriptions 28/26 → 30 px, notes and statuses 24 → 26 px, inputs 26 → 28 px (height 64 → 68), buttons 26 → 28 px, documentation link 28 → 30 px (design px, as the rest of the screen: the Phase 9C zoom still scales everything).
- **Sentence case:** titles "Menos animaciones", "Documentación y ayuda", "Cambiar contraseña", "Contraseña", "Código de recuperación", "Cuentas vinculadas", "Soporte" (no `lowercase` class); the feedback lines "Guardando…", "Guardado." and "Cuenta de X vinculada." start with a capital. Explanatory texts, labels, placeholders and the buttons (lowercase by design) keep their content.
- **Unchanged:** the "menos animaciones" switch and its persistence, the link to `/documentation`, the role rules (a moderador cannot change the password, does not link accounts, no recovery code for staff), the ticket history and the report button.
- **Tests:** `reduce-motion.test.tsx` looks the switch up as "Menos animaciones" and the status as "Guardado."; 3 new tests (titles with capital and no `lowercase` class, six cards in a two-column grid in the expected pairs with the documentation link and the report button inside, odd number of cards → last one spans the row). Jest 630/630, production build OK.
- **Browser check:** `scripts/infra-tests/ui-36.sh` + `ui/ui_36.py` at 1366, 1920 and 2560 px: six cards in pairs with the same top and height, equal column widths, the right column ends where the grid ends, no overflow, titles 40 px and text 30 px before the zoom, no page errors. Captures in `evidence/ui-36/`.

## Phase 35 — inaugural post in the landing's "Resumen de amenazas", with a POV tunnel scene (20 s loop)

- **Problem:** with no news loaded the section showed only the line "El feed esta tranquilo por ahora…"; the first version of the replacement (a small flat 2D strip) had no POV and no impact.
- **Card:** `components/landing/inaugural-post.tsx` (ES/EN): same green card as the news but taller (about 1080 × 399 px at 1920) and centred with `max-w-[1080px]`, so it keeps about 100 px of margin on each side of the section. Left: the phrase "U Can't Hack Me da inicio: laboratorios prácticos donde podrás aprender ciberseguridad." and the link to `/documentation`; right: a 2:1 stage (714 × 357 px). `cyber-news-widget.tsx` shows it first and keeps two news beside it; "VER TODO" and the rest of the landing are untouched.
- **Scene (2D canvas with perspective projection, no new dependency):** a pinhole camera flies down a curved tunnel of light (wireframe rings every 4 units, tapering into the mouth), banking into the bends like a snake, with a glowing track along the axis and light streaks whose length follows the speed. It passes **five nodes** with the app's own artwork (`nodo`, `ojo`, `candadoLLave`, `bandera`, `calavera`), each lighting up as it approaches and bursting as the camera goes through, accelerates and dives into the open mouth of the frontal panther (`public/pantera-frontal.svg`, the supplied vector; only `width`/`height` attributes were added to its root so canvas can draw it), which grows from a small figure at the end of the tunnel to filling the stage. Flash, a short tremor and then the canvas goes **black** until the next play.
- **Files:** `tunnel-geometry.ts` (world, nodes, projection; pure), `panther-timeline.ts` (script as a pure function of time: 8.2 s per play), `panther-draw.ts` (one frame on a canvas), `panther-scene.tsx` (the canvas component: images, sizing with `ResizeObserver` capped at 2× DPR, loop).
- **Timer (`lib/use-timed-loop.ts`):** first play after 600 ms, then one every 20 s chained with `setTimeout`; during a play `requestAnimationFrame` calls `onFrame(t)` and stops by itself at the end; nothing runs in the ~11.8 s of rest (8.2 s of play + 11.8 s of black = 20 s); plays are skipped while the tab is hidden. Cleanup: `clearTimeout`, `cancelAnimationFrame` and `ResizeObserver.disconnect` on unmount.
- **Reduced motion:** with the OS preference or the account setting "menos animaciones" the hook is disabled (no timer, no frames) and the scene is drawn once, still (panther at the end of the tunnel, nodes in place), never black. The stage is hidden below `md` (desktop focus).
- **Tests:** `__tests__/lib/panther-timeline.test.ts` (7: ≤ 5 nodes, 20 s period, black at both ends, camera forward and accelerating through the nodes in order, flash only at the impact, still picture, tunnel lands on the axis, perspective) and `__tests__/components/inaugural-post.test.tsx` (11, with a stand-in for the canvas context: first entry, order and two-news limit, error notice kept, black → play → black → play again 20 s later, five nodes passed in order, cancellation on unmount and nothing fires afterwards, hidden tab, reduced motion draws once with no timers or frames, card size classes and accessible label, English). Jest 627/627, production build OK; the browser check also measures the second play 19.9 s after the first.
- **Loop length:** 20 s per cycle (it was 30 s): the play itself is unchanged (0.5 s fade-in, 6.5 s of travel through the five nodes, impact at 7.0 s, flash, fade to black at 8.2 s), only the black rest was shortened from 21.8 s to 11.8 s.
- **Browser check:** `scripts/infra-tests/ui-35.sh` + `ui/ui_35.py` at 1920 px: card 1080 × 399 with 100 px side margins, stage inside, no overflow; canvas starts pure black, `data-passed` goes 0→5 in order, lit pixels during the play, pure black at the end and 4 s later; with `prefers-reduced-motion` the scene is drawn and stays. Captures of each moment in `evidence/ui-35/`.

## Phase 34 — login with e-mail or nickname

- **Problem:** the field says "Email o usuario" but the nickname lives only in the platform's database (`users.nickname`); Logto knows the account by e-mail, so a nickname was sent to Logto as a username and always rejected.
- **Backend (`internal/auth`):** `Service.LoginEmailFor` — an identifier with `@` goes through unchanged; anything else is looked up in `users` by `lower(nickname)` (the unique index `users_nickname_lower_key` already exists) and replaced by the account's e-mail before calling Logto. If no account has it, the typed value goes through and fails with the same generic 401 "Credenciales inválidas" (no user enumeration). Password check, suspended accounts, inactive accounts (`Authenticate`), staff-domain policy and the needs-nickname flow are untouched. The attempt limiter now counts per account whichever way it is named (typed identifier and resolved e-mail share the budget, case-insensitive). Swagger (`swagger.json`, `swagger.yaml`, `docs.go`) updated by hand: summary, description and the `identifier` field.
- **Frontend (`(auth)/login/page.tsx`):** the field was already `type="text"` with no e-mail check; added the placeholder "Correo electrónico o nickname", `maxLength` 254, `autoCapitalize="none"` and `spellCheck={false}`. Label, loading state ("Ingresando…" + disabled button) and 401 handling unchanged.
- **Tests:** Go `login_identifier_test.go` (e-mail, nickname, upper/lower case and spaces; inactive account by e-mail and nickname; wrong password / unknown e-mail / unknown nickname give the same 401; shared throttle → 429); jest +4 in `social-login.test.tsx` (nickname sent as typed, e-mail, placeholder, 401 keeps the user on /login). Jest 610/610, build OK, full Go suite OK.
- **Real-stack check:** `scripts/infra-tests/ui-34.sh` (throw-away player, Logto + backend): login with e-mail, with the nickname in other case, wrong password and unknown nickname (same 401): 4 ok.

## Phase 33 — the Foro has no comments

- **Problem:** the Foro (only admins publish official posts; challenge posts are automatic) still carried the comment machinery of the old Comunidad: a
  "Comentarios (n)" toggle, the list, a textbox with a counter and an ENVIAR button on every card.
- **Change:** removed the `Comments` component and the `loadComments` / `onComment` props from `post-feed-card.tsx`, `loadComments` / `comment` from
  `use-community.ts` and `community-screen.tsx`, `PostComment`, `toComment`, `commentsCount` and `MAX/MIN_COMMENT_CHARS` from `community-model.ts`,
  `addComment` and `postForMe` from `lib/api.ts`, `CommunityComment`, `comments` and `commentsCount` from `lib/types.ts`; wording in `lib/roles.ts` and doc comments updated.
- **Unchanged:** reactions (like, meh, laugh, with their rollback), official-post permissions (admins only), the right sidebar (top creators and active admins),
  the news "!" indicator, the audit label `comunidad.comment` (old entries may exist).
- **Backend:** untouched. `POST /forum/posts/:id/comments` and the stored comments still exist on the server; the frontend simply no longer calls them.
- **Tests:** mocks without `postForMe` / `addComment` in `community.test.tsx` and `forum.test.tsx`; new block "Foro — no comments" (3 tests: no toggle, list,
  textbox or ENVIAR on official, automatic and plain cards even if the API sends legacy comments; reacting still works; the model and the API client no longer
  know about comments). Jest 606/606, production build OK.
- **Browser check:** `scripts/infra-tests/ui-33.sh` + `ui/ui_33.py`: no toggle, textbox, ENVIAR or the word "comentario" on `/foro`; the like toggles and undoes. Capture in `evidence/ui-33/`.

## Phase 32 — more air around the 1st place of the ranking podium

- **Problem:** with the frame's numbers the 1st place was squeezed: its 48 px name ran into the top of the 194 px medal (the name line box overlapped it by
  about 17 % of the column's width at 1366–1920 px), the avatar sat close to the step, and the medals (which hang 34 units below the steps) touched the first row.
- **Change (only `components/ranking/ranking-podium.tsx`):** for the 1st place the step goes from 227 to 270 units, the name offset from 18 to 22 and the gap
  between avatar and step from 14 to 30 (new `avatarGap` in `PLACES`, 14 for 2nd and 3rd as before); the podium's bottom margin goes from 33 to 55 so the
  medals no longer touch the list. Same units (`cq`) as the rest, so everything scales together; bottoms stay aligned (`items-end`).
- **Unchanged:** ranking data, logic, the lower rows' content and styles, and the 2nd and 3rd columns.
- **Browser check:** `scripts/infra-tests/ui-32.sh` + `ui/ui_32.py` at 1366, 1920, 2560 and 3840 px: avatar-step 6.1 % of the column (2nd place 2.8 %), name-medal
  gap 5.6 % (was −17.3 % at 1920), 13–26 px between medals and the list, the three steps end on the same line, nothing clipped, no horizontal overflow. Before/after
  captures in `evidence/ui-32/`. Jest 565/565.

## Phase 31 — two levels of description for every challenge

- **Why:** beginners (no Hack The Box background) did not know where to start: the one-line descriptions were too short and some of them named the
  technique ("…un login que concatena la entrada en la consulta"). Each of the 52 official challenges now has two texts, written once and never mixed.
- **Short description (`SkillNode.description`, in `skill-tree/data.ts`):** ONE paragraph (≤ 200 characters) that sums up what the challenge offers and
  its general focus. It is what the terminal of the side panel types when a node is clicked on the map (`skill-node-detail-panel.tsx`, unchanged). The
  52 strings were rewritten in place.
- **Introduction (`SkillNode.introDescription`, new, from `skill-tree/challenge-intros.ts`):** shown in the "mission briefing" of the challenge view
  (`challenge-detail-view.tsx`: `node.introDescription ?? node.description`, `whitespace-pre-line`, typed at 8 ms/char). Three short paragraphs:
  1. *context* — the idea behind the topic, for someone who has never done a CTF;
  2. *objective* — what has to be achieved ("Tu meta es…"), not how;
  3. *where to start* — by delivery mode: download the files and read them calmly, or start the lab, connect over the VPN and explore it as a normal user.
  The catalog is keyed by the lab's `templateSlug` (the same key that links a node to its lab), so `arrange()` in `data.ts` attaches it with one line.
  Community challenges have no entry: the view falls back to their own description.
- **Anti-spoiler rule:** no hints, payloads, commands, tools, exact paths, flag format or the name of the technique beyond what the node title already says.
  `__tests__/lib/challenge-intros.test.ts` enforces it with a list of forbidden fragments (CTF{, backticks, `../`, `sudo`, `curl`, `wireshark`, `sqlmap`,
  `/etc/`, `robots.txt`…), plus: 52 official challenges with both texts and no orphan catalog entry, short = one paragraph in sentence case, intro = three
  paragraphs with an objective and the delivery-specific closing line, and the two texts of a challenge are different.
- **Unchanged:** flag validation, VPN, hints, solution, roles and every existing test (no fixture depended on the old text).
- **Note:** the texts follow what each lab really is (its template in `lab_templates`), not only its node title; a few nodes were assigned to labs that
  differ from their title (e.g. *Correlación de eventos* → `forensic-file-analysis`), and there the text describes the lab.
- **Tests:** +9 (`challenge-intros.test.ts`). Jest 565/565, build OK. Browser check `ui-31.sh` + `ui/ui_31.py`: on the root challenge of each branch the side
  terminal shows only the short paragraph, and "Intentar" opens a briefing with the three paragraphs; screenshots in `evidence/ui-31/`.

## Phase 30 — Términos, Privacidad and Ayuda connected to `/documentation`

- **The three links** of `/login`, `/register` and the auth footer (`auth-legal-footer.tsx`) used to answer with a toast ("aún no está conectado" /
  "página aún no disponible"). They are now plain links to `/documentation#terminos`, `#privacidad` and `#ayuda`. No modal: a second copy of the text
  would have to be kept in sync with the page, and the guide already has the index, the "Volver" button and the anchors. The toasts and their
  `comingSoon` helpers are gone (only the commented-out SSO block keeps its own `toast.info`).
- **New shared piece:** `components/auth/legal-links.tsx` (`LegalLinks`, `LEGAL_LINKS`): each screen passes its own classes, so the white form panels and
  the dark footer look as they did.
- **New sections** (`components/documentation/doc-legal-sections.tsx`, also in the side index as 10–12), written for an internal university CTF range
  (EPN, private server) and limited to what the platform does:
  - *Términos de uso:* educational and internal use, scope limited to the labs and IPs assigned, prohibited conduct (attacking the platform or other
    players, traffic outside the assigned labs, resource abuse and multiple accounts, spreading flags of running events, malicious community
    challenges), conduct and the `@uchm.com` reserved domain, sanctions (suspension or deletion, VPN revocation, notice to the academic authorities).
  - *Privacidad y datos:* Logto as the identity service on the same server, no mail sent (hence the one-time recovery code), what is stored (account,
    progress, session, settings and support data), Google / GitHub (verified e-mail and account id only, scopes `read:user user:email` / `openid email
    profile`; a password account is never linked automatically), and traceability (audit log, active VPN sessions, access reports).
  - *Ayuda y soporte:* link to the guide, the VPN steps in short, recovery with the code, help when the code is lost, the e-mail-dispute report
    ("Contacta a soporte" of the login notice), the "reportar" links and the ticket history, and a button to `/forgot-password`.
- **Shared helpers:** `doc-ui.tsx` (`Section`, `Panel`, `SubTitle`, `Bullets`, `Strong`) moved out of `doc-sections.tsx` so both section files use them.
- **Note:** these texts describe the current behaviour of the platform; if the institution has its own regulations or data policy, they prevail and the
  text should be reviewed by whoever is responsible for it.
- **Tests:** `documentation.test.tsx` +7 (login, register and the footer link each entry to its section and show no notice; the three anchors and their
  index entries; content of each section). Jest 556/556, build OK. Browser check `ui-30.sh` + `ui/ui_30.py`: from `/login` and `/register` each link lands on
  its section in view, no toast, "Volver" returns to the form; evidence in `evidence/ui-30/`.

## Phase 29 — Google and GitHub quick access also on `/register`

- **What the player sees:** at the end of the `/register` form, the same "ó" separator as the login and the **Google** and **GitHub** buttons side
  by side (a two-column grid, equal width, 24 px gap). The manual form fields, their order and the look of the page are untouched.
- **Reuse, no copies:** new `components/auth/social-auth.tsx` holds what both screens share: `SOCIAL_BUTTON_CLASS` (the look), `useSocialProviders()`
  (which providers have credentials on the backend; the others are drawn disabled, "Cargando…" while the list loads, all disabled if it fails),
  `AuthSeparator` and `SocialAuthButtons` (`columns` 1 = stacked as in the login, 2 = the register row). `/login` now uses them and keeps its
  behaviour, test ids and the commented-out SSO block.
- **Flow and security unchanged:** each button is a plain link to `/api/auth/<provider>/start?redirect=…` (the route handlers sanitize `redirect`;
  `/register` reads `?redirect=` through the same `sanitizeRedirect`, default `/mapa`). The backend still refuses the reserved `@uchm.com` domain in
  public and provider sign-ups, still gives federated accounts the base role `user`, and every failed round trip still comes back through
  `/login?error=<code>`, so the "an account with this e-mail already exists" notice with the support report (anti pre-hijacking) lives only on the
  login and was not duplicated. Nothing in the backend changed.
- **Layout:** `min-w-0` on the buttons and `shrink-0` on the icons keep the row inside the form column; the dead, `hidden` separator that `/register`
  carried was removed.
- **Tests:** `social-login.test.tsx` +4 (separator and two-column grid with both links, local-only `redirect`, disabled states, manual fields still
  there). Jest 549/549, build OK.
- **Browser check:** `scripts/infra-tests/ui-29.sh` + `ui/ui_29.py` at 1366, 1920, 2560 and 3840 px: both buttons on one row, same width (209 / 294 /
  391 / 587 px), gap > 0, inside the form column, below the separator, no horizontal overflow or clipped text; `/login` still stacks them. Evidence in
  `evidence/ui-29/`.

## Phase 28 — user guide: `/documentation` (Nielsen heuristic #10)

- **Route:** `/documentation` (kept as requested; the other routes are Spanish nouns, but a second alias would only duplicate the page). Public like the
  landing (`middleware.ts` `publicPaths`): it can be read before signing up, needs no session and calls no API. Roles, protected routes, auth and VPN
  logic are untouched.
- **Accesses:** landing nav and footer (`navDocs` in `landing/content.ts`, ES/EN) and a card "documentación y ayuda" in **Ajustes**, right under the
  first setting so it is not buried under password and linked accounts. Inside the guide, "Volver" goes back (landing when there is no history) and
  "Ir a Ajustes" leads to the support section.
- **Structure (`components/documentation/`):** `documentation-screen.tsx` (header, sticky index with scroll-spy, `ModuleTitle` "DOCUMENTACIÓN Y AYUDA",
  compact index on small windows), `doc-sections.tsx` (the prose), `doc-data.ts` (index + the three categories, colours from `BRANCH_INFO`),
  `doc-previews.tsx` (pictures built with the app's own pieces). Page: `app/documentation/page.tsx`.
- **Sections (index anchors):** ciberseguridad, laboratorios y CTF, forense/cripto/web (what each is + skills), el mapa de retos, gamificación (puntos,
  ranking, cofres, encuestas, tutoriales), eventos, conexión OpenVPN (TCP), foro, soporte y tickets. Nothing about infrastructure beyond what the frontend
  already says (OpenVPN over TCP, `.ovpn` profile, ONLINE/OFFLINE indicator).
- **Real app resources:** `SkillNodeView` (map example with resolved/available/almost/locked nodes and the category artwork), `EventBanner` with the
  banners of `EVENT_BANNERS` in its live/blocked/ended looks, `VpnStatusIndicator` in both states, `COSMETIC_POOL` badge, chest and medal images from `public/`.
- **Tests:** new `__tests__/components/documentation.test.tsx` (11: sections and index anchors, Volver, categories, VPN, foro/tickets, map and banners,
  sentence case, landing nav/footer in both languages, Ajustes link); `middleware.test.ts` allows `/documentation` without a session. Jest 545/545, build OK.
- **Browser check:** `scripts/infra-tests/ui-28.sh` + `ui/ui_28.py` (title, 9 sections, no horizontal overflow, images loaded, every index link lands on its
  section at 1366/1920/2560; landing → guide; Ajustes → guide → Volver). Evidence in `evidence/ui-28/`.

## Phase 27 — the admin account moves to the reserved @uchm.com domain

- **Data (not code):** the only admin (`AdminErick`) had `admin@ops.range`; its address is now `adminErick@uchm.com` in the database
  and in its Logto identity (primaryEmail), like the moderador (`modErick@uchm.com`). Same account, id and Logto id: nothing else changed.
  Its Logto username (`admin_ops_range`) was left as it was.
- **Config:** `ADMIN_EMAIL=adminErick@uchm.com` in the local `.env`, as the default in `docker-compose.yml` and in `.env.example`; the e2e/infra scripts
  and their fixtures that logged in as `admin@ops.range` use the new address.
- **Rule in code (`auth/bootstrap.go`):** `BootstrapAdmin` refuses an `ADMIN_EMAIL` outside `@uchm.com` (error in the log, nothing is created or promoted),
  so the only code path that makes a staff account keeps them in the reserved domain; public registration and provider sign-ups already refuse that
  domain (Phase 13D), so nobody else can take it. Moderadores and admins are still created by an admin by hand (database + Logto).
- Tests: `TestBootstrapRefusesAnAdminOutsideTheStaffDomain` (new) and the existing bootstrap test now uses an `@uchm.com` address. Go suite OK
  (`go-test-27.txt`), jest OK (`jest-27.txt`).

## Phase 26 — every Admin warning uses `ConfirmDialog`

- **Migrated** the three remaining native `window.confirm` of the Admin module to the Phase 25 modal: Usuarios → desactivar una cuenta de personal
  (moderador/administrador), Instancias → destruir, Retos → eliminar. Same texts as before (title + body, sentence case), buttons Cancelar +
  Desactivar / Destruir / Eliminar, spinner and disabled buttons while the action runs, the action runs from the modal's confirm button.
  No `window.confirm` is left in `src`.
- **Fix:** the delete-challenge warning had "los Jugadores" with a capital in the middle of the sentence (an over-eager capitalisation of Phase 22);
  it reads "los jugadores" again.
- Tests: `admin-ops-tabs.test.tsx` drives the three modals (no native confirm, cancel does nothing, confirm acts). jest 526/526, build OK;
  evidence `jest-26.txt`, `frontend-build-26.txt`.

## Phase 25 — own warning modal to delete a user (Admin → Usuarios)

- **Change:** "eliminar" no longer calls `window.confirm`. It opens `ConfirmDialog` (new, `components/ui/confirm-dialog.tsx`): dark panel, red accent,
  `role="alertdialog"`, Cancel focused by default (an accidental Enter never deletes), Escape / click outside cancel. The same warning is kept:
  "¿Eliminar a {nombre}?" + "Se borran su cuenta y TODA su actividad (retos, notas, comunidad, tickets, recompensas). No se puede deshacer.
  Quedará constancia en Auditoría."
- **Busy state:** while the request runs both buttons are disabled, "Eliminar" shows a spinner and the handler ignores a second call, so the
  deletion cannot be sent twice; on success the modal closes and the list is reloaded (an error is shown in the tab as before).
- **Unchanged:** `handleDelete`, the API call, the audit entry (server side), who can be deleted (only `user`, never yourself) and the roles of the tab.
  Switching a staff account off still asks with `window.confirm` (not part of this change).
- Tests: the delete tests of `password-recovery.test.tsx` now drive the modal (no native confirm, busy state, cancel/Escape). jest 525/525, build OK;
  evidence `jest-25.txt`, `frontend-build-25.txt`.

## Phase 24 — /mapa: more room between nodes, two-line labels

- **Cause:** the traced layout was spread only 1.07× (Phase 9-era `MAP_SPREAD`) and labels hang under each disc (150 px wide, one line, ellipsis),
  so 15 of the 52 nodes touched a neighbour's label or disc (long titles, dense branches).
- **Spacing (`skill-tree/data.ts`):** `MAP_SPREAD` became `MAP_SPREAD_X = 1.5` and `MAP_SPREAD_Y = 1.3`. Nodes, canvas size, trunk point and the traced
  connectors (`skill-tree-svg-layer.tsx`, same factors per axis) move together, so every edge still joins its nodes. Node sizes and `viewBox`-free
  canvas are unchanged apart from the larger CANVAS_WIDTH/HEIGHT; the pan-zoom fit adapts by itself. Picked by measuring all 52 nodes (disc + 2-line label):
  the smallest area with no touching pair.
- **Labels (`skill-node.tsx`):** `max-w-[150px]`, wrap to at most two balanced lines (`line-clamp-2 text-balance break-words`) instead of one truncated line;
  the full title stays in the tooltip.
- Check: `ui-24.sh` (1366/1920/3840): 0 overlaps between discs/labels, no label over 2 lines or overflowing, every connector end consistent with its node
  (gap identical to the traced one). jest 525/525, build OK; evidence `ui-24/`, `jest-24.txt`, `frontend-build-24.txt`.

## Phase 23 — replaying challenges with a static flag (forensics, crypto)

- **Cause:** `flags.Submit` answered "Flag already submitted" (400) whenever a repeated submission did not improve the score. That is right
  for a dynamic flag (web: a new flag per container), but a static flag never changes, so a player could not replay a forensics/crypto
  challenge: download challenges have no "start" to clear the hints opened on the first attempt, so the same flag always paid less than or
  the same as before and was refused.
- **Fix (backend, `internal/flags/flags.go`):** for templates with `flag_mode` static the same flag is accepted again: if it improves the
  score only the improvement is paid (and the chest at full points, once); otherwise it answers "Correct flag!" with 0 points, no chest, and
  the live event tasks still count it (once per event). On a download challenge solved below its full points the hints of the earlier attempt
  are cleared when the flag is resent, so the replay can reach the full points. Dynamic flags keep the 400.
- Tests: `TestStaticFlagReplayReachesFullPoints` (new), `TestSubmitFlow` and `TestReplayPaysOnlyTheImprovementAndOneChest` updated. Go suite OK
  (`go-test-23.txt`). The frontend already shows "sin puntos nuevos" for a 0-point solve, so it needed no change.

## Phase 22 — sentence case in explanatory texts

- **Cause:** explanatory texts (messages, empty states, errors, notes, tutorial bodies, survey/ticket/settings copy) were written in
  lowercase, and many `<p>` carried Tailwind `lowercase`, which forces lowercase on screen.
- **Fix:** each sentence now starts with a capital (strings and JSX text; wording unchanged) and `lowercase` was removed from the
  paragraph/message elements that hold them (wrappers whose buttons stay lowercase keep the class on the button).
  Headings, labels, buttons, tabs, chips, placeholders and the audit-action labels keep the platform's lowercase style.
- **Rule from now on:** new UI sentences use sentence case (saved in the project memory).
- Tests that looked texts up by their old lowercase were updated. Checks: jest 525/525, build OK, `ui-21.sh` (tutorials) 6 ok at 1366/1920; evidence `jest-22.txt`, `frontend-build-22.txt`, `ui-22/`.

## Phase 21 — usability tutorials (short consecutive modals)

- **Topics (content only in `lib/tutorials.ts`):** `retos` (4 steps), `eventos` (3), `ranking` (2), `puntos` (2), `usoPuntos` (3), `foro` (3). No admin topic.
- **Component:** `components/tutorial/tutorial-help.tsx` → `<TutorialHelp topics=[…]>`: a "?" button next to the module title plus the modal
  (portal on `body`, `role="dialog"`, progress "n/N", back/next, Escape = skip). It opens by itself only for topics not seen yet; the "?" reopens all.
- **Control:** "saltar" (and Escape/click outside) silences it for the browser session (`sessionStorage`); "no mostrar de nuevo" or finishing
  ("¡entendido!") remembers it per account (`localStorage` `tutorial:<userId>:<topic>`).
- **Where:** /mapa → retos · /eventos → eventos · /ranking → ranking + puntos (chained) · /recompensas → usoPuntos · /foro → foro.
- `.tutorial-help` in globals.css keeps the "?" 28 px on screen at every size (×`--map-scale`, `--ui-scale` zoom cancelled).
- Checks: jest 525/525 (`tutorial-help.test.tsx`, 6 new), build OK, `ui-21.sh` 21 ok (4 sizes × 5 modules); evidence `ui-21/`, `jest-21.txt`, `frontend-build-21.txt`.

## Phase 20 — one main title for every module (the one of /mapa)

- **Reference:** the title of RETOS ("RETOS DISPONIBLES"): 30 px, bold, uppercase, `tracking-[0.04em]`, `leading-none`,
  neon green `#9BE801` with a soft glow (`0 0 14px` at 35 %), times `--map-scale` on 1440p+ monitors (40 px at 2560,
  50 px at 3440, 60 px at 4K — Phase 16).
- **Before:** the other modules each repeated `text-[clamp(26px,3.33vw,64px)]` + Mono bold + a blue drop shadow
  (`0 4px 4px #0147AD`) under the Phase 9C `zoom`, so they were 22.7 px at 1366, 32 at 1920, 42.7 at 2560, with a
  different shadow.
- **Now:** a shared component `components/ui/module-title.tsx` (`<ModuleTitle>`, `as` for another heading level) and
  the CSS class `.module-title` (globals.css, "MODULE TITLE"). Under `.ui-scale` the size is divided by that screen's
  zoom (`calc(30px * var(--map-scale) / var(--ui-scale))`), the glow is in `em`, so the title measures the same on
  screen in every module. Used by /mapa (its own `h1`, same look), /eventos, /ranking, /foro, /recompensas (and its
  "INVENTARIO" heading), /ajustes and "Reportes de acceso". Unused local styles/imports of those titles removed.
- Check: `ui-20.sh` (6 modules × 6 sizes, 1366…3840: same size, colour and spacing as /mapa, no overflow); evidence
  `ui-20/`, `jest-20.txt`, `frontend-build-20.txt`.

## Phase 19 — legibility of /recompensas at 100 % browser zoom

- **Cause:** the `<main>` of /recompensas runs under `zoom: 0.5` (Phase 9C) and its texts were the Figma artboard sizes
  (`clamp(11px,1.25vw,24px)` for names and the points, `clamp(15px,1.875vw,36px)` for the section titles), i.e. 8.5 px
  (points, names) and 10 px (section titles) on screen at 1366 wide, 12 / 18 px at 1920 (measured in the browser).
- **Points:** `TEXT_POINTS` = `clamp(40px,2.5vw,56px)`, the biggest text after the page title: 20 px on screen at 1366,
  24 px at 1920, 37 px at 2560 (was 8.5 / 12 / 16 px).
- **Section titles** (RETOS EXTRAS, ESTANDARTES, INSIGNIAS, AVATAR, APODOS): `TEXT_36` = `clamp(36px,2.3vw,50px)` — 18 px at
  1366 / 22 px at 1920 / 33 px at 2560.
- **Names of the cosmetics:** `TEXT_24` = `clamp(26px,1.75vw,34px)` — 13 px / 17 px / 23 px; the name of an extra challenge
  wraps to two lines (`line-clamp-2`) instead of being cut with an ellipsis; its category caption has its own
  `TEXT_CAPTION` (11 px at 1366, 13 at 1920). The apodo slots are taller (`clamp(64px,4.8vw,100px)`) so the bigger
  label fits. Lootbox buttons (ABRIR / ABRIR TODOS / CANJEAR) were 5.5 px: `clamp(24px,1.45vw,30px)`, height
  `clamp(52px,3.1vw,68px)` (12 px at 1366, 14 at 1920).
- Logic untouched (chests, balance, equip / unequip, empty slots, roles). Check: `ui-19.sh` (6 sizes, 1366…3840: no cut
  name, no overflow, minimum sizes). Evidence: `ui-19/`, `jest-19.txt`, `frontend-build-19.txt`.
- Files: `rewards-data.ts`, `rewards-screen.tsx`, `inventory-items.tsx`, `lootbox-card.tsx`.

## Phase 18 — /foro: full width and the same title as the other modules

- **Cause of the empty sides:** the Foro's content sat in `mx-auto max-w-[2000px]` inside a `<main>` that runs under
  the Phase 9C `zoom` (0.5 on desktop). The 2000 px cap is in zoomed units, so it was only 1000 px on screen: about
  270 px of empty space on each side at 1366 wide, 400 at 1920, 860 at 4K (measured; the columns were 43 % and 13 % of the
  width). The feed also took 75 % and the panel 23 %.
- **Cause of the different title:** the Foro used `ui-scale-fixed` (zoom 0.36 at 1366, 0.4 at 1536) instead of the
  `ui-scale` of eventos / ranking / recompensas, so the same `clamp(26px,3.33vw,64px)` came out as 16 px at 1366 (22.7 px
  elsewhere), and the title was pushed in by the centring (left 387 px instead of 130).
- **Fix:** `community-screen.tsx` — `ui-scale` and no max-width / centring, same side padding as /eventos; columns
  `2fr / 1fr` (65 % / 32 %); the title is now identical to the one of /eventos (same size, left and top at every
  width). `community-data.ts` — every length is 0.75 of the artboard's share and fonts never go below 12 px on screen
  (they were capped at 1.15× the design size, i.e. 6–14 px on screen, while the boxes grew freely: the right panel's
  notes were 6–8 px); muted grey #686B76 → #959BAD.
- Check: `ui-18.sh` (11 ok: width filled, title like /eventos at 1366…3840) — the side gaps are 10–54 px.
  Evidence: `ui-18/`, `ui-18-before/`, `jest-18.txt`, `frontend-build-18.txt`.

## Phase 17 — legibility of /eventos at 100 % browser zoom

- **Cause:** the `<main>` of /eventos runs under `zoom: 0.5` (Phase 9C) and its texts were `clamp(11px,1.25vw,24px)`
  (events-data.ts), so on screen they were 8.5 px at 1366 wide, 12 px at 1920 and the dates under the days only 7 / 9.8 px
  (measured in the browser). The detail view (console, task cards, "TAREAS") had the same problem on a smaller scale.
- **Fix:** `EVENT_TEXT` is now `clamp(26px,1.75vw,34px)` — 13 px on screen at 1366, 16.8 px at 1920, 22.7 px at 2560;
  dates at 0.9em (was 0.82em); banner date/status lines at 0.85em; the muted grey went from #686B76 (about 2.9:1 on the
  panel) to #959BAD (about 5.3:1). Heights follow the text: day header `clamp(68px,9.5vh,112px)`, side cards
  `clamp(92px,13.5vh,150px)`, banners `clamp(108px,14vh,170px)`. Detail view: console text, task-card text, the
  "sin tareas" / alert / "RECOGER TODO" texts raised the same way (floors 24-26 px css = 12-13 px on screen at 1366).
- Layout, logic, report button, today highlight and roles untouched; the 56 checks of `ui-10a.sh` (columns to the bottom,
  no overflow, Quito date, 3 banners / 4 cards, detail) pass at 1366, 1536, 1920 and 2560. `ui_10a.py` now also prints the
  on-screen font size of those texts (`fonts …`) and takes a screenshot of an event with 3 tasks.
- Files: `events-data.ts`, `event-calendar-grid.tsx`, `event-list-panel.tsx`, `event-banner.tsx`, `event-console.tsx`,
  `task-card.tsx`, `event-tasks-panel.tsx`; `scripts/infra-tests/ui-10a.sh` (sets the test player's nickname, adds tasks to
  a test event) and `ui/ui_10a.py`. Evidence: `ui-17/`, `ui-17-before/`, `jest-17.txt`, `frontend-build-17.txt`.

## Phase 16 — /mapa across desktop monitors and the terminal of the detail panel

- **Terminal cut off (bug):** in `SkillNodeDetailPanel` the root is a scrolling flex column and its children were
  allowed to shrink. The terminal box is `overflow-hidden`, so it could shrink to almost nothing instead of letting
  the panel scroll (2 px at 1366x600, 22 px at 1280x720). Every direct child is now `shrink-0`
  (`[&>*]:shrink-0`) and the slot has `min-h-0 overflow-hidden`: the terminal keeps its full size and the panel
  scrolls (`overflow-y-auto`) to the button, the info and the chest.
- **Unbalanced scale (bug):** the whole screen used fixed sizes laid out for 1920 px; the detail slot is capped at
  454 px. From 1440p up the texts, controls and cards looked tiny and the slot was a narrow strip. Above 1920 the
  title + controls, the detail panel (and its cap) and the category cards are zoomed by width / 1920 (`--map-scale`,
  classes `map-zoom` / `map-zoom-fill`, globals.css "MAP SCALE"); the canvas of the map is not zoomed (it measures
  itself with a ResizeObserver). Up to 1920 nothing changes.
- Files: `globals.css`, `skill-tree/index.tsx`, `skill-tree/skill-node-detail-panel.tsx`; test hooks
  (`data-testid`) on the slot, scroll box and terminal; `scripts/infra-tests/ui-16.sh` + `ui/ui_16.py`.
- Evidence: `ui-16.txt` (25 ok, 12 sizes from 1280x560 to 3840x2160), `ui-16/` and `ui-16-before/` screenshots,
  `jest-16.txt` (519 passed), `frontend-build-16.txt`.
- **Challenge detail (briefing card, `challenge-detail-view.tsx`, `challenge-guides.tsx`):** it was laid out in px at
  full panel width, so on 1440p+ its 10-14 px texts floated in a stretched box with a huge empty lower half. It now
  takes the same `map-zoom` as the rest, the console has a minimum height of 14 vh from 1920 px, and **hints and
  solution sit side by side** in a two-column row (`data-testid="challenge-help-row"`) under the flag field, with a
  subtle divider, instead of stacked in one column. Their texts go one step up (xs → sm, 11 px → xs) and the
  vertical margins around the flag row are tighter. Logic untouched (VPN, start, download, hints, solution, flag
  check, report).
- Not scaled: the shared header and sidebar.

## Phase 15A — Foro (first part of the restructuring of Comunidad)

- Nav item and icon renamed to **Foro** (route `/comunidad` kept); red `!` while there are unseen official or automatic posts (`GET /community/unread`, cleared by `POST /community/seen` when the Foro opens).
- Only **admin** publishes official posts (`POST /community/posts` answers 403 otherwise; the composer is hidden for user/moderador). Five categories: news, fix, event, reward, update. Limits raised: 5000 characters, 8 MB per image.
- **Automatic posts** (`kind=auto_challenge`) are created when a community challenge is published (`community.AnnounceChallenge`, idempotent per template): subtle look, reactions kept, link `/mapa?reto=<id>` and credit to the creator.
- Right sidebar: "usuarios destacados" now ranks by challenges uploaded (`GET /community/top-creators`); "moderadores activos" kept.
- Evidence: `jest-15a.txt` (519 passed), `frontend-build-15a.txt`, `go-test-15a.txt`. Browser check (`ui-15a`) and swagger merge still pending.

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

## Phase 12E — support reports: contextual entry points and the ticket modal

Only the **creation** side of the tickets. How they are managed and shown in the admin panel is the
next step and is not touched here.

### Entry points (discreet, away from the main actions)

- **Retos**: a muted "reportar" link at the bottom right corner of the challenge card (moved there after 12E,
  away from the top row). One per challenge; the context carries the template id and the title.
- **Eventos**: one general link to the right of the title. The context carries the selected event.
- **Ranking**: to the right of "TOP GLOBALES".
- **Recompensas**: on the "INVENTARIO" title row, right-aligned (moved there after 12E; covers the module,
  lootboxes and inventory).
- **Ajustes**: a new "soporte" section with an outlined "reportar un problema" button.
- Comunidad is not changed. "Intentar", "Prender VPN", "RECOGER TODO" and "ABRIR" keep their place.

### Modal and validation (`frontend/src/components/support/`)

- `report-modal.tsx`: portal to `document.body`, dark panel with the neon green accent, `role=dialog`,
  closes with Esc, a click outside or "Cancelar". The origin is shown read-only ("Origen: module · ref").
  Category select, subject (5-100), description (20-1000, with a counter), an error per field, a failure
  box and a success state with the ticket code (`#TCK-XXXXXX`).
- `report-button.tsx`: the link/solid trigger (`scaled` for the zoomed screens).
- `ticket-model.ts`: `TicketContext`, `TicketInput`, `Ticket` (id, origin context, category, subject,
  description, status `open`, `createdAt`, `path`, `userId`), categories per module and `validateTicket`.
- `ticket-service.ts`: `submitTicket` validates, limits to 3 reports per 10 minutes per user and stores
  them in localStorage (`ucht.tickets.v1`, last 50). **Replaced in 12F** by `api.tickets.create`.

### Checks

- Tests: `support-tickets.test.tsx` plus report-point tests in `events-screen.test.tsx` and
  `ranking.test.tsx`; jest 394/394 (`jest-12e.txt`); build OK (`frontend-build-12e.txt`).
- Browser: `scripts/infra-tests/ui-12e.sh` 8 ok, 0 failed (`ui-12e.txt`, screenshots in `ui-12e/`).
- Not covered: tickets live only in the browser (no endpoint yet), so the anti-spam limit must also be
  enforced on the server when the endpoint is added.

## Phase 12F — support desk in the admin panel (and tickets on the server)

The "reportar" form of 12E now reaches the server, and admins get a new **soporte** tab (between "usuarios" and
"eventos") to triage and answer the tickets. Design source: Figma page "PROTOTIPOS DE BAJA FIDELIDAD", frames
"Gestión de Tickets", "Gestión de Tickets - Modal" and "Gestión de Tickets (ver anotaciones)" (the screenshots the
owner attached; `get_design_context` timed out, so spacing/colours come from them and from the frame metadata).
The prototype's page titles ("SOPORTE (GESTIÓN DE TICKETS)", "LISTA DE TICKETS") are not copied: the tab uses the
same icon + small uppercase heading as the other tabs.

### Backend (`backend/internal/tickets/`)

- Tables `tickets` (number, requester, origin module/ref, category, subject, description, status `open|closed`,
  priority `alta|media|baja`, assignee, timestamps), `ticket_messages` (admin answers, optional picture) and
  `ticket_notes` (internal notes), all idempotent in `schema.sql`.
- Player routes: `POST /tickets` (trims and re-validates; **3 per 10 min per player → 429**), `GET /tickets/mine`,
  `GET /tickets/mine/{id}` (with the answers, never the notes).
- Admin routes under `/admin/tickets` (inside the admin-only group): list, detail (messages, notes, how many
  tickets the requester has), `PATCH priority|status|assign`, `POST messages` (multipart; one PNG/JPG/WEBP ≤ 2 MB
  checked by content), `GET messages/{mid}/image`, `POST notes`.
- Rules: only active admins can be assigned; a closed ticket cannot be answered until reopened; **every new ticket is
  assigned to a random active admin (never the requester)** until a real assignment method exists, and an answer
  takes a still-unassigned ticket for its author. Assignment does not limit who can see a ticket: every admin sees all.
- Audit: new module **soporte** (`soporte.ticket_create|priority|status|assign|reply|note`), shown in the audit tab.
- Swagger: 11 paths and 10 definitions merged as pure additions.

### Frontend

- `components/support/`: `ticket-model.ts` (types for both sides: `MyTicket`, `TicketSummary`, `TicketDetail`,
  `TicketMessage`, `TicketNote`, priorities and colours), `ticket-service.ts` (`submitTicket` → API,
  `fetchMyTickets`, `fetchMyTicket`), `use-my-tickets.ts`.
- `skill-tree/admin/`: `admin-tickets-tab.tsx` (table: #Cód., Demandante, Asunto, fechas, A cargo, Estado, Prioridad
  selector, "Gestionar"; search + pendientes/cerrados filter; optimistic priority change with rollback),
  `ticket-manage-modal.tsx` (header, "Asignar a" / "Ver notas" / "Cerrar|Reabrir ticket", state cards, chat,
  composer with admin-only image), `ticket-notes-modal.tsx`, `ticket-parts.tsx` (chips, priority select, Quito-time
  formatting). Priority colours: Alta red, Media yellow (same as the notes), Baja neon green (same as "Pendiente").
- `lib/api.ts`: `api.tickets.*` and `api.admin.tickets.*`.

### User ticket history (audit, nothing visible yet)

- Before 12E there was no way for a player to see their tickets; before 12F no answers existed. Now the **server
  side exists** (`/tickets/mine`) and so does the frontend base (types, service, `useMyTickets`), but **no screen,
  link or component shows it**: where it goes is still to be decided.
- Done in 12G (below): the history modal, the notification of new answers and the player's image route. Still not done: player replies.

### Checks

- Go: `tickets_test.go` (2) and the whole suite, 23 packages ok (`go-test-12f.txt`). `admin/users_test.go` now uses a
  unique nickname (the test database keeps rows between runs).
- jest: `admin-tickets.test.tsx` (new), `support-tickets.test.tsx` (now mocks the API), tab order; 406/406
  (`jest-12f.txt`); build OK (`frontend-build-12f.txt`).
- Browser: `scripts/infra-tests/ui-12f.sh` 11 ok, 0 failed (`ui-12f.txt`, screenshots in `ui-12f/`). `ui-12e.sh` now
  reads the ticket from the API and cleans it up.
- Not covered: pagination (the desk lists the latest 300), the last-admin protection, notifications.

## Phase 12G — the player's ticket history and the red "!" badges

### Historial de Tickets (`/ajustes`)

- A **"historial de tickets"** button sits at the bottom-right corner of the "soporte" card (the report button
  stays top-right). It carries a small red dot while some answer is unread.
- `support/ticket-history-modal.tsx`: two levels in one dark/neon modal. The list shows the number, subject, state
  chip (Pendiente / Cerrado), date and time (Quito), how many answers and a red "nueva" marker. Opening a ticket
  shows the player's own description and the admins' public answers (name in green, date/time, text and the
  picture they attached). Internal notes are never sent to the player by the server. Empty state, error with
  retry, Esc goes back / closes.
- `support/history-button.tsx`, `support/ticket-format.ts` (date/state helpers moved out of the admin folder).

### Read state (backend)

- `tickets.user_seen_at`; an answer newer than it is "unread". `GET /tickets/mine` and `/mine/{id}` now carry
  `replyCount` and `unread`; new `GET /tickets/mine/unread` (count), `POST /tickets/mine/{id}/seen` and
  `GET /tickets/mine/{id}/messages/{mid}/image` (only the ticket's owner). The "seen" call is not written to the
  audit trail. Swagger: 3 paths added, `tickets.Mine` updated.

### Red "!" badges (`lib/notices.store.ts`, `skill-tree/app-shell.tsx`)

- One small zustand store holds the two counters; the sidebar refreshes them when it appears for a signed-in
  user and every minute, and screens update them at once.
- **RECOMPENSAS**: before, the "!" was a hard-coded `true`. Now it shows only while the player has chests (common
  or special) still to open (`crateStatus.common + special > 0`). Points never light it; the rewards screen
  updates the store whenever the chest status changes (load, redeem, open).
- **AJUSTES**: shows the same red "!" while some ticket has an unread answer. Opening that ticket in the history
  marks it as read and the count is asked again, so the badge goes away when nothing is left unread.
- Limit: a chest earned in another screen shows up at the next refresh (up to a minute), not instantly.

### Checks

- Go: `tickets_test.go` +1 (read state, newer answer unread again, image only for the owner); whole suite, 23
  packages ok (`go-test-12g.txt`).
- jest: `ticket-history.test.tsx` (new, 10); 416/416 (`jest-12g.txt`); build OK (`frontend-build-12g.txt`).
- Browser: `scripts/infra-tests/ui-12g.sh` 9 ok, 0 failed (`ui-12g.txt`, screenshots in `ui-12g/`); `ui-12e` (8 ok)
  and `ui-12f` (11 ok) still pass.

## Phase 12H — one typography for the sidebar on every route

- **Cause:** the left rail (`AppSidebar`) did not set a font; it inherited it. `/mapa` (and the admin views, which
  live inside it) put `font-terminal` (JetBrains Mono) on their root, while eventos, ranking, comunidad,
  recompensas and ajustes do not, so there the rail fell back to the app's body font (Inter). Same size, weight,
  tracking and case everywhere; only the family changed.
- **Fix:** `font-terminal` on the `<aside>` itself (`skill-tree/app-shell.tsx`, one class). Icons, colours,
  badges and navigation are untouched.
- **Measured** (`ui-12h.sh`, computed styles on 13 screens: 5 routes, /mapa and the 7 admin tabs):
  before, the 7 labels had 2 variants (Inter on 5 routes, JetBrains Mono on the rest); after, 0 variants, all
  `JetBrains Mono · 12px · 600 · 0.3px · uppercase` (`ui-12h-before.txt`, `ui-12h.txt`).
- jest +1 (the rail carries `font-terminal`), 417/417 (`jest-12h.txt`).
- The content audit is in the answer to the owner; nothing inside the modules was changed.

## Phase 13A — quick access (Google / GitHub) and the mandatory nickname

- **Buttons** (`/login` only; `/register` is unchanged). Google and GitHub are plain links to
  `/api/auth/<provider>/start`; a provider without credentials on the backend is shown disabled
  (`GET /auth/social/providers`). **"Inicio de sesión único" (SSO)** is visually disabled (`title="Próximamente"`)
  and its working version is commented out, with a "Próximamente" note at the start of each block.
- **How it works.** The backend runs the OAuth handshake itself (no Logto connectors): `start` stores a one-time
  state (CSRF + PKCE for Google) and returns the provider URL; the browser comes back to
  `<FRONTEND_URL>/api/auth/<provider>/callback`, a Next route that checks the state against an HttpOnly cookie and
  hands the code to the backend. The backend reads the profile (Google `userinfo`; GitHub primary e-mail from
  `/user/emails`) and signs the account in to Logto with a **one-time token** (Management API + Experience API),
  so the session has access and refresh tokens like a password sign-in. Secrets never reach the browser.
- **Account rules.** A linked provider account signs in to its account. Otherwise the e-mail decides:
  an existing account is linked **only if the provider says the e-mail is verified** (otherwise 409 "inicia
  sesión con tu contraseña primero", nothing linked); no account → one is created, also only with a verified
  e-mail. Linked accounts: table `user_identities`; one-time states: `social_states` (10 min, single use).
- **Mandatory nickname.** An account with no nickname never gets a session: the callback (new quick-access
  accounts) and the password login (old accounts) answer `needs_nickname` plus a 10-minute **signed ticket**
  kept in an HttpOnly cookie. `/auth/nickname` (new, inside the auth layout) validates as the user types
  (3–20, letters/digits/`_`/`-`, reserved words), asks `GET /auth/nickname/available` (debounced, rate
  limited) and saves with `POST /api/auth/nickname`; only then does the backend open the session. The ticket is
  spent once the nickname exists. An old account whose session was already open gets **403 `NICKNAME_REQUIRED`**
  from every endpoint except `/auth/me` and `PUT /auth/me/nickname`, and the api client sends it to the page.
- Nickname rules are one function on the backend (`checkNickname`), also used by `/register` (now rejects the
  reserved words `admin`, `root`, `soporte`, …). The frontend mirrors them for instant feedback only.
- **Configuration.** `GOOGLE_CLIENT_ID/SECRET/CALLBACK_URL`, `GITHUB_CLIENT_ID/SECRET/CALLBACK_URL` (callbacks
  default to `<FRONTEND_URL>/api/auth/<provider>/callback` and must equal what is registered at the provider).
- Effect to know: the bootstrap admin has no nickname, so its next sign-in goes through the nickname step.

### Checks

- Go: `auth/social_test.go` (new: provider stubs, state single-use/expiry, verified vs unverified e-mail,
  existing-account link, ticket tamper/expiry, guard, self-service nickname, legacy login) + `auth_test.go`
  adjusted; whole suite, 23 packages ok (`go-test-13a.txt`). Swagger: 6 paths + 7 schemas, additions only.
- Live against Logto: legacy login → ticket → `complete` → session with refresh token (refresh = 200), reused
  ticket = 409, reserved word = 400, forged ticket = 401.
- jest: `social-routes.test.ts` + `social-login.test.tsx` (new) and the middleware test; 451/451
  (`jest-13a.txt`); build OK (`frontend-build-13a.txt`).
- Browser: `scripts/infra-tests/ui-13a.sh` 10 ok, 0 failed (`ui-13a.txt`, screenshots in `ui-13a/`); `ui-12e`,
  `ui-12f`, `ui-12g` still pass. The providers are stubbed at the first redirect, so no one signs in to Google.
- **Found while testing:** Google answered `redirect_uri_mismatch` for
  `http://localhost:3000/api/auth/google/callback`: that URI is not registered in the Google OAuth client.

### 13A fix — redirects pointed at the container hostname

- **Bug (found in the first real Google test):** the callback redirected to `http://<container id>:3000/auth/nickname`
  (`DNS_PROBE_FINISHED_NXDOMAIN`). Cause: the Next route handlers built the redirect from `request.url`, which
  inside Docker carries the container's own hostname (the backend was not involved).
- **Fix:** `publicUrl()` (`lib/server-session.ts`) builds it from the host the browser used (`X-Forwarded-Host` /
  `Host`; `FRONTEND_URL` wins if the frontend has it; a malformed host is ignored). Used by the `start` and
  `callback` routes and by `sign-out`, which had the same pattern. Checked live: `Host: localhost:3000` →
  `http://localhost:3000/...`, `127.0.0.1:3000` → `http://127.0.0.1:3000/...`.
- jest +5 (a request whose URL carries the container id still redirects to localhost; proxy headers; junk Host);
  456/456 (`jest-13a.txt`).

## Phase 13B — password recovery without e-mail, anti pre-hijacking, login-problem reports, user deletion

Decisions (user): no SMTP and no own domain (internal university server), so **no e-mail is ever sent**. Manual
sign-up stays without e-mail verification. The e-mail-based options of the earlier analysis were dropped.

### Recovery without e-mail
- **Recovery code**: shown ONCE at sign-up (`RecoveryCodeModal`: copy, download .txt, the "continue" button stays off until
  the person ticks "ya lo guardé"; Escape does not close it). Stored only as an HMAC (`account_security.recovery_hash`),
  80 bits, shape `XXXX-XXXX-XXXX-XXXX` (no 0/O/1/I), typed in any case / with spaces.
- **/forgot-password**: e-mail + code + new password (+ confirmation, show/hide). On success the password is set in Logto
  (`PATCH /api/users/{id}/password`), **every session is closed** (grants + sessions) and a **new code** is shown (the used one
  is dead). Every failure — unknown e-mail, wrong code, no code yet, administrator, provider-only account, suspended —
  returns the SAME 400 sentence (`ResetFailedMessage`), so the form cannot be used to list who is registered. Limits:
  20 / 15 min per IP and 6 / 15 min per e-mail (also throttles a right code: no brute-force oracle). Audit rows
  `auth.password_reset` / `auth.password_reset_failed` (never a password or code).
- **Settings → seguridad** (`SecuritySection`): change password (asks the current one, closes the other sessions, the open
  browser gets a fresh session through `/api/auth/password`), regenerate the code (asks the password; the old one dies),
  linked providers. Blocks hide when they do not apply: provider-only accounts have no password forms; administrators have
  no recovery code (their password is reset from Logto).
- **Operational reset**: `scripts/logto-reset-password.sh <correo|usuario>` (Logto Management API: random temporary password,
  closes sessions, printed once) or the Logto console. This is the path for administrators and for people who lost the code.

### Pre-hijacking
- An account created with e-mail + password is **never linked automatically** by a provider sign-in, verified e-mail or not
  (the platform does not verify those e-mails). The callback answers 409 `ACCOUNT_EXISTS_PASSWORD:<email>`; the login screen
  shows a notice ("inicia sesión con tu contraseña y vincula el proveedor desde Ajustes") with the discreet link
  **"¿No creaste tú una cuenta con este correo? Contacta a soporte"**. Only an account that itself came from a provider
  (`account_security.password_known = false`) may gain a second provider, and only with a verified e-mail.
- **Link from Settings**: `/api/auth/<provider>/start?link=1` → `POST /auth/social/link/start` (needs the session; the OAuth
  state remembers who) → the callback links only for that same user, one provider account per user, one per provider.

### Login-problem reports (public form → private module)
- `AccessReportModal` (same dark dialog as "reportar"): the typed payload `AccessReportInput` / `AccessReportPayload`
  (`lib/access-reports.ts`) carries `kind` (`linked_account_email` | `lost_recovery_code`), the affected e-mail (locked when the
  opener knows it), provider, description (10-1000) and at least one contact (e-mail and/or phone). Opened from the login
  notice and from "No tengo mi código" on /forgot-password.
- Backend package `internal/accessreports`: `POST /auth/access-reports` (no session; validated before it counts against the
  limits of 30 / h per address and 3 / day per affected e-mail) and, under `/api/admin`, `GET /admin/access-reports[?status=]`
  and `PATCH /admin/access-reports/{id}` (`pending → reviewing → resolved | dismissed` + internal note, records who/when).
- **Private module** `/admin/accesos` (`AccessReportsScreen`): lists description, contact e-mail/phone, affected e-mail,
  provider, date/time and state with filters and the marking buttons. It renders nothing (and loads nothing) for anyone who
  is not an administrator and sends them to /mapa; the API refuses them with 403 anyway. The rule lives in ONE place,
  `lib/roles.ts` (`canViewLoginReports`), and on the server in the `/admin` group guard: the future role scheme only changes
  those two spots. The link ("reportes de acceso") shows in the admin panel only for administrators.

### User deletion
- `DELETE /admin/users/{id}` + "eliminar" button in the users tab (confirmation naming the consequences). Destroys running labs,
  revokes the VPN certificate, deletes the account and, through `ON DELETE CASCADE` (`user_flags` and `lab_instances` now
  cascade too), everything it did; also KotH rows, prompt-injection progress, provider links, recovery code and the **Logto
  identity**. Challenges the user uploaded stay (without author). The audit trail keeps its rows (`audit_logs.user_id` is now
  `ON DELETE SET NULL`) and gets `admin.user_delete` with who deleted whom (id, e-mail, nickname). Nobody can delete
  themselves or an administrator.

### Checks
- Go: whole suite green (`go-test-13b.txt`): recovery (code shape/hash, reset rotates the code and closes sessions, indistinguishable
  failures incl. admin / provider-only / no-code, per-e-mail throttle, audit without secrets, change password, regenerate, admin
  refused), social (password account never auto-linked, provider-born account + verified e-mail linked, link from Settings with
  wrong/no session and already-linked provider), access reports (validation, limits, admin-only, mark), user deletion (cascade,
  Logto, audit, self/admin refused).
- jest 487/487, 42 suites (`jest-13b.txt`); production build OK (`frontend-build-13b.txt`).
- Browser `ui-13b.sh`: 15 ok, 0 failed (`ui-13b.txt`, `ui-13b/`); `ui-13a` 10 ok and `ui-12f` 11 ok re-run after the login/ajustes changes.
- Swagger: new paths/definitions merged into `backend/docs` as additions (+ `auth.Profile` fields).

## Phase 13C — three roles: user / moderador / admin

- **moderador** is the former administrative role renamed: same permissions (the whole administration module, labs/community
  review rights, tickets, events, news, koth, audit), but it can no longer see or open **Reportes de acceso**.
- **admin** is the new top level: everything a moderador does plus the login reports. Existing `role='admin'` rows keep that
  value, so they are the new top level (e.g. the infrastructure account); the DB enum gained `'moderador'` (idempotent
  `ALTER TYPE ... ADD VALUE IF NOT EXISTS`). Moderadores are assigned by hand in the database for now.
- Backend: `models.RoleModerador` + `models.IsStaff`; `/admin`, koth, news, events guarded by `staffOnly` (moderador+admin);
  `/admin/access-reports` additionally behind `adminOnly`. Labs/hints/solution/community-review permission checks, ticket
  auto-assignment and "active moderators" use `IsStaff`. Staff accounts cannot use recovery codes nor be deleted from the panel.
  Audit filter `role=staff` = moderador + admin.
- Frontend: `lib/roles.ts` is the single place (`isStaff`, `isTopAdmin`, `canViewLoginReports` = admin only); sidebar/admin view,
  challenge session, creator unlock, security section, users/audit tabs and ticket assignee list use it.
- Checks: Go suite green (`go-test-13c.txt`); jest 488/488 (`jest-13c.txt`); build OK (`frontend-build-13c.txt`);
  browser `ui-13c.sh` 5 ok, 0 failed (`ui-13c.txt`, `ui-13c/`).

## Phase 13D — moderador restrictions and the reserved @uchm.com domain

- **No password change for a moderador:** `POST /auth/me/password` answers 403 to that role; Settings shows a notice instead of
  the form. Passwords of users and moderadores are managed by an admin (Logto console / `scripts/logto-reset-password.sh`).
  Admins and players are unchanged.
- **No Google/GitHub for a moderador:** `POST /auth/social/link/start` 403, linking from the callback 403, and signing in through a
  provider into a moderador account 403 (`Social.finish`). Settings shows a notice instead of the link buttons.
- **`@uchm.com` reserved for moderadores:** public registration (frontend validation + backend 400) and provider sign-ups with that
  domain are refused, so the identifier cannot be simulated. Moderadores are still created by admins (Logto + database); the
  existing moderador account was moved to `modErick@uchm.com`.
- Single backend place: `backend/internal/auth/staffpolicy.go`; frontend: `lib/roles.ts` (`isStaffEmail`, `canChangeOwnPassword`,
  `canLinkProviders`). "Reportes de acceso" stays admin-only.
- Checks: Go suite green (`go-test-13d.txt`); jest 492/492 (`jest-13d.txt`); build OK; `ui-13d.sh` 6 ok (`ui-13d.txt`, `ui-13d/`); `ui-13c` re-run.

## Phase 14 — post-challenge satisfaction survey and the admin "Satisfacción" tab

- **Survey (official challenges only):** after a correct flag the player is offered 4 quick questions (stars, difficulty felt vs stated,
  usefulness of the hints, time vs estimate) and an optional comment (300 chars). "omitir encuesta" / Esc always work and are
  remembered (a skip is a row), so nobody is asked twice. Community challenges (`generated_by = 'review'`) get none.
- **Never together with the animations:** `SurveyHost` (root layout) waits until the celebration gate is free (reto completado, chest,
  creator unlock), waits 1.2 s more (longer than the creator unlock's 0.7 s, so that one goes first), re-checks the gate, asks the
  server (`GET /surveys/pending`) and only then opens the modal, which holds a gate slot itself. Animations are the shared `cc-*`
  ones, so "menos animaciones" / OS setting switch them off.
- **Intro note:** a discreet banner on the map, once per account (`localStorage`), explaining why the feedback matters.
- **Data:** table `challenge_surveys` (UNIQUE user+template, CHECKed enums, `hints_revealed` snapshot, cascades with user/template).
  Backend package `internal/surveys`: `GET /surveys/pending`, `POST /surveys` (validates, refuses unsolved/community/answered),
  `GET /admin/surveys[?template_id=]` behind the top-level admin guard (moderador/user get 403). The summary is anonymous.
- **Admin tab "satisfacción"** (admins only, hidden for moderador/user like the login reports): KPIs (answered, participation vs
  skipped, mean, best/worst challenge), stars distribution, hints effectiveness, perceived-vs-assigned difficulty and real-vs-estimated
  time per difficulty (stacked bars), anonymous comments, and a filter by official challenge.
- Checks: Go suite green (`go-test-14.txt`, new `surveys` tests); jest 507/507 (`jest-14.txt`); build OK; `ui-14.sh` 12 ok, 0 failed
  (`ui-14.txt`, `ui-14/`); swagger additions merged.
