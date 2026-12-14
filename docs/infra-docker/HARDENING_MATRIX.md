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

The 14 labs broken at baseline were fixed in Phase 7 and then tested like the others, under both
profiles (`TEST_REPORT.md`, section 4.10).

## Results

Final campaign (Phase 7, after fixing the 14 broken labs; per-instance flags from Phase 3, base
images from Phase 5): `evidence/phase7/triage-standard.txt`, `evidence/phase7/triage-strict.txt`,
`evidence/phase7/inspect-lab/`, plus the priv-escalation re-runs after its last fix
(`evidence/phase7/priv-escalation-retest-standard.txt`, `…-strict.txt`), and the exploit probes added
afterwards for the last 7 labs (`evidence/phase7/triage-probes7-standard.txt`, `…-strict.txt`;
endpoint-enumeration after a fix to its probe: `evidence/phase7/triage-endpoint-enumeration-standard.txt`,
`…-strict.txt`). Phase 6 (before the fixes):
`evidence/phase6/`; Phase 2 (static flags, original base images): `evidence/phase2/`.

Legend: ✅ works as at baseline · ⚠️ works, with a note · — not applicable · N/A broken at baseline.
"Exploit" = intended exploit run through the VPN returned this instance's flag ("not probed" =
start + HTTP + flag presence only; not counted as an exploit pass).

| Lab | Base image | Runtime user | Flag | `standard` | Exploit (standard) | `strict` | Exploit (strict) | Assigned | Notes |
|---|---|---|---|---|---|---|---|---|---|
| basic-web | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (hidden endpoint) | ✅ | ✅ | standard | |
| command-injection | python:3.11-slim-bookworm | root | dynamic (file, 600) | ✅ | ✅ | ✅ | ✅ | standard | Phase 7: `ping` installed; its file capability `cap_net_raw=ep` removed (otherwise not executable once `NET_RAW` is dropped); ping works with unprivileged ICMP sockets under both profiles |
| csrf-account-takeover | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ | ✅ | ✅ | standard | |
| endpoint-enumeration | python:3.11-slim-bookworm | root | dynamic (file) | ✅ | ✅ (recon: robots.txt → sitemap → API index → debug endpoint) | ✅ | ✅ | standard | |
| file-upload | python:3.11-slim-bookworm | root | dynamic (file, 600) | ✅ | ✅ (upload + path traversal) | ⚠️ | ✅ (path traversal) | standard | under `strict`, `/app/uploads` is read-only (would need `ctf.tmpfs=/app/uploads`). Phase 7: upload endpoint fixed (no more `cgi`), it now checks only the Content-Type header as its description says |
| idor-user-vault | python:3.11-slim-bookworm | ctfplayer | dynamic (file) | ✅ | ✅ | ✅ | ✅ | standard | |
| insecure-deserialization | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ (RCE via `node-serialize`) | ✅ | ✅ | standard | |
| jwt-bypass | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (`alg=none`) | ✅ | ✅ | standard | |
| prompt-injection-01 | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (jailbreak phrase) | ✅ | ✅ | standard | |
| rce-chain-final | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ (leaked creds → shell injection) | ✅ | ✅ | standard | Phase 7: multi-stage build (TypeScript only in the builder) |
| reviewed-agua-cyberreport-studio-ssti-bf4f0ab4 | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | ✅ (Jinja2 SSTI → RCE) | ✅ | ✅ | standard (upload default) | |
| reviewed-cyberreport-studio-de14f621 | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | ✅ (Jinja2 SSTI → RCE) | ✅ | ✅ | standard (upload default) | |
| reviewed-portal-de-documentos-aurelia-85827ecf | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | ✅ (path traversal `....//`) | ✅ | ✅ | standard (upload default) | outside version control |
| security-headers-audit | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ (forged `role=admin` cookie) | ✅ | ✅ | standard | |
| ssrf-internal-probe | node:22-bookworm-slim | node | dynamic (file) | ✅ | ✅ (SSRF to 127.0.0.1:3001) | ✅ | ✅ | standard | Phase 7: multi-stage build; probe added |
| ssti-template-vault | python:3.11-slim-bookworm | ctfplayer | dynamic (file) | ✅ | ✅ (Jinja2 SSTI → RCE) | ✅ | ✅ | standard | |
| xss-attack | python:3.11-slim-bookworm | root | dynamic (env) | ✅ | ✅ (admin cookie jar) | ✅ | ✅ | standard | |
| xxe-file-disclosure | python:3.11-slim-bookworm | ctfplayer | dynamic (file) | ✅ | ✅ (external entity `file:///flag.txt`) | ✅ | ✅ | standard | |
| priv-escalation | ubuntu:22.04 | root → operator via sshd | dynamic (file, 600) | ✅ | ✅ (SSH + SUID python3) | ✅ after fix | ✅ after fix | standard + exceptions: caps `SETUID, SETGID, SYS_CHROOT, CHOWN, DAC_OVERRIDE, AUDIT_WRITE, KILL`, `no-new-privileges` off | exceptions verified in `docker inspect` (`evidence/phase7/inspect-lab/priv-escalation.json`). Fixed in Phase 7 (CRLF working copy). Under `strict` sshd first failed (`/run/sshd` hidden by the `/run` tmpfs): the entrypoint now creates it. **Must not be shared**: the exploit gives root inside the container |
| blind-sqli-1, blind-sqli-dark-side, sql-injection, sqli-lab, hackers-haven-sqli | python:3.11-slim-bookworm | ctfplayer | dynamic (SQLite seeded at start in `/tmp`) | ✅ | ✅ (blind boolean ×2, auth bypass, UNION, auth bypass + session) | ✅ | ✅ | standard | fixed in Phase 7 (did not build / no HTTP answer at baseline). The database is in `/tmp`, so they also run read-only |
| crypto-starter, caesars-cipher, broken-aes | python:3.11-slim-bookworm | ctfplayer | dynamic (ciphertext built from `/run/ctf/flag` at start) | ✅ | ✅ (ROT13, Caesar with oracle, AES-ECB byte-at-a-time) | ✅ | ✅ | standard | fixed in Phase 7 (syntax error / invalid hash / unsolvable at baseline) |
| digital-footprint, forensic-file-analysis, test-dup-a, test-dup-b | python:3.11-slim-bookworm | ctfplayer | dynamic (PDF / logs built in memory at start) | ✅ | ✅ (PDF metadata, ROT13 log line, User-Agent, exfiltration chunks) | ✅ | ✅ | standard | fixed in Phase 7 (invalid hash / missing artefacts at baseline) |
| reviewed-web-server-side-template-injection-4f07742e | python:3.11-slim-bookworm | ctfplayer | static (upload) | ✅ | ✅ (Jinja2 SSTI → RCE) | ✅ | ✅ | standard (upload default) | fixed in Phase 7 (`str.format()` on a page with CSS braces) |

Summary:

- **`standard` on all 32 templates: all 32 work** (18 at baseline). Each one builds, stays up,
  answers through the VPN and holds the right flag; the intended exploit of all 32 returns this instance's
  flag (the 4 uploaded labs: their static flag); no permission / read-only errors in any container log.
- **`strict` on all 32 templates: all 32 start, answer and contain their flag; 24 of the 25 probed
  exploits worked in the campaign, priv-escalation's too after the `/run/sshd` fix, and the 7 probes added later pass too.** Only
  file-upload keeps a note (read-only upload directory). They are technically eligible to be shared.
  Whether a lab *should* be shared is a separate, functional decision (labs whose exploit changes
  state for everybody, such as `csrf-account-takeover`, `file-upload` or the RCE labs, are poor
  candidates; priv-escalation must never be). Phase 8A: the 16 read-only Python labs (basic-web, the
  SQLi, crypto and forensic labs, idor-user-vault, jwt-bypass, endpoint-enumeration, test-dup-a/b) now
  listen with a backlog of 128 and serve 200 players with no errors; they are the ones to share. Re-run
  under both profiles after the change: 16/16 with exploit (`evidence/phase8/triage-8a-standard.txt`,
  `evidence/phase8/triage-8a-strict.txt`); no hardening setting changed.
- **Every one of the 32 labs now has an exploit probe**, and all 32 return the right flag under
  both profiles. The last 7 (endpoint-enumeration, security-headers-audit, ssti-template-vault,
  xxe-file-disclosure and 3 uploaded labs) were added after the Phase 7 campaign and run separately.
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
