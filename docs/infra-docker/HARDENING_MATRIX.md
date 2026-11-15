# Challenge container hardening — applicability matrix

Phase 2 of the Docker infrastructure work. Every container challenge was started through the
platform API (`POST /api/labs/start`) and reached through a real OpenVPN tunnel, under its
security profile. Evidence: `evidence/phase2/` (`triage-standard.txt`, `triage-strict.txt`,
`inspect-after-lab/`, `inspect-strict-lab/`). Baseline (no hardening): `evidence/phase0/`.

## Profiles

Implemented in `backend/internal/docker/profile.go` + `buildSpec` (`docker.go`); the profile of a
template is decided in one place, `labs.effectiveProfile`.

| Setting | `standard` (default) | `strict` | Exceptions (per template) |
|---|---|---|---|
| Capabilities | drop `ALL`, add `NET_BIND_SERVICE` | same | extra caps from the allowlist only |
| `no-new-privileges` | on | on | can be turned off (`ctf.no_new_privileges=false`) |
| Root filesystem | writable | **read-only** + tmpfs `/tmp`, `/run`, `/var/tmp` (noexec, nosuid) | extra tmpfs paths (`ctf.tmpfs`) |
| PID limit | 512 | 256 | — |
| Memory / swap | template limit, `MemorySwap = Memory` (no extra swap) | same | — |
| CPU | template limit (`NanoCpus`) | same | — |
| Privileged | never | never | never |
| Host ports / host mounts | none | none | none |
| Network | own internal `/24` in 172.20.0.0/16, reachable only through the owner's VPN tunnel (unchanged) | same | — |

Capability allowlist (`docker.AllowedCaps`): `AUDIT_WRITE, CHOWN, DAC_OVERRIDE, FOWNER, KILL,
NET_BIND_SERVICE, SETGID, SETUID, SYS_CHROOT`. Anything else (`SYS_ADMIN`, `NET_ADMIN`, `NET_RAW`,
`SYS_PTRACE`, `SYS_MODULE`, `ALL`, …) is rejected at every entry point: the scanner drops it from
the labels, `PATCH /api/admin/templates/{id}` answers 400, `StartLab` refuses the template, and
`buildSpec` (which every lab container goes through) returns an error.

Who sets the profile:

- Repo labs (`labs/*`): `ctf.security_profile`, `ctf.caps`, `ctf.no_new_privileges`, `ctf.tmpfs`
  labels, read by the scanner at every boot. The admin API refuses to change them (they would be
  overwritten at the next boot).
- Uploaded (reviewed) labs: always created with the defaults (`standard`, no exceptions); only an
  admin can change them through `PATCH /api/admin/templates/{id}`.
- Shared labs: always `strict`, exceptions ignored (one container serves several users).

## Method

For each template (`scripts/infra-tests/triage-labs.sh`):

1. Start it through the API and record whether the image builds and the container stays up.
2. Probe every declared port through the VPN client (HTTP status, or TCP connect).
3. Check the registered flag is present (the file found at baseline is read with `docker cp`, so a
   reduced capability set inside the container cannot hide it).
4. Read the applied hardening back with `docker inspect`.
5. Write probe as the lab's runtime user (`/tmp` and the lab's runtime write paths).
6. For labs whose exploit runs commands, writes, or needs a session, run the **intended exploit**
   through the VPN (`scripts/infra-tests/exploit-probes.sh`) and check it returns the registered flag.
7. Scan the container logs for `read-only file system`, `permission denied`, `operation not permitted`.

Labs that are broken at baseline cannot tell anything about hardening; they are marked
"N/A until Phase 7" and re-tested after their fix.

## Results

Final campaign (Phase 6, after the per-instance flags of Phase 3 and the base-image changes of
Phase 5): `evidence/phase6/triage-standard.txt`, `evidence/phase6/triage-strict.txt`,
`evidence/phase6/inspect-lab/`. The Phase 2 run (static flags, original base images) gave the same
start/answer results: `evidence/phase2/`.

Legend: ✅ works as at baseline · ⚠️ works, with a note · — not applicable · N/A broken at baseline.
"Exploit" = intended exploit run through the VPN returned this instance's flag ("not probed" =
start + HTTP + flag presence only; not counted as an exploit pass).

| Lab | Base image | Runtime user | Flag | `standard` | Exploit (standard) | `strict` | Exploit (strict) | Assigned | Notes |
|---|---|---|---|---|---|---|---|---|---|
| basic-web | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (hidden endpoint) | ✅ | ✅ | standard | |
| command-injection | python:3.11-slim-bookworm | root | dynamic (file, 600) | ✅ | ✅ | ✅ | ✅ | standard | `ping` is not installed in the image (lab bug, Phase 7); the shell injection works |
| csrf-account-takeover | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ | ✅ | ✅ | standard | |
| endpoint-enumeration | python:3.11-slim-bookworm | root | dynamic (file) | ✅ | not probed | ✅ | not probed | standard | |
| file-upload | python:3.11-slim-bookworm | root | dynamic (file, 600) | ✅ | ✅ (path traversal) | ⚠️ | ✅ | standard | under `strict`, `/app/uploads` is read-only (would need `ctf.tmpfs=/app/uploads`). The upload endpoint itself raises `TypeError` in the lab code (Python 3.11 `cgi`), with or without hardening (Phase 7) |
| idor-user-vault | python:3.11-slim-bookworm | ctfplayer | dynamic (file) | ✅ | ✅ | ✅ | ✅ | standard | |
| insecure-deserialization | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ (RCE via `node-serialize`) | ✅ | ✅ | standard | |
| jwt-bypass | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (`alg=none`) | ✅ | ✅ | standard | |
| prompt-injection-01 | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (jailbreak phrase) | ✅ | ✅ | standard | |
| rce-chain-final | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ (leaked creds → shell injection) | ✅ | ✅ | standard | |
| reviewed-agua-cyberreport-studio-ssti-bf4f0ab4 | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | not probed | ✅ | not probed | standard (upload default) | |
| reviewed-cyberreport-studio-de14f621 | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | not probed | ✅ | not probed | standard (upload default) | |
| reviewed-portal-de-documentos-aurelia-85827ecf | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | not probed | ✅ | not probed | standard (upload default) | outside version control |
| security-headers-audit | node:22-bookworm-slim | node | dynamic (file) | ✅ | not probed | ✅ | not probed | standard | |
| ssrf-internal-probe | node:22-bookworm-slim | node | dynamic (file) | ✅ | not probed | ✅ | not probed | standard | |
| ssti-template-vault | python:3.11-slim-bookworm | ctfplayer | dynamic (file) | ✅ | not probed | ✅ | not probed | standard | |
| xss-attack | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (admin cookie jar) | ✅ | ✅ | standard | |
| xxe-file-disclosure | python:3.11-slim-bookworm | ctfplayer | dynamic (file) | ✅ | not probed | ✅ | not probed | standard | |
| priv-escalation | ubuntu:22.04 | root → operator via sshd | static | N/A | — | — | — | standard + exceptions: caps `SETUID, SETGID, SYS_CHROOT, CHOWN, DAC_OVERRIDE, AUDIT_WRITE, KILL`, `no-new-privileges` off | exceptions verified in `docker inspect` (`evidence/phase6/inspect-lab/priv-escalation.json`); container exits at baseline (`exec /entrypoint.sh`: CRLF line endings in the Windows checkout) |
| blind-sqli-1, blind-sqli-dark-side, sql-injection, sqli-lab | python:3.11-slim-bookworm | — | static | N/A | — | — | — | standard | image does not build at baseline |
| crypto-starter | python:3.11-slim-bookworm | — | static | N/A | — | — | — | standard | Python syntax error at baseline |
| hackers-haven-sqli, reviewed-web-server-side-template-injection-4f07742e | python:3.11-slim-bookworm | — | static | N/A | — | — | — | standard | no HTTP answer at baseline (handler raises on `GET /`) |
| broken-aes, caesars-cipher, digital-footprint, forensic-file-analysis, test-dup-a, test-dup-b | python:3.11-slim-bookworm | root | static | ✅ (same as baseline) | — | not tested | — | standard | unsolvable at baseline: registered `flag_hash` is not a SHA-256 |

Summary:

- **`standard` on all 32 templates: no regression.** The per-template result (build, running,
  ports, flag location) matches the baseline; all 10 probed exploits return this instance's flag;
  no permission / read-only errors in any container log.
- **`strict` on the 18 working labs: all 18 still start, answer, contain their flag, and the 10
  probed exploits still work.** They are all technically eligible to be shared. Whether a lab
  *should* be shared is a separate, functional decision (labs whose exploit changes state for
  everybody, such as `csrf-account-takeover`, `file-upload` or the RCE labs, are poor candidates).
- Every lab is currently assigned `standard`: no lab declares `ctf.security_profile=strict`, so
  `strict` applies only when an admin shares a lab.

## Where a control is not applied, and why

| Control | Not applied to | Reason |
|---|---|---|
| `cap_drop ALL` (full) | `priv-escalation` | `sshd` needs `SETUID, SETGID, SYS_CHROOT, CHOWN, DAC_OVERRIDE, AUDIT_WRITE, KILL` to authenticate users and drop privileges; the escalation needs `SETUID` in the bounding set |
| `no-new-privileges` | `priv-escalation` | the challenge *is* a SUID escalation (`python3.10` with the SUID bit); with `no-new-privileges` the kernel ignores the SUID bit |
| Read-only root fs | dedicated labs (`standard`) | labs that write at runtime (uploads, SQLite) would break; `standard` keeps the root fs writable and the container is per user and disposable |
| Read-only root fs | `file-upload` if shared | its upload directory is in the image; it would need `ctf.tmpfs=/app/uploads` |
| `userns-remap` | all | host-level daemon setting; conflicts with the backend's Docker socket access and bind mounts. Documented as optional |
| Static flags | downloadable challenges | not containers (files in MinIO); Phase 3 covers container labs only |
