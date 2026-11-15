# Per-instance (dynamic) flags

Phase 3 of the Docker infrastructure work (tasks 12 and 13). Evidence: `evidence/phase3/`.

## Problem

Every container challenge had one flag, written into its image. A player who solved it could hand
the flag to anybody else, who would get the points without starting the lab.

## Design

| Piece | Where | What it does |
|---|---|---|
| Template mode | `lab_templates.flag_mode` (`static` / `dynamic`), `flag_base` | A lab is `dynamic` when its Dockerfile has `LABEL ctf.flag_base="<original flag>"` (scanner). `ctf.flag_hash` stays required: it creates the template's `flags` row (points, progress, ranking). |
| Generation | `flags.Generate` | `CTF{base}` → `CTF{base_<16 hex>}`; 64 random bits from `crypto/rand`. |
| Delivery | `labs.StartLab` → `docker.CreateContainerOptions{Env, FlagTmpfs}` | The flag goes to the container in `CTF_FLAG`; a 1 MiB tmpfs is mounted at `/run/ctf` (`mode=1777`, noexec, nosuid, nodev), under both security profiles. |
| Storage | `lab_instances.flag_hash` | Only the SHA-256 is kept, on every lease. A shared container's flag is created with the container; every lease on it (including users who join during the grace period) stores the same hash. A recreated container gets a new flag. |
| Validation | `flags.Submit` | Dynamic template: the flag is accepted only if its hash is on a lease **of the caller** for that template (current or earlier). The template's registered static hash is **not** accepted. A wrong flag and another user's flag get the same `400 Incorrect flag`. Credit goes through the template's existing `flags` row, so `user_flags`, ranking, progress and bitácora are unchanged. Static templates behave as before. |
| In the lab | `labs/_template/ctf-init.sh` (copied into each lab) | Entrypoint run as the image's `USER`: writes `$CTF_FLAG` to `/run/ctf/flag` with the lab's original mode (444, or 600 for root-only flags), runs an optional seed hook (`CTF_SEED`), `unset CTF_FLAG`, `exec` the lab command. The lab's usual flag path is a symlink to `/run/ctf/flag` made at build time, so the lab code does not change. Fails if `CTF_FLAG` or `/run/ctf` is missing; never prints the flag (a dedicated lab's owner can read its logs). |
| Uploads | `review.go` | An uploaded container challenge whose files mention `CTF_FLAG` is created `dynamic` with the submitted flag as base; otherwise `static` (a dynamic lab that never reads `CTF_FLAG` would not contain the flag users are asked for). |

The request contract of `POST /api/flags/submit` (`templateId`, `flag`) is unchanged.

## Conversion of the existing labs

| Pattern | Labs | Change |
|---|---|---|
| Flag in a file | command-injection, file-upload (`/root/flag.txt`, 600); csrf-account-takeover, endpoint-enumeration, idor-user-vault, insecure-deserialization, rce-chain-final, security-headers-audit, ssrf-internal-probe, ssti-template-vault, xxe-file-disclosure (`/flag.txt`, 444) | `ctf-init.sh` entrypoint + symlink; the `RUN echo "CTF{...}" > /flag.txt` line is gone |
| Flag constant in source | basic-web, jwt-bypass, prompt-injection-01, xss-attack | `FLAG = os.environ.get("CTF_FLAG") or "<old flag>"` (the model already used by idor-user-vault) |
| Not converted | the 4 `reviewed-*` labs | Uploaded labs are not managed by the scanner (no labels). One of them is outside the repository. They stay `static`; new uploads that read `CTF_FLAG` are dynamic. |
| Not converted (yet) | the 14 labs broken at baseline | Converted in Phase 7 together with their fix |
| Not applicable | downloadable challenges (`delivery_mode = download`) | Files in MinIO, not containers: static flag |

For each converted lab, `ctf.flag_base` was checked to hash to the lab's existing `ctf.flag_hash`
(i.e. the base is the original flag).

## Results

| Test | Result | Evidence |
|---|---|---|
| Unit: `flags.Generate` format and uniqueness (2 000 draws) | PASS | `go-test.txt` |
| Unit: dynamic `Submit` — own flag accepted; other user's, static and wrong flags rejected with the same message; duplicate rejected; static template unchanged | PASS | `go-test.txt` |
| Unit: `StartLab` — `CTF_FLAG` + flag tmpfs passed, hash on the lease, different flag per start; static lab has neither; missing base → 400 with nothing created; shared lab: one flag per container, kept for users joining during the grace period, new flag when the container is recreated | PASS | `go-test.txt` |
| E2E `challenges/e2e/flags.sh` (two throw-away users, real VPN, `idor-user-vault`) | 18/18 | `flags-e2e.txt` |
| E2E `shared.sh`: both leases of a shared dynamic lab carry the container's flag hash | PASS (23/23) | `shared-e2e.txt` |
| Triage, 15 converted labs, `standard` and `strict`: flag present and equal to the instance hash; the 10 probed exploits return the instance flag; `CTF_FLAG` absent from the lab process (ctf-init labs); flag file mode/owner as before | PASS | `triage-standard.txt`, `triage-strict.txt` |

## Where the plaintext flag still exists (limitations)

- **`Config.Env` of the container**: `CTF_FLAG` is visible to anything that can call the Docker
  API (`docker inspect`). Mitigation: the Docker socket proxy is reachable only by the backend
  (Phase 4, `docker_control` network).
- **Labs that read the flag from their environment** (basic-web, jwt-bypass, prompt-injection-01,
  xss-attack): `CTF_FLAG` stays in the process environment (`/proc/<pid>/environ`). None of these
  labs has a file-read vulnerability, so it is not an extra way in; a future lab of this kind
  should use `ctf-init.sh` and read the file instead.
- **The original static flag** is still in the sources (label `ctf.flag_base`, fallback constants).
  It is no longer accepted for dynamic labs, so knowing it gives nothing.
- **Bitácora**: on a correct submission the user's own bitácora entry stores the submitted flag
  (existing behaviour, not changed).
- **Shared labs**: everybody on one shared container has the same flag (decision taken with the
  project owner); a user can only submit it after having a lease on that container.
- A player with code execution as the lab user can overwrite `/run/ctf/flag` in their own container.
  In a shared container this would only prevent others from reading the right flag (it cannot
  make a wrong flag be accepted, since validation uses the stored hash).
