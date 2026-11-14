# Phase 0 — Baseline (before any hardening)

Branch `infra-docker-hardening` created from `origin/kreighner-fixvpn` at `6b8ebb1`.
Host: Windows 11, Docker Desktop (engine 29.8.2), 7.566 GiB RAM visible to the Docker VM.
Date: 2026-11-14.

## Environment fixes needed before the stack would start (no repository changes)

| Problem | Cause | Fix applied |
|---|---|---|
| `docker compose up` failed: container names `cibersistema-*`, `uchm-logto` in use | Stopped containers of another compose project (`zzz-mejoramiento`) with the same fixed `container_name` | Those 5 stopped containers removed (owner approved) |
| `ctf_app_network` could not be created | Stale network with subnet 172.19.0.0/16; then the other project's network held 172.30.0.0/24 | Stale network removed by `docker compose down`; the other project's empty network removed (owner approved) |
| MinIO restart loop: `file access denied` | `cgr.dev/chainguard/minio:latest` runs as uid 65532; the volume was created as uid 0 | `chown -R 65532:65532` on the `minio_data` volume |
| Logto restart loop: `Undeployed database alterations found` | `ghcr.io/logto-io/logto:latest` resolved to 1.45.0; the database was at an older schema | `logto db alteration deploy latest` (3 alterations) |
| Login 500 `Logto M2M authentication failed` | Local Logto tenant had no M2M app / API resource for this `.env` | Owner completed SETUP.md step 4 |

Finding for the report: two of these failures come from `:latest` image tags drifting under
existing volumes (MinIO, Logto). Pinning image versions is part of Phase 4.

## Test harness fixes (test scripts only)

- `challenges/e2e/labs.sh`: the login body used `email`; the API now expects `identifier`
  (as-is run: `labs-e2e-as-is.txt`). It also started labs before the backend saw the VPN tunnel
  (HTTP 412 on the first templates); it now waits for `/vpn/status` = connected.
- `scripts/infra-tests/go-test.sh` (new): runs `go test` in a `golang:1.27-alpine` container
  against a throw-away Postgres (`ctf-test-pg`). Uses `-p 1`: in parallel, each package migrates
  the fresh test database and two `CREATE EXTENSION` statements race (`go-test` failed 6 packages
  with `duplicate key ... pg_extension_name_index` before this).
- `shared.sh` must be run **without** `MSYS_NO_PATHCONV=1` exported: with it, Git Bash's native
  `curl` cannot open the cookie jar under `/tmp` and every Logto token comes back empty
  (wrong-environment run kept as `shared-e2e-wrong-env.txt`).
- `scripts/infra-tests/triage-labs.sh` (new): per template, build / running / per-port reachability
  through the VPN / whether a string hashing to the registered `flag_hash` exists anywhere in the
  container. `labs.sh` only looks at `/flag.txt` and `/app/flag.txt`, so it reports labs whose flag
  is in source code or `/root` as failures.

## Gate results

| Check | Result | Evidence |
|---|---|---|
| `go test ./...` | 69 PASS, 0 FAIL, 0 SKIP (incl. `TestVPNConfigMatchesLabSubnets`) | `go-test.txt` |
| `challenges/e2e/labs.sh` (32 container templates) | 12 ok, 20 FAIL | `labs-e2e.txt`, `labs-e2e-rerun-vpn412.txt` |
| `challenges/e2e/shared.sh` | 22 ok, 0 FAIL | `shared-e2e.txt` |
| Triage (all 32) | see table below | `triage.txt`, `flag-hash-lengths.txt` |

The `labs.sh` count (12 ok) is the number to beat in later phases; the triage table is the real
state of each challenge.

## Challenge triage

`flag` column: where a string whose SHA-256 equals the registered hash was found.
`hash` column: whether the registered `flag_hash` is a well-formed SHA-256 (64 hex chars).

### Working (18): builds, stays up, answers through the VPN, registered flag present

| Lab | Port(s) | Flag location |
|---|---|---|
| basic-web | 80=200 | source (`/app/server.py`) |
| command-injection | 80=200 | `/root/flag.txt` |
| csrf-account-takeover | 80=302 | `/flag.txt` |
| endpoint-enumeration | 80=200 | `/flag.txt` |
| file-upload | 80=200 | `/root/flag.txt` |
| idor-user-vault | 80=200 | `/flag.txt` |
| insecure-deserialization | 80=200 | `/flag.txt` |
| jwt-bypass | 80=200 | source (`/app/app.py`) |
| prompt-injection-01 | 80=200 | source (`/app/app.py`) |
| rce-chain-final | 80=200 | `/flag.txt` |
| reviewed-agua-cyberreport-studio-ssti-bf4f0ab4 | 80=200 | `/flag.txt` |
| reviewed-cyberreport-studio-de14f621 | 80=200 | `/flag.txt` |
| reviewed-portal-de-documentos-aurelia-85827ecf | 80=200 | `/flag.txt` |
| security-headers-audit | 80=200 | `/flag.txt` |
| ssrf-internal-probe | 80=200 | `/flag.txt` (also in `/app/Dockerfile`, copied into the image) |
| ssti-template-vault | 80=200 | `/flag.txt` |
| xss-attack | 80=200 | source (`/app/app.py`) |
| xxe-file-disclosure | 80=200 | `/flag.txt` |

### Broken (14)

| Lab | Symptom | Cause |
|---|---|---|
| blind-sqli-1 | image build fails | `COPY index.html`: file not in the build context; also `ctf.flag_hash` is 56 chars |
| blind-sqli-dark-side | image build fails | `COPY db.sql`: file not in the build context; hash 33 chars |
| sql-injection | image build fails | `python setup_db.py` exits 1 during build (hash is valid) |
| sqli-lab | image build fails | `python setup_db.py` exits 1 during build; hash 31 chars |
| crypto-starter | container exits (1) | `SyntaxError: unterminated string literal` (line 16); hash 32 chars |
| priv-escalation | container exits (255) | `exec /entrypoint.sh: no such file or directory` (likely CRLF line endings or missing file) |
| hackers-haven-sqli | TCP open, no HTTP answer | handler raises on `GET /`, connection closed; hash 32 chars |
| reviewed-web-server-side-template-injection-4f07742e | TCP open, no HTTP answer | `KeyError: '\n      --bg'` — `HTML_PAGE.format()` on a page with CSS braces |
| broken-aes | runs, 80=200 | hash 30 chars: no flag can ever be accepted |
| caesars-cipher | runs, 80=200 | hash 32 chars: unsolvable |
| digital-footprint | runs, 80=200 | hash 34 chars: unsolvable |
| forensic-file-analysis | runs, 80=200 | hash 24 chars: unsolvable |
| test-dup-a | runs, 80=404 on `/` | hash 37 chars: unsolvable |
| test-dup-b | runs, 80=200 | hash 32 chars: unsolvable |

11 of the 32 templates have a registered `flag_hash` that is not a SHA-256 at all (lengths 24–56;
`crypto-starter`'s `5f4dcc3b5a…` is the MD5 of "password"). `flags.Submit` compares SHA-256
hashes, so those labs cannot be solved even when their container works. All of this is fixed in
Phase 7, not before.

## "Before" snapshots

- `inspect-before/*.json`: every compose service (secrets redacted). Summary: `inspect-before-summary.txt`.
  Only the three OpenVPN nodes have `cap_drop`, read-only rootfs and a memory limit; haproxy has
  `no-new-privileges`; every other service runs with Docker defaults (no limits, all default caps).
- `inspect-before-lab/idor-user-vault.json`: a dedicated lab container. `CapDrop` null,
  `SecurityOpt` null, `ReadonlyRootfs` false, `PidsLimit` 512, `Memory` 128 MiB with
  `MemorySwap` 256 MiB (the lab may use another 128 MiB of swap).
- `docker-stats-idle.txt`: idle usage of the app services (input for Phase 4 limits).
