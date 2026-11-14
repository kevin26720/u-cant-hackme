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

Legend: ✅ works as at baseline · ⚠️ works, with a note · — not applicable · N/A broken at baseline.
"Exploit" = intended exploit run through the VPN returned the registered flag ("not probed" = the
lab's exploit is client-side or a read-only web flaw; start + HTTP + flag check only).

| Lab | Runtime user | `standard` | Exploit (standard) | `strict` | Exploit (strict) | Assigned | Notes |
|---|---|---|---|---|---|---|---|
| basic-web | root | ✅ | not probed | ✅ | not probed | standard | |
| command-injection | root | ✅ | ✅ | ✅ | ✅ | standard | `ping` is not installed in the image (lab bug, Phase 7); the shell injection works |
| csrf-account-takeover | node | ✅ | ✅ | ✅ | ✅ | standard | |
| endpoint-enumeration | root | ✅ | not probed | ✅ | not probed | standard | |
| file-upload | root | ✅ | ✅ (path traversal) | ⚠️ | ✅ | standard | under `strict`, `/app/uploads` is read-only (would need `ctf.tmpfs=/app/uploads`). The upload endpoint itself raises `TypeError` in the lab code (Python 3.11 `cgi`), with or without hardening (Phase 7) |
| idor-user-vault | ctfplayer | ✅ | ✅ | ✅ | ✅ | standard | |
| insecure-deserialization | node | ✅ | ✅ (RCE via `node-serialize`) | ✅ | ✅ | standard | |
| jwt-bypass | root | ✅ | not probed | ✅ | not probed | standard | |
| prompt-injection-01 | root | ✅ | not probed | ✅ | not probed | standard | |
| rce-chain-final | node | ✅ | ✅ (leaked creds → shell injection) | ✅ | ✅ | standard | |
| reviewed-agua-cyberreport-studio-ssti-bf4f0ab4 | ctfplayer | ✅ | not probed | ✅ | not probed | standard (upload default) | |
| reviewed-cyberreport-studio-de14f621 | ctfplayer | ✅ | not probed | ✅ | not probed | standard (upload default) | |
| reviewed-portal-de-documentos-aurelia-85827ecf | ctfplayer | ✅ | not probed | ✅ | not probed | standard (upload default) | |
| security-headers-audit | node | ✅ | not probed | ✅ | not probed | standard | |
| ssrf-internal-probe | node | ✅ | not probed | ✅ | not probed | standard | |
| ssti-template-vault | ctfplayer | ✅ | not probed | ✅ | not probed | standard | |
| xss-attack | root | ✅ | not probed | ✅ | not probed | standard | |
| xxe-file-disclosure | ctfplayer | ✅ | not probed | ✅ | not probed | standard | |
| priv-escalation | root → operator via sshd | N/A | — | — | — | standard + exceptions: caps `SETUID, SETGID, SYS_CHROOT, CHOWN, DAC_OVERRIDE, AUDIT_WRITE, KILL`, `no-new-privileges` off | exceptions verified in `docker inspect` (`inspect-after-lab/priv-escalation.json`); container exits at baseline (`exec /entrypoint.sh`: CRLF line endings in the Windows checkout) |
| blind-sqli-1, blind-sqli-dark-side, sql-injection, sqli-lab | — | N/A | — | — | — | standard | image does not build at baseline |
| crypto-starter | — | N/A | — | — | — | standard | Python syntax error at baseline |
| hackers-haven-sqli, reviewed-web-server-side-template-injection-4f07742e | — | N/A | — | — | — | standard | no HTTP answer at baseline (handler raises on `GET /`) |
| broken-aes, caesars-cipher, digital-footprint, forensic-file-analysis, test-dup-a, test-dup-b | root | ✅ (same as baseline) | — | not tested | — | standard | unsolvable at baseline: registered `flag_hash` is not a SHA-256 |

Summary:

- **`standard` on all 32 templates: no regression.** The per-template result (build, running,
  ports, flag location) is identical to the baseline; all 6 probed exploits still return the flag;
  no permission / read-only errors in any container log.
- **`strict` on the 18 working labs: all 18 still start, answer, contain their flag, and the 6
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
