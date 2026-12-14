# Frontend changes — documentation

Changes to the platform's interface (the Next.js app in `frontend/`) that are not part of the Docker
infrastructure work. They are documented here, separately from `docs/infra-docker/`, from Phase 9 on.
The backend and platform side of the same phases (endpoints, schema, quotas) stays in
`docs/infra-docker/TEST_REPORT.md` (section 9) and `docs/infra-docker/SERVER_DEPLOYMENT.md`.

| Document | What it holds |
|---|---|
| `CHANGELOG.md` | What changed in the interface, per sub-phase, with the owner's decisions |
| `TEST_REPORT.md` | Tests per sub-phase: ID, test, expected, actual, result, evidence |
| `evidence/` | Jest and build output, browser-check output and screenshots |

Earlier interface work (Phase 8E–8H: community tab, skill tree, hints, real progress) is documented in
`docs/infra-docker/TEST_REPORT.md`, sections 8.6–8.10, where it was recorded at the time.

The original frontend test suite (stack, structure, how to run it, the security tests) is described in
`frontend/TESTS_DOCUMENTATION.md`. That file does not list the tests added in Phases 8 and 9; those are
listed in `TEST_REPORT.md` here and in `docs/infra-docker/TEST_REPORT.md`.

## Running the checks

No Node on the host: everything runs in containers, from the repository root, in Git Bash.

- Jest: `bash scripts/infra-tests/frontend-test.sh` (add jest arguments to run one file).
- Production build: `BUILD=1 bash scripts/infra-tests/frontend-test.sh`.
- Browser checks (Playwright, headless Chromium, stack up): `scripts/infra-tests/ui-10a.sh`, `ui-10b.sh`, `ui-10c.sh` and `ui-11a.sh` (the chest opening animations) (the eventos screen, the admin form and the event tasks
  screen; creates and removes its own player and events), `scripts/infra-tests/ui-9b.sh` (creates and
  removes its own throw-away player), and the earlier `ui-8e.sh`, `ui-8f.sh`, `ui-8g.sh`, `ui-8h.sh`.
- Cited paths in these documents: `bash scripts/infra-tests/check-report-links.sh` (checks
  `docs/frontend/*.md` and `docs/infra-docker/*.md`).
