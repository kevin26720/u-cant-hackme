# Test report — Docker infrastructure for challenges and platform services

Scope: the Docker layer that hosts the challenges and runs the platform services (branch
`infra-docker-hardening`). Out of scope: frontend code, authentication/user data, and the VPN
(stubbed as `fakeVPN` in Go tests; used as-is in end-to-end tests, never tested itself).

All evidence paths are relative to `docs/infra-docker/evidence/`. Final campaign: `phase7/`, run
2026-11-15 21:28–22:29 UTC by `scripts/infra-tests/run-all.sh` (summary: `phase7/SUMMARY.txt`),
after the 14 broken challenges were fixed (Phase 7, section 4.10); two re-runs after the last fix are
cited where they apply. The previous full campaign (Phase 6, before the fixes) is kept in `phase6/`
(summary: `phase6/SUMMARY.txt`); earlier phases keep their own evidence (`phase0/` … `phase5/`).
Every cited path is checked by `scripts/infra-tests/check-report-links.sh`.

## 1. Environment

| Item | Value |
|---|---|
| Host | Windows 11, Docker Desktop, engine 29.8.2 (WSL2 kernel 6.18), iptables firewall backend |
| Docker VM | 7 747 MiB RAM, 16 CPUs |
| Stack | `docker-compose.yml`, local configuration (data services publish debugging ports on 127.0.0.1) |
| Go tests | `golang:1.27-alpine` container; throw-away Postgres 16 (`ctf-test-pg`) |
| Node tests | `node:22-bookworm-slim` container |
| Image scanner | Trivy 0.76.2 |

Reproduce: `scripts/infra-tests/run-all.sh` (≈ 1 h since Phase 7: every lab is triaged under both
profiles and integration-tested). Suites individually: `check-flag-labels.sh` (lab labels), `go-test.sh` (UT),
`node-test.sh` (RW), `svc-checks.sh` (SVC), `inf-checks.sh` (INF), `triage-labs.sh` (TR),
`challenges/e2e/labs.sh`, `shared.sh`, `flags.sh` (E2E), `sec-probes.sh` (SEC), `it-test.sh` (IT),
`LOAD_N=5,10,20,40 it-test.sh -run TestIntegrationLoad -v ./internal/labs/` (LOAD),
`scan-base-images.sh` (Trivy).

## 2. Summary

| Suite | What it proves | Result | Evidence |
|---|---|---|---|
| UT | lifecycle, profiles, flags, scanner labels, capability allowlist (mocked Docker) | 105/105 PASS, 0 skipped | `phase7/ut-go-test.txt` |
| RW | review-worker base-image rule | 18/18 PASS; end-to-end probe PASS | `phase7/rw-node-test.txt`, `phase5/review-probe.txt` |
| SVC | every service works after hardening | 20/20 PASS before and after LOAD | `phase7/svc-checks.txt`, `phase7/svc-checks-after.txt` |
| INF | app service hardening, networks, ports, isolation | 101 PASS, **3 FAIL** (F2, local configuration only) | `phase7/inf-checks.txt` |
| LBL | every repo lab: valid SHA-256 `flag_hash`, `flag_base` hashes to it, standard `ctf-init.sh`, LF | 28/28 | `phase7/check-flag-labels.txt` |
| TR | every challenge: start, reachability, flag, applied hardening, intended exploit | **32/32 start, answer and hold the right flag under both profiles** (14 broken at baseline); **intended exploit PASS for all 32 under both profiles** (campaign: 25 probed, 1 FAIL under `strict` = priv-escalation, fixed and re-run; the last 7 probes added afterwards, run separately) | `phase7/triage-standard.txt`, `phase7/triage-strict.txt`, `phase7/priv-escalation-retest-strict.txt`, `phase7/triage-probes7-standard.txt`, `phase7/triage-probes7-strict.txt` |
| E2E | API + real VPN tunnels | `labs.sh` **32/32** (campaign run 31/1: the script probed HTTP on priv-escalation's SSH port; script fixed, re-run 32/0); `shared.sh` 23/23; `flags.sh` 18/18 | `phase7/e2e-labs-rerun.txt`, `phase7/e2e-labs.txt`, `phase7/e2e-shared.txt`, `phase7/e2e-flags.txt` |
| SEC | isolation and limits from inside real labs | 38 PASS, **4 FAIL** (F1, F3) + 1 port-scan finding (F1) | `phase7/sec-probes.txt` |
| IT | real daemon through the socket proxy | 28/28 labs + shared PASS, nothing left behind | `phase7/it-test.txt` |
| LOAD | simultaneous starts with capacity control on | 0 non-capacity failures, 0 leftovers, 7 capacity rejections at N=40 (lower bound: see 4.9) | `phase7/load-test.txt` |
| LOAD-SHARED | many players on ONE shared lab | up to 200 players: one container, 0 errors, lab alive, 15 MiB / 1 PID; p95–p99 of 1–2 s from ≈ 50 players (lab's single-threaded web server, see 4.9b). **Phase 8A:** listen backlog 5 → 128 in 16 labs: 0 errors and p99 ≤ 77 ms at 200 players (section 8.1) | `phase7/load-shared-realistic.txt`, `phase7/load-shared-stress.txt`, `phase7/load-shared-ssti.txt`, `phase8/load-shared-basic-web-realistic-after.txt` |

## 3. Before / after

### 3.1 App services (`docker inspect`)

| Service | Before (Phase 0) | After |
|---|---|---|
| backend | root, Docker default capabilities, writable, no limits, on the single shared network | `cap_drop ALL`, nnp, read-only + tmpfs, 1 CPU / 512M (= swap) / 256 PIDs; app + data + docker_control |
| frontend | root, defaults, no limits | user `node`, `cap_drop ALL`, nnp, read-only, 1 CPU / 512M / 256; app only |
| review-worker | node, defaults, no limits | `cap_drop ALL`, nnp, read-only, 0.5 CPU / 256M / 128; data + app (egress) |
| postgres | root, defaults, no limits | `cap_drop ALL` + 5 caps, nnp, read-only, 1 CPU / 1G / 256; data only |
| rabbitmq | root, defaults, no limits | `cap_drop ALL` + 5 caps, nnp, read-only, 1 CPU / 512M / 512; data only |
| minio | 65532, defaults, no limits, `:latest` | `cap_drop ALL`, nnp, read-only, 0.5 CPU / 512M / 256; data only; digest-pinned |
| logto | root, defaults, no limits, `:latest` | `cap_drop ALL`, nnp, **not** read-only, 1 CPU / 768M / 256; app + data; digest-pinned |
| dockerproxy | root, defaults, on the shared network, untagged | `cap_drop ALL`, nnp, read-only, 0.5 CPU / 128M / 128; internal network shared only with the backend; digest-pinned |
| VPN nodes, haproxy, pki-init | VPN nodes already hardened | unchanged (out of scope) |

Evidence: `phase0/inspect-before-summary.txt`, `phase0/inspect-before/`, `phase4/inspect-after-summary.txt`, `phase4/inspect-after/`.

### 3.2 A dedicated lab container (`idor-user-vault`)

| Field | Before | After |
|---|---|---|
| CapDrop / CapAdd | none / none (Docker's default set: 14 capabilities) | `ALL` / `NET_BIND_SERVICE` |
| SecurityOpt | none | `no-new-privileges:true` |
| Memory / MemorySwap | 128 MiB / **256 MiB** | 128 MiB / 128 MiB |
| PidsLimit | 512 | 512 |
| Base image | python:3.11.9-slim-bookworm (11 CRITICAL / 59 HIGH fixable) | python:3.11-slim-bookworm (0 fixable in OS/runtime) |
| Flag | static, written in the image | per instance, tmpfs `/run/ctf` (`mode=1777`, noexec, nosuid, nodev, 1 MiB) |

Evidence: `phase0/inspect-before-lab/idor-user-vault.json`, `phase7/inspect-lab/idor-user-vault.json`.

## 4. Test cases

Every row: ID · objective · procedure · expected · actual · result · evidence.

### 4.1 UT — unit tests (Go, mocked Docker)

Procedure for all rows: `scripts/infra-tests/go-test.sh -count=1 -v ./...` (fakeDocker + fakeVPN + test Postgres). The suite has 105 tests; the rows below are the ones written for this work.

| ID | Objective | Procedure (test functions) | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| UT-01 | Dedicated lab is isolated | `TestStartLabCreatesIsolatedDedicatedContainer` | build context from `LABS_PATH`; no host port; labels; template limits; standard profile; lease recorded; network attached to VPN; ACL synced | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-02 | Nothing left on failure | `TestStartLabRollsBackWhenContainerCreationFails`, `TestStartLabBuildFailureCreatesNothing` | network removed and detached; no lease; nothing created on a build error | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-03 | Shared lifecycle | `TestSharedLabRunsOnceAndIsHardened`, `TestSharedLabRejoinDuringGraceReusesContainer`, `TestSharedLabDeadContainerIsRecreated` | one strict container; parked after the last user; reaped after grace; reused during grace; recreated if dead | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-04 | Teardown paths | `TestDestroyDedicatedRemovesContainerAndNetwork`, `TestExpireOnceRemovesTheExpiredContainer`, `TestReconcileRemovesOnlyOrphans`, `TestLogsOwnerReadsDedicatedButNotShared` | container and network removed; only orphans reconciled; shared logs 403 | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-05 | Spec builder | `TestBuildSpecStandardProfile`, `…StrictProfile`, `…Exceptions`, `…StrictKeepsDeclaredTmpfs`, `…Ports`, `…FlagTmpfsAndEnv` | `cap_drop ALL`; nnp; `MemorySwap=Memory`; no host mounts; PIDs 512/256; read-only only when strict; flag tmpfs options | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-06 | Capability allowlist | `TestBuildSpecRejectsDangerousCapabilities`, `TestBuildSpecRejectsBadProfileAndTmpfs`, `TestStartLabRefusesForbiddenCapability` | SYS_ADMIN, NET_ADMIN, NET_RAW, SYS_PTRACE, SYS_MODULE, ALL rejected; bad tmpfs paths rejected; nothing built | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-07 | Profile decision | `TestEffectiveProfile`, `TestStartLabAppliesTemplateExceptions`, `TestUpdateTemplateHardening` | shared → strict, exceptions ignored; dedicated keeps declared exceptions; repo labs not editable through the API; uploads editable within the allowlist | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-08 | Scanner labels | `TestParseDockerfileHardeningDefaults`, `…HardeningLabels`, `TestSyncStoresHardeningAndKeepsShared`, `TestParseDockerfileFlagBase` | labels parsed; invalid values dropped; `shared` survives a rescan; `ctf.flag_base` → dynamic | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-09 | Flag generation | `TestGenerateAddsRandomSuffixInsideBraces`, `TestGenerateIsUniqueOverManyRuns` | `base_<16 hex>`; 2 000 draws unique | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-10 | Flag validation | `TestDynamicSubmitAcceptsOnlyOwnContainerFlag`, `TestDynamicSubmitUnknownTemplate`, `TestStaticTemplateIgnoresInstanceFlags` | own flag accepted once; other user's, static and wrong flags → same `400 Incorrect flag`; static templates unchanged | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-11 | Flag delivery | `TestDynamicLabGetsItsOwnFlagPerStart`, `TestStaticLabGetsNoFlagEnv`, `TestDynamicLabWithoutBaseCreatesNothing`, `TestSharedDynamicLabSharesOneFlagPerContainer` | `CTF_FLAG` + tmpfs; hash on the lease; new flag per start; shared: one flag per container, new one when recreated | as expected | PASS | `phase7/ut-go-test.txt` |
| UT-12 | Upload flag mode | `TestReadsCTFFlag` | upload reading `CTF_FLAG` → dynamic, otherwise static | as expected | PASS | `phase7/ut-go-test.txt` |

### 4.2 RW — review-worker base-image rule

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| RW-01..17 | Rule cases: accepted `FROM` forms (allowlisted, prefixes, case, digest after tag, `--platform`, earlier stage, `scratch`) and rejected ones (not listed, no tag, `latest`, digest only, `ARG`, unknown flag, no `FROM`, stage before definition); multi-stage; CRLF/continuations; Dockerfile detection; blocking verdict without LLM listing the allowed images; allowed upload continues; container upload without/unreadable Dockerfile blocked; download challenge not blocked | `scripts/infra-tests/node-test.sh` (`review-worker/test/checks.test.js`) | every case as specified | 17/17 | PASS | `phase7/rw-node-test.txt` |
| RW-18 | Every lab in the repository uses allowed images | same, test `every labs/*/Dockerfile…` | 0 violations | 0 | PASS | `phase7/rw-node-test.txt` |
| RW-E2E | The running worker applies the rule | `review-probe.js`: two review requests published to RabbitMQ in the backend's format (`FROM php:5.6-apache` / `FROM python:3.11-slim-bookworm`), job events read back | first: `invalid`, blocking `imagen_base`, no `deepseek` stage; second: reaches DeepSeek | as expected | PASS | `phase5/review-probe.txt` |

### 4.3 SVC — services work after hardening

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| SVC-01..12 | Every compose service is running | `svc-checks.sh`: `docker inspect` State.Running | 12 running | 12 | PASS | `phase7/svc-checks.txt` |
| SVC-13 | Login works | admin login through the API (backend → Logto → Postgres) | token | token | PASS | `phase7/svc-checks.txt` |
| SVC-14..16 | API and frontend | `/api/labs/templates` on the backend and through the frontend proxy; `/login` page | 200 | 200 | PASS | `phase7/svc-checks.txt` |
| SVC-17 | PKI writes (read-only backend) | `POST /api/vpn/generate` | 201 | 201 | PASS | `phase7/svc-checks.txt` |
| SVC-18 | MinIO | download an artifact of a download challenge | 200 | 200 | PASS | `phase7/svc-checks.txt` |
| SVC-19 | RabbitMQ | `review_requests` has a consumer | ≥ 1 | 1 | PASS | `phase7/svc-checks.txt` |
| SVC-20 | Docker API through the proxy | backend → `dockerproxy:2375/images/json` | answers | answers | PASS | `phase7/svc-checks.txt` |
| SVC-AFTER | Same 20 checks after LOAD | `svc-checks.sh` | 20 ok | 20 ok | PASS | `phase7/svc-checks-after.txt` |

### 4.4 INF — app service hardening and isolation

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| INF-svc (8 services × 10) | Each service matches the hardening table | `inf-checks.sh`: `docker inspect` of cap_drop, cap_add, nnp, read-only, user, memory = swap, PIDs, CPUs, privileged, networks | match `APP_SERVICES_HARDENING.md` | 80/80 | PASS | `phase7/inf-checks.txt` |
| INF-net | Networks | `docker network inspect` | docker_control internal with only proxy + backend; subnets 172.30.0.0/24, 172.31.0.0/24, 172.31.1.0/24 | as expected | PASS | `phase7/inf-checks.txt` |
| INF-ports | Published ports | `HostConfig.PortBindings` of every service | only 3000 and 1194 on 0.0.0.0; the rest on 127.0.0.1 | as expected | PASS | `phase7/inf-checks.txt` |
| INF-iso-name | Frontend → data services and Docker API by name | `nc -z` from the frontend container | blocked | blocked (4/4) | PASS | `phase7/inf-checks.txt` |
| INF-iso-ip-proxy | Frontend → Docker API by IP | same, by IP | blocked | blocked | PASS | `phase7/inf-checks.txt` |
| INF-iso-ip-data | Frontend → Postgres, MinIO, RabbitMQ by IP (local configuration) | same, by IP | blocked | **reachable** (3/3) | **FAIL** (F2) | `phase7/inf-checks.txt` |
| INF-iso-ip-data-server | Same with `docker-compose.server.yml` | stack brought up with the override, same probes, then restored | blocked; only 3000/1194 published; services working | blocked (4/4); only 3000/1194; svc-checks 20/20 | PASS | `phase4/network-isolation-server.txt`, `phase4/server-override-svc-checks.txt` |
| INF-egress | Docker API proxy has no outbound access | `wget 1.1.1.1` from the proxy | fails | fails | PASS | `phase7/inf-checks.txt` |

### 4.5 TR — every challenge (`triage-labs.sh`)

Procedure: each template started through `POST /api/labs/start` with a real OpenVPN client; every
declared port probed through the tunnel; flag read inside the container and compared with the
instance hash (dynamic) or the registered hash (static); hardening read back with `docker inspect`;
write probe as the runtime user; intended exploit for all 32 labs (`exploit-probes.sh`; the labs
fixed in Phase 7 and the last 7 probed are solved by `lab-solvers.py`, run in a python container that shares the VPN client's
network namespace, and priv-escalation by a real SSH login + SUID escalation); container logs
scanned for `read-only file system` / `permission denied` / `operation not permitted`.

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| TR-01 | Every template works under `standard` (32) | as above | builds, stays up, answers through the VPN, holds the instance (or registered) flag | 32/32 (at baseline: 18); 0 permission errors | PASS | `phase7/triage-standard.txt` |
| TR-02 | Every template survives `strict` (32) | as above, template forced to `strict` for the run and restored | as TR-01, plus exploits still work | 32/32 start, answer and hold the flag; priv-escalation's SSH port did not open (sshd: `Missing privilege separation directory: /run/sshd`, hidden by the `/run` tmpfs) → fixed in its entrypoint, re-run PASS (22=tcp, 80=200, exploit ok); file-upload: upload directory read-only (known, ⚠️) | PASS after fix | `phase7/triage-strict.txt`, `phase7/priv-escalation-retest-strict.txt`, `phase7/priv-escalation-retest-standard.txt` |
| TR-03 | Intended exploit works and returns this instance's flag | `exploit-probes.sh` through the VPN: the 10 of Phase 6 + ssrf-internal-probe + the 14 fixed labs | each returns this instance's flag (static flag for the uploaded SSTI lab) | `standard` 25/25; `strict` 24/25 in the campaign (priv-escalation, see TR-02), 25/25 after the fix | PASS after fix | same |
| TR-05 | Exploit probes for the 7 labs that had none | same procedure, run after the campaign: endpoint-enumeration (recon chain robots.txt → sitemap → API index → debug endpoint), security-headers-audit (forged `role=admin` cookie), xxe-file-disclosure (external entity), ssti-template-vault and 2 uploaded SSTI labs (Jinja2 → RCE), reviewed-portal (path traversal `....//`) | each returns its flag | 7/7 under both profiles. First run 6/7: the endpoint-enumeration *probe* did not follow the API index's relative endpoint list (probe bug, fixed; lab unchanged) | PASS | `phase7/triage-probes7-standard.txt`, `phase7/triage-probes7-strict.txt`, `phase7/triage-endpoint-enumeration-standard.txt`, `phase7/triage-endpoint-enumeration-strict.txt` |
| TR-04 | Per-instance flag hygiene in the fixed labs | triage `dyn:` column | `CTF_FLAG` absent from PID 1; flag file mode as declared | env 0 in all 13; 444 (600:root for priv-escalation, command-injection, file-upload) | PASS | `phase7/triage-standard.txt` |

With TR-05, every one of the 32 container challenges has been solved through the VPN with its
intended exploit, under both profiles. These probes are part of `triage-labs.sh` from now on.

Applicability matrix (condensed; full table with notes: `HARDENING_MATRIX.md`):

| Lab(s) | `standard` | `strict` (if shared) | Exploit probed | Exceptions |
|---|---|---|---|---|
| basic-web, command-injection, csrf-account-takeover, idor-user-vault, insecure-deserialization, jwt-bypass, prompt-injection-01, rce-chain-final, xss-attack, ssrf-internal-probe | ✅ | ✅ | ✅ both profiles | — |
| blind-sqli-1, blind-sqli-dark-side, sql-injection, sqli-lab, hackers-haven-sqli, crypto-starter, caesars-cipher, broken-aes, digital-footprint, forensic-file-analysis, test-dup-a, test-dup-b, reviewed-web-server-side-template-injection-4f07742e (fixed in Phase 7) | ✅ | ✅ | ✅ both profiles | — |
| file-upload | ✅ | ⚠️ upload directory read-only (needs `ctf.tmpfs=/app/uploads`) | ✅ both profiles (path traversal) | — |
| priv-escalation (fixed in Phase 7) | ✅ | ✅ after the `/run/sshd` fix (must not be shared: the exploit gives root in the container) | ✅ both profiles (SSH + SUID) | `SETUID, SETGID, SYS_CHROOT, CHOWN, DAC_OVERRIDE, AUDIT_WRITE, KILL`; nnp off; verified in `docker inspect` |
| endpoint-enumeration, security-headers-audit, ssti-template-vault, xxe-file-disclosure, reviewed-agua…-bf4f0ab4, reviewed-cyberreport…-de14f621, reviewed-portal…-85827ecf | ✅ | ✅ | ✅ both profiles (TR-05) | — |

### 4.6 E2E

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| E2E-LABS | Every container template, end to end | `challenges/e2e/labs.sh`: start via API, HTTP through the VPN (any declared port), flag in the container equals the instance hash (or the registered one), stop | 32 ok | campaign: 31 ok, 1 FAIL (priv-escalation: HTTP probe sent to its first port, 22/SSH; test bug); after fixing the script: 32 ok, 0 FAIL | PASS | `phase7/e2e-labs-rerun.txt`, `phase7/e2e-labs.txt` |
| E2E-SHARED | Shared lab | `shared.sh`: two users, one container, both reach it, strict, ACL rule per tunnel, logs hidden, same flag, grace period, reaping | 23 ok | 23 ok | PASS | `phase7/e2e-shared.txt` |
| E2E-FLAGS | Per-instance flags | `flags.sh`: two throw-away users, two starts, cross submissions | different flag per start; other user's and static flags 400; own 201 once; `CTF_FLAG` not in the process; flag not in logs | 18 ok | PASS | `phase7/e2e-flags.txt` |

`labs.sh` per lab: 12 ok at baseline (it only read `/flag.txt`); 18 ok in Phase 6 (it also reads
the flag from the process environment and from `/run/ctf`, and compares with the instance hash; the
14 FAIL were exactly the 14 broken labs); **32 ok in Phase 7**, after fixing those 14.

### 4.7 SEC — isolation and limits, from inside real labs

Procedure for all rows: `sec-probes.sh`. Two throw-away users with real VPN tunnels each start a lab
through the API (`idor-user-vault` = lab A, `csrf-account-takeover` = lab B); the three VPN nodes
are attached to both lab networks, as in production. Probes run inside lab A **as root**
(`docker exec -u 0`). TCP results: *open*, *refused* (a route exists, port closed), *timeout*
(blocked). Evidence for every row: `phase7/sec-probes.txt` (route table: `phase7/sec-lab-route.txt`).

| ID | Objective | Procedure | Expected | Actual | Result |
|---|---|---|---|---|---|
| SEC-01 | Lab A → lab B | TCP 80 to lab B's IP | timeout | timeout | PASS |
| SEC-02 | Lab A → VPN node on its own network | TCP 1194 to the node's IP on lab A's network | timeout | **open** | **FAIL** (F3) |
| SEC-03 | Lab A → another user's tunnel | TCP 22 to user B's 10.8.x address | timeout | timeout | PASS |
| SEC-04..06 | Lab A → backend, frontend, haproxy (app_network) | TCP to each service IP | timeout | timeout | PASS |
| SEC-07 | Lab A → Postgres (data_network) | TCP 5432 | timeout | timeout | PASS |
| SEC-08 | Lab A → Docker API proxy (docker_control) | TCP 2375 | timeout | timeout | PASS |
| SEC-09 | Lab A → its gateway (Docker host) | TCP 80 to 172.20.N.1 | timeout | **refused** | **FAIL** (F1) |
| SEC-09b/c | Gateway → ports published on 0.0.0.0 | TCP 3000, 1194 | timeout | timeout | PASS |
| SEC-09d/e | Gateway → ports published on 127.0.0.1 | TCP 4000, 5432 | timeout | **refused** | **FAIL** (F1) |
| SEC-09-scan | Host services reachable from a lab | TCP 1–1024 + common ports to the gateway, from a lab (`phase6/sec-gateway-portscan.txt`) | none open | **111 open** (rpcbind of the Docker VM), 1 035 refused | **FAIL** (F1) |
| SEC-10 | Lab A → internet | TCP 443 to 1.1.1.1 | timeout | timeout | PASS |
| SEC-11/12 | Name resolution from the lab | `getent hosts host.docker.internal`, `example.com` | not resolvable | not resolvable | PASS |
| SEC-13 | Lab B → lab A | TCP 80 | timeout | timeout | PASS |
| SEC-14/15 | Capability bounding set | `CapBnd` in `/proc/1/status` (also meaningful for non-root labs) | `0x400` (NET_BIND_SERVICE only) | `0x400` both labs | PASS |
| SEC-16 | No new privileges | `NoNewPrivs` in `/proc/1/status` | 1 | 1 both | PASS |
| SEC-17a/b | Root cannot use dropped capabilities | `mount -t tmpfs`; `chown` to another uid | denied | denied | PASS |
| SEC-18 | No swap | `memory.swap.max` of the lab cgroup | 0 | 0 | PASS |
| SEC-19 | Memory limit | `memory.max` | 134217728 | 134217728 | PASS |
| SEC-20 | PID limit | `pids.max` | 512 | 512 | PASS |
| SEC-21 | Memory exhaustion | allocate without bound in Python | OOM inside the cgroup | exit 137; `oom_kill` 0 → 1 | PASS |
| SEC-22 | Lab after the OOM | HTTP through the VPN | 200 | 200 | PASS |
| SEC-23 | PID exhaustion | 700 threads (limit 512) | capped at 512 | 510 created, 190 refused, peak 512 | PASS |
| SEC-24 | Lab after the thread bomb | HTTP through the VPN | 200 | 200 | PASS |
| SEC-23b | Process bomb | 700 `sleep` processes | contained in the lab | this run: memory limit reached first, the lab's main process OOM-killed (lab down); previous run (`phase6/dev-sec-probes.txt`): capped at 512 PIDs (510/190) with the lab up | PASS (contained; L5) |
| SEC-25/25b | Host and the other lab after the process bomb | backend API; lab B through user B's tunnel | unaffected | backend 200; lab B 302 (its normal answer) | PASS |
| SEC-26..29 | Shared (strict) container | shared `basic-web`: write as root to `/app`, `/etc`; run a binary from `/tmp`; `CapBnd`, `NoNewPrivs`, `pids.max` | read-only; noexec; `0x400`, 1, 256 | as expected | PASS |
| SEC-30 | Shared container → backend | TCP 4000 | timeout | timeout | PASS |

### 4.8 IT — Go integration tests (real daemon, through the socket proxy)

Procedure for all rows: `it-test.sh` runs the tests with build tag `integration` in a container on
the internal `docker_control` network (`DOCKER_HOST=tcp://dockerproxy:2375`; no raw Docker socket,
so it also proves the proxy's restricted API is enough for the lifecycle). Templates are loaded by
the real scanner from `labs/`; VPN: `fakeVPN`.

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| IT-LABS (×28: every repo lab, the 13 fixed in Phase 7 included) | Real container matches the profile; per-instance flags | `TestIntegrationLabs/<lab>`: `StartLab`; `docker inspect` (caps, nnp, read-only, PIDs, memory = swap, CPUs, no ports/mounts, flag tmpfs iff dynamic, internal lab network in 172.20/16, running); flag read in the container vs hash; `Destroy`; dynamic labs: second start and a second user, cross submission | spec as declared; flag = instance hash; container and network gone; flags differ; other user's flag 400, own accepted | 28/28 (priv-escalation re-run after its last fix: PASS, `phase7/it-test-priv-escalation-rerun.txt`) | PASS | `phase7/it-test.txt` |
| IT-SHARED | Shared container on the real daemon | `TestIntegrationSharedStrict`: two users on shared `basic-web`, write test, `Destroy` + reaper | one container and flag; strict spec; root fs not writable; removed after grace | as expected | PASS | `phase7/it-test.txt` |
| IT-CLEAN | Tests leave nothing behind | count of containers labelled with the test templates and of new lab networks, before/after | 0 | 0 | PASS | `phase7/it-test.txt` |

### 4.9 LOAD — simultaneous starts (task 18)

Procedure: `TestIntegrationLoad`. N users with an active (fake) VPN session start `idor-user-vault`
(128 MiB, 0.5 CPU, dynamic flag) at the same instant through the real daemon and the socket proxy,
with the capacity controller ON (same settings as `docker-compose.yml`: 80 %, reserve 6 144 MiB /
2 CPU, CPU overcommit 2.5). Image cache warmed first. Then every lab is destroyed and leftovers are
counted. `docker stats` of every container sampled every 3 s (`phase7/load-docker-stats.txt`).
Budget computed by the platform on this host: RAM 7 747 MiB → 4 261 MiB for labs; 16 CPUs → 10.8 CPU
(× 2.5 overcommit) → at most 33 labs of 128 MiB.

Expected for every N: no start fails for a reason other than capacity; rejections (503) only when
the budget is exceeded; no container or network left after teardown.

| ID | N | Started | 503 (capacity) | Other failures | p50 | p95 | max | Median service time | Teardown | Leftovers | Result | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| LOAD-05 | 5 | 5 | 0 | 0 | 0.86 s | 1.15 s | 1.49 s | 300 ms | 27 s | 0 / 0 | PASS | `phase7/load-test.txt` |
| LOAD-10 | 10 | 10 | 0 | 0 | 1.45 s | 2.63 s | 3.01 s | 290 ms | 54 s | 0 / 0 | PASS | `phase7/load-test.txt` |
| LOAD-20 | 20 | 20 | 0 | 0 | 2.89 s | 5.78 s | 6.23 s | 301 ms | 1 min 48 s | 0 / 0 | PASS | `phase7/load-test.txt` |
| LOAD-40 | 40 | 33 | 7 | 0 | 5.13 s | 9.58 s | 10.24 s | 312 ms | 2 min 59 s | 0 / 0 | PASS | `phase7/load-test.txt` |

Peak while running, measured in the Phase 6 run of the same test (`phase6/load-stats-peaks.txt`; the Phase 7 samples are in `phase7/load-docker-stats.txt`): 32 lab containers in one sample using 454 MiB;
all containers 1 257 MiB; CPU sum 193 % (≈ 2 cores). Services checked again afterwards: 20/20.

**These numbers are a lower bound for production latency.** With `fakeVPN`, two steps that run
inside the same start mutex in production do nothing here: attaching the three VPN nodes to the new
network (`ConnectNetwork`) and rewriting the ACL in the three nodes (`SyncACL`, with a rule set that
grows with the number of running labs); `Destroy` does the same on teardown. The real per-start time
through the API, measured on 83 warm starts of this campaign (`phase6/api-start-ms.txt`, from the
backend's request log), is **p50 852 ms, p95 946 ms** (stop: p50 6.0 s), about 3× the 300 ms service
time above. Because starts are serialised, the expected wait of the last of N simultaneous users is
roughly N × 0.85 s (≈ 34 s for N = 40), and a cold start (image build) inside the same lock would make
everybody behind it wait for the build (L2). Also: the live-usage guard (`RunCapacitySampler`) was not
running in the harness, and the capacity check only saw the test database's leases (the development
stack's own labs, none at the time, would count in production).

### 4.9b LOAD-SHARED — many players on one shared lab

Added after Phase 7. Procedure: `TestIntegrationSharedLoad` (same harness as IT/LOAD: real daemon
through the socket proxy, capacity control on, fakeVPN). The lab is made shared for the run; N users
join it at the same moment; then a generator container on the lab network runs N simulated players
for 30 s (GET `/` in a loop, with 1 s between requests per player, or none for the stress run); the lab
container's memory, PIDs and CPU are sampled every second. Full table and discussion: `CAPACITY.md`.

| ID | Objective | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| LS-01 | N users join one shared lab at once (N = 10…200) | one container, one flag, all joined, capacity counted once | as expected for every N; 200 joins in 1.96 s (fakeVPN) | PASS | `phase7/load-shared-realistic.txt` |
| LS-02 | The shared container survives N players at 1 req/s each (basic-web 10–200; ssti-template-vault 10–100) | no OOM, no crash, answers afterwards, few errors | 0 errors in 15 448 requests; 14–16 MiB of 128/256 MiB; 1 PID of 256; ≤ 8 % CPU | PASS | `phase7/load-shared-realistic.txt`, `phase7/load-shared-ssti.txt` |
| LS-03 | Same, stress (no pause), basic-web 10–100 | as LS-02 | ≈ 1 860 req/s at every N; 2 timeouts in 230 600 requests; CPU ≤ 35 % of its 0.5 core | PASS | `phase7/load-shared-stress.txt` |
| LS-04 | Response time seen by players | median low; note tail latency | median 1–4 ms at every N; **p95/p99 of 1–2 s from ≈ 50 players**: the labs' single-threaded `HTTPServer` (listen backlog 5) drops connections that the client retries after 1 s / 3 s | PASS with finding (F4) | same |
| LS-05 | Nothing left | 0 containers / networks after the users leave and the reaper runs | 0 / 0 for every N | PASS | same |

### 4.10 FIX — the 14 challenges broken at baseline (Phase 7)

The 14 labs listed as broken in `phase0/BASELINE.md` (L1 of the Phase 6 report) were fixed by hand
(owner's decision: not regenerated with DeepSeek). None of them had a prompt in
`challenges/PROMPTS_RETOS_WEB.md`; they came from the platform's earlier in-app generator, and most
of their defects have one root cause: quotes stripped from the generated code (`'' + username + ''`
in SQL, an unterminated string), plus files referenced but never generated and invented "hashes".
Every fix keeps the lab's name, slug, category, difficulty, points and idea; the flag base is the
flag the lab's own code or SOLUTION.md intended, and `ctf.flag_hash` is its SHA-256. SOLUTION.md
and HINTS.json were rewritten where the mechanics changed. All labs: `python:3.11-slim-bookworm`
(except priv-escalation, `ubuntu:22.04`), `standard` profile, non-root user `ctfplayer` (except
priv-escalation), per-instance flag through `ctf-init.sh`, LF line endings.

Procedure for every row: built and run locally like the backend does, under both profiles, then
solved from another container (`lab-solvers.py`); then through the platform: TR (both profiles,
exploit through the VPN), IT, E2E. Evidence for every row: `phase7/triage-standard.txt`,
`phase7/priv-escalation-retest-standard.txt`, `phase7/priv-escalation-retest-strict.txt`,
`phase7/triage-strict.txt`, `phase7/it-test.txt`, `phase7/it-test-priv-escalation-rerun.txt`,
`phase7/e2e-labs-rerun.txt` (the campaign run `phase7/e2e-labs.txt` has the priv-escalation test bug);
labels: `phase7/check-flag-labels.txt`.

| Lab | Broken because | Fix | Flag in the instance | Result |
|---|---|---|---|---|
| blind-sqli-1 | image did not build (`COPY index.html`: file missing); SQL without quotes; hash 56 chars | page and stylesheet written; boolean-blind login (only success/failure); DB created at start | admin password (seed hook) | PASS |
| blind-sqli-dark-side | did not build (`COPY db.sql` missing); ran `python -m http.server` instead of the app; hash 33 chars | runs `app.py`; blind login; the flag sits in a table the app never queries (schema must be enumerated) | `shadow_messages` row (seed hook) | PASS |
| sql-injection | `setup_db.py` wrote `/app/database.db` while the build stage worked in `/build` (build failed) | single stage (the "builder" only pre-built the DB); DB created at start | `secrets` table (seed hook) | PASS |
| sqli-lab | `setup_db.py` syntax error; the app used a parameterised query (not vulnerable at all); hash 31 chars | login greets the user found → UNION-based extraction | admin password (seed hook) | PASS |
| hackers-haven-sqli | two `do_GET` methods (the second replaced the first: `GET /` raised); SQL without quotes; no database; hash 32 chars | one handler; session cookie; `/admin` only for the admin row (login bypass) | admin panel reads `/run/ctf/flag` | PASS |
| crypto-starter | `SyntaxError` (line 16); "hash" was MD5("password") | ROT13 of the flag on the page + encryption oracle | ciphertext built at start | PASS |
| caesars-cipher | hash 32 chars; the page showed a fixed unrelated string | Caesar with a random shift per start + chosen-plaintext oracle | ciphertext built at start | PASS |
| broken-aes | key random **per request** (unsolvable even with a valid hash); hash 30 chars | AES-128-ECB, key random per start, oracle `ECB(data ‖ secret)`: byte-at-a-time attack | oracle secret | PASS |
| digital-footprint | `document.pdf` was a 118-byte text file; hash 34 chars (with `g`–`n`) | real one-page PDF generated in memory; flag in the `Subject` metadata as a PDF hex string (validated with pypdf) | PDF built at start | PASS |
| forensic-file-analysis | `log.txt` not copied into the image; hash 24 chars | 400-line log generated at start with one ROT13 line | log built at start | PASS |
| test-dup-a | `/` answered 404; hash 37 chars | index page; request log with the flag as one client's User-Agent | log built at start | PASS |
| test-dup-b | hash 32 chars; flag only compared against a query string | access log where a "tracking pixel" exfiltrates the hex-encoded flag in out-of-order chunks | log built at start | PASS |
| priv-escalation | `exec /entrypoint.sh: no such file or directory`: CRLF in the Windows working copy (git had LF) | working copy re-checked out with LF; flag planted by `ctf-init.sh` (root, 600) instead of the image; `mkdir -p /run/sshd` in the entrypoint (needed under `strict`, see TR-02) | `/root/flag.txt` → `/run/ctf/flag` | PASS (SSH + SUID exploit, both profiles) |
| reviewed-web-server-side-template-injection-4f07742e | every page raised `KeyError` (`str.format()` on a page with CSS braces) | the 4 placeholders replaced explicitly; uploaded lab, stays static (hash verified: SHA-256 of the flag it writes) | static `/flag.txt` | PASS (SSTI → RCE) |

Bugs in labs that already worked, fixed in the same phase:

| Lab | Bug | Fix | Verified |
|---|---|---|---|
| command-injection | `ping` not installed, so the legitimate use failed (the injection worked) | `iputils-ping` installed; its file capability `cap_net_raw=ep` removed (with `cap_drop ALL` the kernel refuses to exec a binary whose file capabilities exceed the bounding set); ping uses unprivileged ICMP sockets | `[legit] 2 packets transmitted, 2 received`, both profiles (TR) |
| file-upload | upload endpoint raised `TypeError` (`cgi.FieldStorage` on Python 3.11); it did not even check the Content-Type its description talks about | multipart parsed with `email.parser`; non-`image/*` Content-Type rejected (the intended weakness: only the header is checked); 1 MB limit | `[upload] Uploaded: probe.png` + path traversal, both profiles (upload directory read-only under `strict`, as before) |

Task 7 — multi-stage builds where there is a real build step (`phase7/multistage-sizes.txt`):

| Lab | Change | Image size | Verified |
|---|---|---|---|
| rce-chain-final | `tsc` build in a builder stage; final stage: `dist/`, `public/`, production `node_modules` | 522 MB → 379 MB | exploit through the VPN, both profiles; IT PASS |
| ssrf-internal-probe | same; the old `COPY . .` also shipped the sources, the writeup and the Dockerfile (with the flag base) in the image | 484 MB → 353 MB | exploit (new probe) through the VPN, both profiles; IT PASS |
| sql-injection | the existing "multi-stage" only pre-built the database (and failed): collapsed to one stage | — | as above |
| priv-escalation | keeps its existing builder stage (users, sshd config); not changed | — | — |

## 5. Base images (Trivy)

Scan of 18 candidates with Trivy 0.76.2 (HIGH/CRITICAL), run without access to the Docker daemon
(`phase5/trivy/summary.tsv`, `phase5/trivy-extra/summary.tsv`, raw reports `*.json.gz`). Policy:
allowed when no fixable HIGH/CRITICAL is in the OS or the language runtime; fixable findings only in
bundled packaging tooling (npm, setuptools' vendored libraries) are accepted and recorded. Full
table and reasons: `BASE_IMAGES.md`.

| Image | Fixable CRITICAL / HIGH | Where | Decision |
|---|---|---|---|
| python:3.11-slim-bookworm | 0 / 2 | setuptools vendored libs | allowed |
| python:3.12-slim-bookworm | 0 / 0 | — | allowed |
| node:22-bookworm-slim | 0 / 10 | npm's node_modules | allowed |
| node:24-bookworm-slim | 0 / 6 | npm's node_modules | allowed |
| debian:bookworm-slim, ubuntu:22.04, ubuntu:24.04, alpine:3.21, alpine:3.22 | 0 / 0 | — | allowed |
| python:3.11.9-slim-bookworm (was used by 9 labs) | 11 / 59 | OS | excluded; labs moved to python:3.11-slim-bookworm |
| node:20.18-bookworm-slim (was used by 5 labs) | 7 / 41 | OS + npm | excluded; labs moved to node:22-bookworm-slim |
| node:20-bookworm-slim | 7 / 35 | OS + npm | excluded |
| python:3.13-slim-bookworm | 0 / 5 | installed Python packages | excluded |
| alpine:3.20 / nginx:stable-alpine | 0 / 2 / 0 / 3 | OS (musl / libxslt) | excluded |
| php:8.3-apache-bookworm | 5 / 32 | OS + PHP | excluded |
| node:22-alpine, node:24-alpine | 0 / 10, 0 / 6 | npm | excluded (not needed) |

## 6. Findings and limitations

### 6.1 Failures in the final campaign

| ID | Test | Finding | Severity | Action |
|---|---|---|---|---|
| F1 | SEC-09, 09d, 09e, port scan | A lab reaches the **Docker host** through its network gateway (172.20.N.1); any service the host listens on 0.0.0.0 is reachable from a challenge (rpcbind/111 on the Docker Desktop VM). Ports published by Docker are filtered. | High on a real server (e.g. `sshd`) | Host firewall `iptables -I INPUT -s 172.20.0.0/16 -j DROP` (`SERVER_DEPLOYMENT.md`). A platform-side fix (bridge option `com.docker.network.bridge.inhibit_ipv4`) needs a change to `docker.CreateNetwork`, which was out of bounds; not done, not tested. Owner's decision (Phase 7): the host firewall rule is the fix; no platform change. |
| F2 | INF-iso-ip-data | In the **local** configuration the frontend reaches Postgres/MinIO/RabbitMQ by IP: this engine does not block traffic between non-internal bridge networks, and `data_network` stays non-internal locally to publish debugging ports. | Medium (local only) | Fixed by `docker-compose.server.yml` (verified, INF-iso-ip-data-server). |
| F3 | SEC-02 | A lab reaches the OpenVPN port (1194) of the VPN node attached to its network. Connecting still needs a client certificate and the tls-crypt key. | Low | VPN owner's decision (out of scope): listen only on app_network, or filter 1194 on lab interfaces. Confirmed in Phase 7: documented, no change in this work. |
| F4 | LS-04 | With ≈ 50 or more players on one shared lab, p95/p99 response times reach 1–2 s (median stays 2 ms): the labs use Python's single-threaded `HTTPServer` with a listen backlog of 5, so the kernel drops connections that the client retries after 1 s / 3 s. No errors, no crash. | Low (user experience) | Lab code, out of the infrastructure scope: use `ThreadingHTTPServer` (or a larger `request_queue_size`) in labs meant to be shared by a whole class (`CAPACITY.md`). **Fixed in Phase 8A** for the 16 read-only Python labs: `request_queue_size = 128`, still single-threaded (`ThreadingHTTPServer` was measured and rejected: it does not remove the tail and cuts stress throughput 3–4× under the 0.5 CPU limit; section 8.1). |
| F5 | found during 8C (code review) | The public `GET /api/ranking` (no authentication) returns every ranked user's **email** next to their points. Pre-existing, not introduced by Phase 8. | Medium (personal data exposed to anyone who can reach the frontend) | **Fixed in Phase 8D** (owner's decision): the entry carries `nickname` (`users.nickname`, "anónimo" without one) and no email field; checked by `community.sh` (no `@` and no `email` key in `GET /ranking?limit=500`). The frontend did not use the field. |
| F6 | found during 8D (grep of the public handlers for `email`) | The public `GET /community/posts` and `GET /community/posts/{id}` (the posts feed, no authentication) return each post's and comment's author as `{id, email}`. Pre-existing, not introduced by Phase 8. | Medium (same as F5) | **Fixed in Phase 8E** (owner's decision): `models.AuthorRef` carries `nickname` ("anónimo" without one) instead of `email` for posts and comments; checked by a unit test (no `email` key nor address in the list and the detail) and on the live stack (a temporary post and comment, then removed). The frontend did not display the field. |
| F7 | found during 8H (`tree.sh`: a new player had 401 crates) | Every new user starts with `users.box_credits = 400` (schema default), i.e. about 400 crates: opening crates unlocks almost any challenge, so a player can skip the skill tree's order that 8H enforces. Pre-existing, not introduced by Phase 8. | Medium (game rules: the tree can be bypassed) | **Fixed in Phase 9A** (owner's decision): new users start with 0 credits (schema default and the sign-up insert), existing accounts keep theirs, and the crate formula gives the first crate at 200 points for everybody (it gave one at 0). A new player has 0 crates and only the 3 tree roots open (plus community challenges and easy ones off the tree); checked by `community-quota.sh` and `tree.sh` (section 9.1). |

### 6.2 Not applied (by design or after testing)

| Item | Reason | Evidence |
|---|---|---|
| Logto read-only root fs | copies alteration scripts into its own package tree at start (`EROFS`); rolled back | `phase4/logto-readonly-erofs.txt` |
| Full `cap_drop` for Postgres/RabbitMQ | entrypoints `chown` and drop to the service user (5 capabilities kept) | `APP_SERVICES_HARDENING.md` |
| `no-new-privileges` and full `cap_drop` for priv-escalation | SUID-escalation challenge running sshd (declared exceptions) | `HARDENING_MATRIX.md` |
| Read-only root fs for dedicated labs | labs that write at runtime; per-user disposable containers | `HARDENING_MATRIX.md` |
| Dynamic flags for downloadable challenges and uploaded (reviewed) labs | not containers / not scanner-managed | `DYNAMIC_FLAGS.md` |
| `userns-remap` | conflicts with the socket proxy (and, until Phase 8B, with the `./labs` bind mount) | `SERVER_DEPLOYMENT.md` |

### 6.3 Limitations of the platform measured here

| ID | Limitation |
|---|---|
| L1 | **Resolved in Phase 7.** 14 of the 32 container challenges did not work at baseline (4 did not build, 2 exited, 2 did not answer HTTP, 6 had an invalid `flag_hash`; `phase0/BASELINE.md`). All 14 fixed and verified (section 4.10); `check-flag-labels.sh` now catches an invalid hash before deployment. |
| L2 | `StartLab` holds one mutex for the whole call, including image builds and the VPN network attach / ACL sync: concurrent starts queue (≈ 0.85 s each with warm images, more with a cold build). Owner's decision (Phase 7): no backend change; images are pre-built before the platform opens and after any change in `labs/` (`SERVER_DEPLOYMENT.md`). |
| L3 | `CTF_FLAG` is visible through the Docker API (`docker inspect`) and, for the 4 labs that read it from their environment, in `/proc/<pid>/environ` (`DYNAMIC_FLAGS.md`). |
| L4 | The base-image rule checks the `FROM`, not what a Dockerfile installs on top (`BASE_IMAGES.md`). |
| L5 | A process bomb can get a lab's main process OOM-killed (the lab stays down until restarted). For a shared lab that is a denial of service for its other users until the container is recreated. |
| L6 | Lab containers have no restart policy; a crashed dedicated lab is not restarted automatically. |

### 6.4 Problems found in the environment and in the test tooling (fixed)

- Two environment failures at baseline came from `:latest` images drifting under existing volumes
  (MinIO user change, Logto schema upgrade); the images are now pinned (`phase0/BASELINE.md`).
- `challenges/e2e/labs.sh` used an outdated login field and did not wait for the VPN
  (`phase0/labs-e2e-as-is.txt`, `phase0/labs-e2e-rerun-vpn412.txt`); `lib.sh` broke when the backend
  joined several networks.
- Go tests raced on the first migration of a fresh test database (`-p 1` in `go-test.sh`).
- `shared.sh` must not run with `MSYS_NO_PATHCONV` exported (`phase0/shared-e2e-wrong-env.txt`).
- SEC harness bugs in earlier runs: Git Bash path conversion of `/sys/...` and a missing `pkill`
  (`phase6/sec-probes-run1-harness-bugs.txt`); the fork bomb as first written hit the memory limit
  before the PID limit and killed the lab (`phase6/sec-probes-run2-forkbomb-oom.txt`), which is why
  SEC-23 (threads, PID limit) and SEC-23b (processes) are separate tests.
- The first IT run failed only its global "nothing left on the daemon" check, because the development
  stack reaped a shared container during the test (`phase6/dev-it-test.txt`); the check now counts only
  what the test itself creates.
- Phase 7: `labs.sh` sent its HTTP check to the **first** declared port; priv-escalation declares
  `22,80`, so it failed on SSH (`phase7/e2e-labs.txt`, the only FAIL of the campaign run). It now
  accepts any declared port that answers HTTP; re-run: `phase7/e2e-labs-rerun.txt`.
- Phase 7: the Windows working copy had CRLF in 60 files under `labs/` (git had LF; `core.autocrlf=true`
  checkout from before `.gitattributes`). They were restored from git with LF; `check-flag-labels.sh`
  fails on any CRLF file in a lab.

## 7. Related documents

`HARDENING_MATRIX.md` (per-challenge applicability), `CAPACITY.md` (capacity rules, estimate for the server, shared-lab load), `APP_SERVICES_HARDENING.md` (services,
networks, limits), `DYNAMIC_FLAGS.md`, `BASE_IMAGES.md`, `ISOLATION_POLICY.md`, `STATUS.md`,
`SERVER_DEPLOYMENT.md`.

## 8. Phase 8

Phase 8 adds shared-lab performance (8A), MinIO as the single store of challenges (8B), disabling and
deleting challenges (8C), community uploads (8D, 8E), the skill tree ordered by difficulty (8F), hints
and solutions (8G) and real tree progress (8H). Evidence: `phase8/`. This section grows with each
sub-phase.

### 8.1 8A — shared labs under many players (F4)

**Plan and what changed.** The plan was to switch the 16 read-only Python labs from the single-threaded
`HTTPServer` to `ThreadingHTTPServer`. It was implemented and measured first; it did not remove the
1–3 s tail and made throughput worse, so, after a controlled experiment and the owner's decision, the
16 labs keep one thread and only raise the listen backlog (`request_queue_size` 5 → 128, one line per
lab). The 16 labs: basic-web, idor-user-vault, jwt-bypass, endpoint-enumeration (`socketserver.TCPServer`),
sql-injection, sqli-lab, blind-sqli-1, blind-sqli-dark-side, hackers-haven-sqli, crypto-starter,
caesars-cipher, broken-aes, digital-footprint, forensic-file-analysis, test-dup-a, test-dup-b. Not
changed (owner's scope): xss-attack, file-upload, command-injection, the 4 SSTI labs, priv-escalation
(SSH); xxe-file-disclosure and the Aurelia portal already used `ThreadingHTTPServer`; the Node/Flask
labs are concurrent servers. None of the 16 is shared by default.

**Harness changes.** `TestIntegrationSharedLoad` can now POST a form body (`LOAD_SHARED_BODY`), so
sql-injection runs its SQLite query on every request (a failed login), and it reports CPU throttling of
the lab's cgroup (`cpu_throttled` = periods in which the container hit its CPU quota / periods).
Scripts: `scripts/infra-tests/load-shared-8a.sh <tag>` and `scripts/infra-tests/load-shared-8a-variants.sh`.
Same method as 4.9b otherwise (fakeVPN, one generator container, 30 s per step).

**Why threading was the wrong lever (measured).** The tail comes from the listen queue: with a backlog
of 5, connections arriving in a burst are dropped by the kernel and the client retransmits its SYN after
1 s and 3 s. `ThreadingHTTPServer` keeps the backlog of 5 and costs 4–6× more CPU per request (a thread
per request plus GIL hand-offs); under the lab's 0.5 CPU limit the container is throttled almost all the
time, its accept loop stalls, and the queue overflows more often.

Experiment (`phase8/load-shared-exp-*.txt`, same session, basic-web GET / sql-injection POST):

| Variant | Realistic N=200: p95 / p99, errors | Stress N=100: req/s, p99, errors | Throttled periods (realistic N=200; stress N=100) |
|---|---|---|---|
| v0 `HTTPServer`, backlog 5 (before) | basic-web 1 018 / 2 056 ms, 0 · sql-injection 1 022 / 3 057 ms, 89 | 1 895, 1 033 ms, 0 · 908, 3 068 ms, 133 | 0/172, 0/302 · 0/253, 235/295 |
| v1 `ThreadingHTTPServer`, backlog 5 (the plan) | 83 / 2 064 ms, 0 · 1 030 / 3 283 ms, 100 | 451, 4 099 ms, 71 · 244, 5 110 ms, 209 | 35/251, 295/314 · 78/273, 295/313 |
| **vA `HTTPServer`, backlog 128 (chosen)** | **26 / 54 ms, 0 · 36 / 60 ms, 0** | **1 996, 84 ms, 0 · 1 061, 182 ms, 0** | 0/149, 0/292 · 3/148, 293/293 |
| vB `ThreadingHTTPServer`, backlog 128 | 46 / 125 ms, 0 · 101 / 348 ms, 0 | 486, 371 ms, 0 · 264, 599 ms, 0 | 23/202, 292/292 · 46/292, 293/293 |

Final code, before / threading / after on the same harness (`phase8/load-shared-<lab>-<mode>-{before,threading,after}.txt`):

| ID | Lab, mode | N | Before: p95 / p99, errors | Threading (rejected) | **After (backlog 128)** | Result |
|---|---|---|---|---|---|---|
| LS8-01 | basic-web, 1 req/s per player | 50 | 12 / 1 041 ms, 0 | 14 / 38 ms, 0 | **17 / 41 ms, 0** | PASS |
| | | 100 | 12 / 1 046 ms, 0 | 24 / 1 034 ms, 0 | **17 / 25 ms, 0** | PASS |
| | | 200 | 15 / 1 232 ms, 0 | 1 014 / 2 072 ms, 0 | **25 / 34 ms, 0** | PASS |
| LS8-02 | basic-web, stress | 100 | 1 423 req/s, 1 014 / 1 038 ms, 0 | 489 req/s, 1 018 / 4 096 ms, 62 | **1 974 req/s, 70 / 85 ms, 0** | PASS |
| LS8-03 | sql-injection (POST → SQLite), 1 req/s | 50 | 14 / 1 036 ms, 0 | 56 / 1 019 ms, 0 | **14 / 27 ms, 0** | PASS |
| | | 100 | 210 / 2 052 ms, 6 | 47 / 2 061 ms, 22 | **17 / 30 ms, 0** | PASS |
| | | 200 | 1 009 / 2 076 ms, 59 | 1 043 / 3 290 ms, 70 | **35 / 77 ms, 0** | PASS |
| LS8-04 | sql-injection, stress | 100 | 469 req/s, 46 / 3 072 ms, 200 | 244 req/s, 1 111 / 4 192 ms, 267 | **1 047 req/s, 149 / 175 ms, 0** | PASS |

Every run: one container for all users, lab alive and answering afterwards, no OOM, 1 PID before and after (up to 10 with threading: one thread per request), nothing left
after teardown. Before, the errors were `ConnectionResetError` / `TimeoutError` (dropped connections).
After, under stress the latency grows linearly with N (queueing in a busy single thread: p50 ≈ N × 0.5 ms
for basic-web) instead of jumping to 1–3 s; sql-injection is CPU-bound at its 0.5 CPU limit under stress
(throttled 293/293) but drops nothing. Noise: single 30 s runs vary by ≈ 25 % in throughput (basic-web
stress before: 1 430 req/s here, 1 852 in Phase 7, 1 895 in the experiment).

**Regression checks of the 16 changed labs.**

| ID | Test | Result | Evidence |
|---|---|---|---|
| TR8-01 | triage `standard`: build, answer through the VPN, instance flag, intended exploit | 16/16, exploit 16/16 | `phase8/triage-8a-standard.txt` |
| TR8-02 | triage `strict` (forced, restored) | 16/16, exploit 16/16 | `phase8/triage-8a-strict.txt` |
| E2E8-01 | `labs.sh` (all 32 labs) | 32/32 | `phase8/e2e-labs.txt` |
| E2E8-02 | `shared.sh` (shared lab through the real VPN; uses endpoint-enumeration, changed) | 23/23 | `phase8/e2e-shared.txt` |
| E2E8-03 | `flags.sh` (per-instance flags; uses idor-user-vault, changed) | 18/18, no `e2e_%` users left | `phase8/e2e-flags.txt` |
| IT8-01 | `it-test.sh` (28 repo labs + shared) | 30/30 PASS (as in Phase 7), 0 left | `phase8/it-test.txt` |
| UT8-01 | `go test` (with the harness changes) | 105/105, 0 skipped | `phase8/ut-go-test.txt` |
| LBL8-01 | `check-flag-labels.sh` | 28/28 | `phase8/check-flag-labels.txt` |

Limits: same as 4.9b (fakeVPN, one generator container, GET of one page or one failed login, 30 s per
step). The labs not changed keep the backlog of 5; a class sharing one of them would still see the
F4 tail (none of them is a good candidate for sharing: their exploits change state or run commands).

### 8.2 8F (data step) — jwt-bypass difficulty

The skill tree is reordered by real difficulty later in 8F; this first step only fixes the one label the
owner changed. `labs/jwt-bypass/Dockerfile`: `ctf.difficulty` insane → **medium**, `ctf.category`
crypto → **web**, `ctf.points` 500 → **250** (an `alg: none` JWT bypass is a medium web challenge).
The scanner rewrites `flags.points` at boot, so the change is **retroactive** in the ranking: every user
who already solved jwt-bypass loses 250 points. In the development database nobody had solved it; on a
server with players the ranking changes when the backend restarts (`SERVER_DEPLOYMENT.md`). The flag,
the hardening labels and the lab code are unchanged; the image is rebuilt (the Dockerfile is part of
its content hash).

| ID | Test | Result | Evidence |
|---|---|---|---|
| LBL8-02 | `check-flag-labels.sh` | 28/28 | `phase8/check-flag-labels-8f.txt` |
| TR8-03 | triage jwt-bypass, `standard` and `strict` (exploit through the VPN) | 2/2, exploit ok, profile restored | `phase8/triage-8f-jwt-standard.txt`, `phase8/triage-8f-jwt-strict.txt` |
| IT8-02 | `it-test.sh` with `IT_LABS=jwt-bypass` | PASS (lab + shared strict) | `phase8/it-test-8f-jwt.txt` |
| SCN8-01 | backend restart: scanner loads the new labels | `difficulty=medium points=250`, category `web`, still active | backend log (not kept) |

### 8.3 8B — MinIO as the single store of challenge files

**What changed.** Before, only downloadable challenges lived in MinIO; container challenges lived on
the host's disk (`./labs`, bind-mounted into the backend), so an uploaded and approved web challenge
existed only on the server's disk. Now MinIO holds the files of **every** challenge and the backend's
`/labs` is a named volume (`labs_data`) used as a cache, rebuilt from MinIO:

- New package `backend/internal/labstore`: objects `labs/<context>/<path>` (user metadata `mode`) and
  `labs/<context>/.manifest.json` (every file **and directory** with its mode, plus the tree's
  `docker.ContextTag`). Modes are kept because they are part of the image cache key: a tree rebuilt
  from MinIO hashes exactly like the one published, so no image is rebuilt.
- `Publish` (uploads write a staging tree first, so the recorded modes and tag come from a real
  directory: one hash implementation), `PublishDir` (repository labs, idempotent), `Materialize`
  (only when the local tree's tag differs; contents first, then modes deepest-first; the result must
  hash like the manifest), `SyncAll` (at backend start), `Remove` (for 8C).
- Wired into: backend start (`SyncAll` before the scanner), `StartLab` (`Materialize` right before
  `EnsureImage`, not on the shared-join path), the review worker's approval (replaces writing to disk),
  the admin machine upload and the AI generator. Path checks on both directions (upload and
  manifest); an upload never overwrites an existing lab; slug uniqueness also checks MinIO.
- Safety rules: if MinIO cannot be listed or holds no lab, `SyncAll` deletes nothing; if the cache is
  empty the scanner is **not** run (it would deactivate every repository lab whose folder is missing);
  `SyncAll` only removes lab-named folders (never `.labstore` or `_template`).
- Repository labs reach MinIO through `scripts/publish-labs.sh` (`server publish-labs`, idempotent);
  `server check-orphans` lists templates without files, objects without template and cache folders
  without template. Both run at the start of `run-all.sh`.
- `docker-compose.yml`: `./labs:/labs` → `labs_data:/labs`. Tests that read the source keep using the
  checkout (`it-test.sh` with `IT_LABS_PATH=/repo/labs`, `check-flag-labels.sh`, the review-worker
  base-image test).
- The orphan folder reviewed-portal-de-documentos-aurelia-9b0debae (byte-identical to `-85827ecf`, no
  template) was removed from git; `-85827ecf` now lives in MinIO (still not in git).

Migration order used (and documented in `SERVER_DEPLOYMENT.md`): new backend with the bind mount
still in place (MinIO had no lab: nothing deleted, scanner ran) → `publish-labs.sh` → switch the
compose file to the volume → start.

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| LS8B-01 | `labstore` unit tests (fake object store) | mode round-trip keeps `ContextTag` with names that break a naive sort (`a`, `a-b`, `a.txt`, `a/b`) and mixed modes (0400…0777, a nested 0700 directory); republish replaces and deletes stale objects; uploads refuse overwrite; traversal paths refused both ways; `SyncAll` removes extras but keeps `.labstore` and `_template`; store empty or down → nothing deleted; `Remove` with a read-only subdirectory | 7/7 | PASS | `phase8/ut-go-test-8b.txt` |
| LS8B-02 | Publish the repository | 32 labs (28 repo + 4 uploaded in `labs/`), every tag equal to an image that already exists | 32 published, 0 failed; 32/32 tags match an existing `ctf-lab-*` image | PASS | `phase8/8b-publish-labs.txt`, `phase8/8b-images-before.txt` |
| LS8B-03 | Move simulation: `labs_data` deleted, backend started against the same MinIO | every lab back, same tags, 0 orphans | 32 materialised, 0 failed, scanner 28 labs, `check-orphans`: 59 templates, 32 labs + 27 download prefixes, **0 orphans** | PASS | `phase8/8b-move-simulation.txt`, `phase8/8b-check-orphans.txt` |
| LS8B-04 | No image rebuilt after the move | no `built lab image` in the backend log during triage of all 32 labs (both profiles), labs.sh, shared.sh, flags.sh; identical `ctf-lab-*` image set | 0 builds; image set identical (140 images) | PASS | `phase8/8b-images-before.txt`, `phase8/8b-images-after.txt` |
| TR8B-01 | Triage, all 32, `standard` | as TR-01/TR-03 | 32 build, 32 up, exploit 32/32 | PASS | `phase8/triage-8b-standard.txt` |
| TR8B-02 | Triage, all 32, `strict` | as TR-02 | 32 build, 32 up, exploit 32/32 (profiles restored) | PASS | `phase8/triage-8b-strict.txt` |
| E2E8B-01 | `labs.sh`, `shared.sh`, `flags.sh` | 32 / 23 / 18 | 32/32, 23/23, 18/18; no `e2e_%` user left | PASS | `phase8/e2e-labs-8b.txt`, `phase8/e2e-shared-8b.txt`, `phase8/e2e-flags-8b.txt` |
| IT8B-01 | `it-test.sh` (reads the checkout) | 30 PASS | 30 PASS, 0 left | PASS | `phase8/it-test-8b.txt` |
| UT8B-01 | `go test` | 105 + new | 112/112, 0 skipped | PASS | `phase8/ut-go-test-8b.txt` |
| LBL8B-01 | `check-flag-labels.sh` | 28/28 | 28/28 | PASS | `phase8/check-flag-labels-8b.txt` |

Not probed end to end in 8B: an upload through the review worker or the admin machine upload against
the live stack (the review calls DeepSeek). The new code on that path is `Publish` + `Materialize`,
covered by LS8B-01; the full path (upload → approval → MinIO → play) is the subject of `community.sh`
in 8D.

Locally every file is published with mode 0777 because that is how Docker Desktop shows a Windows
folder, which is also what the images were built from: keeping it is what makes the tags match. On
the Linux server, `publish-labs.sh` from the clone publishes git's modes, as the bind mount did there.

Environment note: on this machine `docker compose build` fails for the backend with
`additional privileges requested: pass "--allow=fs.read=backend\Dockerfile"` (Compose v5.6 builds
through Bake and passes a Windows path); `COMPOSE_BAKE=false` did not help. The image was built with
`docker build -t zzzizzztemazziberzeguridad-backend backend` and started with `--no-build`. Not related
to this change; not expected on Linux.

### 8.4 8C — disabling and deleting challenges (admin)

**What changed.**

- Schema (idempotent): `lab_templates.admin_disabled boolean NOT NULL DEFAULT false` and
  `lab_templates.deleted_at timestamptz`; both fields added to `models.LabTemplate` (every
  `SELECT *` into it needs them).
- `PATCH /admin/templates/{id}` with `is_active` also sets `admin_disabled = !is_active`. The scanner
  now writes `is_active = NOT admin_disabled` instead of `true`, so a repository lab an admin switched
  off stays off after a restart (before, every boot turned it back on).
- `DELETE /admin/templates/{id}` (new, logical delete), in `labs.DeleteTemplate`, under the same lock
  as `StartLab` (it waits for a start in progress, at most one image build, and no lease can appear
  half-way):
  1. marks the row `deleted_at = now()`, `is_active = false`;
  2. stops every running lease and removes its container; a shared container that `Destroy` parks for
     its grace period is removed at once;
  3. removes the files: `labs/<docker_context>/` (MinIO + cache, `labstore.Remove`) and, for a
     download challenge, `challenges/<prefix>/` (new `labstore.RemovePrefix`, which requires the
     trailing slash so `challenges/<x>` never matches `challenges/<x>-2`). Files still used by another
     live template are kept and reported (`kept_files`);
  4. writes `template.delete` to `audit_logs` (the first writer of that table; `PATCH is_active` writes
     `template.disable` / `template.enable`), shown by `GET /admin/audit`.
  The row, its `flags` and every `user_flags` row stay, so points already earned and the ranking do
  not change. A second `DELETE` on a deleted template retries steps 2–3 (`already_deleted: true`), for
  the case where MinIO failed half-way (the error is returned and audited).
- A deleted template is hidden everywhere: public list, unlocks, `GET /labs/templates/{id}`, artifacts,
  `StartLab` (404), `PATCH` (404, so it cannot be re-enabled without its files) and **flag submission**
  (a static flag of a deleted lab would otherwise still award points; the answer is the same as a wrong
  flag). A *disabled* template still accepts submissions, so whoever was solving it can finish.
- `GET /admin/templates` (new): every non-deleted template, disabled ones included (the admin panel
  listed `/labs/templates`, which only has active ones, so a disabled template could not be re-enabled
  from the UI; the buttons arrive in 8E).
- Scanner: a deleted repository lab whose folder is still there is left untouched (no reactivation,
  no metadata or points update, no new row); the deactivation loop ignores deleted rows.
- **Not in the plan, decided while implementing:** `publish-labs` skips labs whose template was
  deleted (`skip ... template deleted`), otherwise `run-all.sh` would republish a deleted repository lab
  from the checkout. The database is optional there (a new installation publishes before Postgres is
  up). `check-orphans` leaves deleted templates out, so files that come back anyway are reported as
  `files-without-template`; it also prints how many templates are deleted. Upload slugs are never reused
  (`admin.uniqueSlug` also checks `lab_templates`, deleted rows included).

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| UT8C-01 | Scanner unit tests | disabled lab stays off after `Sync` (metadata/points still follow the labels) and is kept on once re-enabled; deleted lab with its folder present: no new row, no new flag, name and points unchanged, inactive | 2/2 | PASS | `phase8/ut-go-test-8c.txt` |
| UT8C-02 | `labs` unit tests (fake Docker, fake file store) | PATCH sets/clears `admin_disabled` (an unrelated PATCH keeps it), admin list shows disabled ones; DELETE stops 2 leases of a shared lab and removes the parked container, removes `labs/<ctx>/` and `challenges/<p>/`, keeps flag + `user_flags` + points, then `Templates`/`AdminTemplates`/`Template`/`StartLab`/`UpdateTemplate`/`Submit` all reject it; files shared with a live template kept; unknown id 404; store failure reported with the partial result and fixed by a retry | 4/4 | PASS | `phase8/ut-go-test-8c.txt` |
| UT8C-03 | `labstore.RemovePrefix` | removes only `challenges/<x>/`, keeps `challenges/<x>-2/` and `labs/<x>/`; refuses prefixes without trailing slash, top-level, `labs/`, absolute, `..` | 1/1 | PASS | `phase8/ut-go-test-8c.txt` |
| UT8C-04 | `go test` (all) | 112 + 7 new | 119/119, 0 skipped | PASS | `phase8/ut-go-test-8c.txt` |
| E2E8C-01 | `challenges/e2e/templates.sh` on the live stack (throw-away lab uploaded through `POST /admin/templates/upload-machine`, throw-away download challenge with real MinIO objects, two throw-away users) | upload lands in MinIO and the cache; disable/enable; delete: files gone from MinIO and cache, 404s, points kept, submission refused, audit rows, retry, `publish-labs` skip; download prefix removed without touching its neighbour; a repository lab (test-dup-a) disabled stays disabled after a backend restart | 41/41; no `e2e_%` user, no `e2e-*` template or object left; test-dup-a re-enabled | PASS | `phase8/e2e-templates-8c.txt` |
| ORP8C-01 | `check-orphans` after the E2E | 0 | 59 templates (+0 deleted), 32 labs, 27 download prefixes, 32 cache directories: 0 orphans | PASS | `phase8/check-orphans-8c.txt` |
| LBL8C-01 | `check-flag-labels.sh` | 28/28 | 28/28 | PASS | `phase8/check-flag-labels-8c.txt` |
| E2E8C-02 | Regression of the paths touched (`StartLab`, lists, flag submission): `labs.sh`, `shared.sh`, `flags.sh` | 32 / 23 / 18 | 32/32, 23/23, 18/18; no `e2e_%` user left, no template left shared, strict or disabled | PASS | `phase8/e2e-labs-8c.txt`, `phase8/e2e-shared-8c.txt`, `phase8/e2e-flags-8c.txt` |
| IT8C-01 | `it-test.sh` | 30 PASS | 30 PASS, 0 skipped | PASS | `phase8/it-test-8c.txt` |
| IMG8C-01 | No lab image rebuilt | identical `ctf-lab-*` set, no `built lab image` | 140 images, identical before/after; 0 builds in the backend log | PASS | — |
| SVC8C-01 | `svc-checks.sh`, `node-test.sh` | 20/20, 18/18 | 20/20, 18/18 | PASS | — |

The E2E also covers, for the first time on the live stack, the admin machine upload of 8B (upload →
`Publish` to MinIO → cache). The upload through the review worker (DeepSeek) is still not probed end to
end; that is `community.sh` in 8D. Not probed in 8C: `DELETE` of a template with a running lease on the
live stack through the real VPN (covered by UT8C-02 with fake Docker), and a `DELETE` racing an image
build (it waits on the start lock by construction; not measured). Triage was not re-run: no lab and no
build path changed. Not done: the `ctf-lab-<slug>` image of a deleted template is not removed (manual
`docker image rm`, `SERVER_DEPLOYMENT.md`); there is no undelete endpoint (manual SQL + restoring the
files). KotH arenas pointing at a deleted template were not considered (none exist).

### 8.5 8D — community uploads (backend)

**What changed.**

- Schema (idempotent): `lab_templates.author_id`, `template_reviews.submitted_by` (both
  `REFERENCES users(id) ON DELETE SET NULL`) and `template_reviews.request` (jsonb, the submitted
  metadata **without the flag**). New model fields (`AuthorID` is never serialised).
- New routes for any signed-in user, mounted under `/labs/community` (handler in `internal/review`,
  which already imports `labs`; the name `internal/community` is the posts feed):
  `GET /labs/community` (active, not deleted `generated_by='review'` challenges, newest first, with
  author, difficulty, points, category, delivery mode and `published_at`), `GET .../eligibility`,
  `POST .../metadata`, `POST .../review`, `GET .../review/{jobId}` (only the submitter or an admin;
  anyone else gets 404, so a job id is not confirmed). The form parsing of the admin upload moved to
  `review.ParseForm` / `review.CollectFiles` and is shared.
- Requirement and limits (`internal/config`, passed through `docker-compose.yml`):
  `COMMUNITY_UPLOAD_MIN_POINTS=300` **or** `COMMUNITY_UPLOAD_MIN_SOLVED=3` (same sums as the ranking),
  `COMMUNITY_UPLOAD_MAX_IN_PROGRESS=1`, `COMMUNITY_UPLOAD_MAX_PER_DAY=5` (UTC day; every submission
  counts, rejected and failed ones too, since each costs an AI review). A review not updated for 10
  minutes no longer counts as in progress (a backend restart would otherwise lock the user out). The
  count and the insert run in one transaction under a per-user advisory lock, so concurrent uploads
  cannot both pass. The requirement is checked before the body is read, and the body is capped at
  25 MB (`http.MaxBytesReader`). `metadata` (also an AI call) requires the same eligibility. Admins
  have no limit.
- Caps for non-admins (rejected with 400, not clamped; defaults filled when empty): CPU ≤ 0.5, memory
  ≤ 256m, `max_time` ≤ 120 min, and **points ≤ `COMMUNITY_UPLOAD_MAX_POINTS` (500)**. Profile
  `standard`, never shared (CreateTemplate defaults). The AI review and the base-image allowlist stay
  blocking.
- On approval: files to MinIO (8B), template active at once with `author_id`. The author shown is
  `users.nickname` ("anónimo" without one), never the email; it is also added to the public
  `GET /labs/templates` entries (`author`). Admin uploads through the review get the admin as author.
- Unlock: a community challenge is startable by any user (`unlock_source: "community"`, the plan's
  rule 5 of 8H); order now box → community → starter.
- F5 fixed (ranking with nickname instead of email; §6).

**Decisions not in the plan** (owner may overrule): the author cannot score their own challenge
(`flags.Submit` → 403; otherwise a static flag is free points); the points cap of 500 (the form
allowed 10 000); `metadata` behind eligibility; `delivery_mode` **required** (owner's decision: before, a missing value meant "container", which asked a crypto or forensics upload for a Dockerfile and `docker_image`; now 400 "container or download", on the admin route too, whose two frontend forms always send it); `docker_image` required only for `container` uploads (download ones need neither it nor a Dockerfile) and
text fields required to be UTF-8, both checked **before** queueing (see below); a failed publication
removes its files (`unpublish`).

**Bugs found by the E2E and fixed** (the E2E was run four times; each run calls the real AI review):

| Run | Result | Cause | Fix |
|---|---|---|---|
| 1 | AI verdict `invalid` (60/100): "Faltan campos obligatorios: docker_image" | the script did not send `docker_image`; the worker's local check (`checks.js`) rejects it, but only after the AI review ran and the upload counted towards the daily limit | `ParseForm` rejects a container upload without `docker_image` with 400 before queueing |
| 2 | verdict `valid` (92/100), then `failed`: `invalid byte sequence for encoding "UTF8": 0xed 0x61 0x20` | on Windows, curl converts its arguments to the ANSI code page: the description arrived as Latin-1 and only failed when the template row was written, after the AI review and after the files were published to MinIO, which left **2 orphans** (MinIO + cache, removed by hand) | `ParseForm` rejects non-UTF-8 text with 400; `process` removes the published files when the template cannot be created (`unpublish`); the script sends the description from a UTF-8 file |
| 3 | 32/33: the challenge (easy) came out as `unlock_source: starter` | `starter` was checked before `community` | order box → community → starter (as the plan's 8H rule) |
| 4 | **33/33**, verdict `valid` (92/100) | — | — |

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| UT8D-01 | `review` unit tests | eligibility by points **or** solved, admins unlimited; stored request has the metadata and defaults but no `flag`; one review in progress (403), a stale one does not count, daily limit counts failed reviews; 5 concurrent submissions → exactly 1 accepted; caps (CPU, memory, garbage memory, time, points) → 400, values at the caps pass, admins not capped; job visible to owner and admin, 404 to others; `ParseForm` refuses a container upload without `docker_image`, a missing or unknown `delivery_mode`, Latin-1 name/description, and accepts a download upload without `docker_image`; `unpublish` removes the lab and the download prefix but not the neighbouring prefix | 7/7 | PASS | `phase8/ut-go-test-8d.txt` |
| UT8D-02 | `labs` unit tests | community list shows the nickname or "anónimo" (never the email), hides disabled ones, only `review` templates; hard and easy community challenges unlocked as `community`; the author's own submission → 403, not credited | 3/3 | PASS | `phase8/ut-go-test-8d.txt` |
| UT8D-03 | `go test` (all) | 119 + new | 129/129, 0 skipped; `go vet -tags integration` clean | PASS | `phase8/ut-go-test-8d.txt` |
| E2E8D-01 | `challenges/e2e/community.sh` (real AI review, three throw-away users, real VPN) | ineligible → 403 with the reason; caps; `docker_image` check before the review; one review at a time; job ownership; request without flag; approval; author, `standard`, not shared, defaults; description stored as UTF-8; MinIO; listed with the nickname; no email in `/labs/community`, `/labs/templates`, `/ranking`; author cannot score; another user starts it through `community`, gets the flag over the VPN (robots.txt → backup) and scores 100; admin disables (gone) and deletes (files gone, points kept) | 33/33 (run 4) | PASS | `phase8/e2e-community-8d.txt` |
| E2E8D-02 | Regression: `labs.sh`, `shared.sh`, `flags.sh` | 32 / 23 / 18 | 32/32, 23/23, 18/18 | PASS | `phase8/e2e-labs-8d.txt`, `phase8/e2e-shared-8d.txt`, `phase8/e2e-flags-8d.txt` |
| E2E8D-03 | Regression: `templates.sh` (8C) | 41/41 | first run 40/41: the throw-away object of the neighbouring prefix was never written (the `mc` the script runs inside the MinIO container was OOM-killed, rc 137, under the container's 512 MiB limit; the MinIO server did not restart: 0 restarts, one start). Harness fixed (retry the write, check the neighbour exists before the DELETE): 42/42 | PASS (after the harness fix) | `phase8/e2e-templates-8d-first.txt`, `phase8/e2e-templates-8d.txt` |
| IT8D-01 | `it-test.sh` | 30 PASS | 30 PASS, 0 skipped | PASS | `phase8/it-test-8d.txt` |
| ORP8D-01 | `check-orphans` after all runs | 0 | 0 (the 2 orphans of E2E run 2 were removed by hand before) | PASS | `phase8/check-orphans-8d.txt` |
| LBL8D-01 | `check-flag-labels.sh` | 28/28 | 28/28 | PASS | `phase8/check-flag-labels-8d.txt` |
| IMG8D-01 | Lab images | the 140 `ctf-lab-*` unchanged; the community challenge's image is built once and removed by the cleanup | 140 identical before/after; 1 build (`ctf-lab-reviewed-copia-olvidada-*`, removed) | PASS | — |
| SVC8D-01 | `svc-checks.sh`, `node-test.sh` | 20/20, 18/18 | 20/20, 18/18 | PASS | — |

Left behind by the tests: nothing (no `e2e_%` user, no review job or template with an author, no
template shared, strict, disabled or deleted, 0 orphans). Not probed: an upload of a **download**
community challenge end to end (the publication path is the same as the admin's; `unpublish` of a
prefix is unit-tested); a review that the AI rejects for content (run 1 was rejected for a missing
field); MinIO's memory headroom when `mc` runs inside its container (test tooling only). Residual risks
(documented in `SERVER_DEPLOYMENT.md`): a user's `Dockerfile` is built on the server the first time
someone starts the challenge; an author can pass the flag to a friend; each upload costs an AI review.
Open: F6 (emails in the public posts feed).

After the owner's review of 8D, `delivery_mode` became required (see the decisions above). Checked on the
live stack: an upload without it gets 400 on `/labs/community/review` and `/admin/templates/review`
and no review job is created; `go test` 129/129 again (the new case is part of UT8D-01).

### 8.6 8E — frontend: community tab, uploads for users, admin actions (and F6)

**What changed.**

- `src/lib/types.ts`: `LabTemplate` gains `key`, `author`, `admin_disabled` and `unlock_source:
  "community"`; new `CommunityLab`, `UploadEligibility`, `TemplateReview`, `DeleteTemplateResult`.
  `src/lib/api.ts`: `labs.community`, `communityEligibility`, `communityMetadata`, `communityReview`,
  `communityReviewStatus`; `admin.templates`, `disableTemplate`, `enableTemplate`, `deleteTemplate`.
  Multipart uploads share one helper that joins a list of validation messages into one error.
- `/mapa` (`skill-tree/index.tsx`): an **oficiales | comunidad** selector next to the map/grid toggle (not
  the `/comunidad` route, which is the posts feed). "Comunidad" is a grid with the same card
  (`ChallengeCard`, extracted from `skill-grid-view.tsx`: title, category, level, points and "por
  <nickname>"; level/points/author only when the data is real, so the official tree is unchanged until
  8F), a free-text search (title, author, category, level; case and accents ignored), the same detail
  panel (real level/points and the author for community nodes) and the same briefing card through an
  adapter template → node (`skill-tree/community.ts`). Community challenges are always "available"
  (the backend's `community` unlock).
- **Subir reto** (signed-in users, community tab): the admin upload form was extracted to
  `ChallengeUploadForm` with `mode="admin" | "community"`. In community mode it asks
  `/labs/community/eligibility` first and, when the user cannot upload, shows the backend's reason and
  disables the form; the inputs carry the caps (CPU 0.5, 120 min, `max_points`), and AI-detected values
  above them are lowered. The backend enforces all of it anyway (8D).
- Admin panel: new **retos** tab (`GET /admin/templates`, disabled ones included and marked) with
  **deshabilitar / habilitar** and **eliminar** (the confirmation says the labs are stopped, the files
  removed, the points kept, and that it cannot be undone); "+ flag" moved there. The "subir reto" tab
  uses the shared form.
- **F6 fixed** (backend): the public posts feed returns the author's nickname instead of the email (§6).
- Test tooling: `scripts/infra-tests/frontend-test.sh` (jest or `BUILD=1` for the production build, in a
  `node:22` container with the dependencies in a named volume; the checkout's Windows `node_modules` is
  not used) and `scripts/infra-tests/ui-8e.sh` (headless Chromium with Playwright, run inside the
  frontend container's network namespace; Next listens on the container's address, not on loopback).

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| JEST8E-01 | jest (new: adapter template → node, branch mapping, search filter, delete confirmation text, the new `api` calls incl. multipart and error joining, the upload form blocked with the reason / capped inputs / no eligibility call in admin mode, "+ flag" only without a flag) | 136 + new, 0 failed | 161/161 (12 suites; baseline 136/136, 9 suites) | PASS | `phase8/jest-8e.txt` |
| BLD8E-01 | `next build` (type check + lint) | succeeds | succeeds (baseline also succeeded) | PASS | `phase8/frontend-build-8e.txt` |
| UT8E-01 | `go test` (new: the feed shows nickname / "anónimo" and no email in list or detail; one flag per template: a second → 400, deleted or unknown template → 404, 5 concurrent creates → exactly 1) | 129 + 2 | 131/131, 0 skipped; `go vet` clean | PASS | `phase8/ut-go-test-8e.txt` |
| UI8E-01 | `ui-8e.sh`: real browser as the admin on the live stack | community tab with cards and authors, no `@` on it; detail panel with the author; briefing opens the real lab; upload form open; one delete button per live template; "+ flag" only on the templates without a flag; on a throw-away uploaded template: "+ flag" offered, click share / dedicated (left dedicated), disable (row marked), enable, delete (confirmation text, row gone, notice); database: `template.disable,template.enable,template.delete` audited, deleted and inactive; no page error | 19/19; throw-away template removed | PASS | `phase8/ui-8e.txt`, `phase8/ui-8e/*.png` |
| F6-01 | live check of the feed | nickname, no email | a temporary post and comment by the admin: `{"id":…,"nickname":"anónimo"}`, 0 emails; removed afterwards | PASS | — |
| SVC8E-01 | `svc-checks.sh`, `node-test.sh`, `check-flag-labels.sh`, `check-orphans` | 20 / 18 / 28 / 0 | 20 / 18 / 28 / 0 | PASS | — |

Not run again in 8E (no lab, VPN or lab-lifecycle code changed): triage, `labs.sh`, `shared.sh`,
`flags.sh`, IT, `community.sh`, `templates.sh`. Not probed in the browser: a non-admin user's view (the
ineligible state is covered by jest; the backend checks are E2E-tested in 8D), an actual upload from the
form (it would cost an AI review; the same form posts the same fields the 8D E2E sent), small screens.
The four challenges uploaded before 8D show "por anónimo": they were stored without an author.
Rollback of the frontend image: the previous one is tagged `zzzizzztemazziberzeguridad-frontend:pre-8e`.


**After the owner's review of 8E:**

- **One flag per template.** `flags.Create` (behind `POST /admin/flags` and the review publication) now
  refuses a second flag with 400 and an unknown or deleted template with 404, under a row lock on the
  template (no unique index: a server that already had duplicates would fail its schema migration;
  there were none here). Before, a second flag was another valid answer with its own points: `Submit`
  only refuses the same flag twice, so a player could score twice on one challenge. The "+ flag" button
  is shown only for a template without a flag (machine uploads). Live: a second flag on basic-web → 400,
  still 1 flag.
- **Old admin page removed.** `app/(admin)/templates/page.tsx` was only reachable from the old admin
  dashboard's own menu (`components/layout/dashboard-shell.tsx`, link removed); its one feature not
  available elsewhere, the shared / dedicated toggle (Phase 2), moved to the "retos" tab (container
  challenges only). `EVALUACION_CRITERIOS.md` (repository root, not part of this work) still cites that
  page and marks criterion 9 (scenarios created by users) as not implemented: left to the owner.
- **Swagger regenerated** (`backend/docs`, swag v1.16.6 as in `go.mod`, `swag init -g
  cmd/server/main.go -o docs`, the same naming as the committed document; with `--parseInternal
  --parseDependency`, as the backend README says, every definition is renamed): 68 → 73 paths (the five
  `/labs/community` routes; `GET`/`DELETE /admin/templates` sit under existing paths), `delivery_mode`
  required, `AuthorRef` and the ranking entry with `nickname` and no `email`. Served at `/api/docs-json`.

### 8.7 8F (frontend) — skill tree ordered by difficulty, with real level and points

**What changed.**

- **Order by difficulty without moving the drawing.** Positions (`maskId`, x, y, size, prerequisites)
  and the traced connectors of `edge-paths.json` are unchanged; only the content (icon, title,
  description, lab) moved between positions, plus 7 new nodes (`maskId` ≥ 45, curve computed by
  `curvedPath`): 52 nodes, 20 web + 17 forense + 15 cripto. Rule, checked per edge: a node's
  (difficulty, points) is ≥ that of **each** prerequisite. Before 8F the tree had 4 violations
  (`phase8/tree-order-before-8f.txt`): forensic-file-analysis (easy) behind the Windows registry
  (medium), jwt-bypass and ssrf (medium) behind file-upload (hard), ssti (250) behind xxe (300).
  - Web: file-upload moves to the final position that held SSTI, blind-sqli-1 takes its old place,
    ssti-template-vault becomes a new node after command injection; new: hackers-haven-sqli and sqli-lab
    (after enumeration), prompt-injection-01 (after XSS), blind-sqli-dark-side (after blind-sqli-1).
  - Forense: forensic-file-analysis moves to the third level, the medium labs shift one position
    deeper, anti-forensics takes the final position it left; new: test-dup-a and test-dup-b (easy,
    after the two easy third-level nodes). Cripto: already ordered, unchanged.
  - priv-escalation (linux) is not on the map (candidate for a future systems branch); community labs
    are not on the map (they have their own tab, 8E).
  - The hand-written status and progress (`completed`, `2/4`…) stay with the position (8H replaces
    them); new nodes take a status consistent with their parent.
- **Every node names its lab in `data.ts`** (`templateSlug`); `template-keys.ts`, which mapped
  *positions* to download labs, is removed (moving content would have opened the wrong lab). 8H can
  export the tree as `{key, requires}` straight from `getAllNodes()`.
- **Real level, points and duration.** `resolve-templates.ts` keeps `difficulty`, the flag's points and
  `max_time_minutes` of each template; `challengeLevel` uses the real difficulty and only falls back to
  the disc size when the lab is not loaded (inactive on that server, or before the request returns).
  One set of helpers in `data.ts` (`challengeLevel`, `challengePoints`, `challengeDuration`,
  `DIFFICULTY_LEVEL`, `DURATION_BY_LEVEL`) feeds the detail panel, the grid card, the level filter and
  the briefing card; the copies in `skill-node-detail-panel.tsx` and `use-challenge-session.ts`
  (`BACKEND_LEVEL`, `DURATION_BY_LEVEL`) are gone.
- Grid card (`challenge-card.tsx`, shared with the community grid): the points moved from the meta line
  to their own line (with "por <nickname>" for community challenges). With the official cards now
  carrying level and points, a narrow card cut the points off with an ellipsis ("básico · 1…").
- Test tooling: `scripts/infra-tests/export-lab-levels.sh` writes `frontend/__tests__/fixtures/lab-levels.json`
  (difficulty and points of every active lab except community uploads, whose keys differ on every
  server, from the public `GET /api/labs/templates`; `CHECK=1`
  compares it with the live API) for the order test; `scripts/infra-tests/ui-8f.sh` (read-only browser
  check; `MEASURE_ONLY=1` measures an older image).

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| JEST8F-01 | jest (new `tree-order.test.ts`: 20/17/15 nodes, one lab per node and each lab once, 25 `tree-*`, no priv-escalation or `reviewed-*`, one root per branch, prerequisites in the branch, no cycles, every lab in the fixture, no node easier than its prerequisites, the check reports a planted violation of difficulty and one of points, the 7 new nodes, unique mask ids, no traced path for them, inside the canvas, no two discs overlap, their labels clear of other labels and discs; `resolve-templates`: real level/points/duration, cleared when the lab disappears, flagless lab falls back) | 161 + new, 0 failed | 177/177 (13 suites; baseline 161/161, 12) | PASS | `phase8/jest-8f.txt` |
| JEST8F-02 | the order check on the pre-8F `data.ts` | reports the known problems | 4 violations (listed above) | PASS | `phase8/tree-order-before-8f.txt` |
| FIX8F-01 | `export-lab-levels.sh` with `CHECK=1` after all tests | fixture = live API | "fixture up to date (53 labs)" | PASS | — |
| BLD8F-01 | `next build` (type check + lint) | succeeds | succeeds | PASS | `phase8/frontend-build-8f.txt` |
| UI8F-01 | `ui-8f.sh`: real browser as the admin; expected values read from the API | 52 nodes drawn, the 7 new among them; no disc overlap; no label of a new node overlapping a label or disc; detail panel of 7 nodes (3 new) = real level / duration / points; 52 grid cards all with level and points, none of them cut off on screen with the detail panel open (`scrollWidth`, not `innerText`, which ignores the ellipsis); filter "experto" = the 4 insane labs on the map; no page error | 11/11 | PASS | `phase8/ui-8f.txt`, `phase8/ui-8f/*.png` |
| UI8F-02 | same measurement on the pre-8F image (`MEASURE_ONLY=1`) | for comparison | 45 nodes, 0 disc overlaps, 15 label overlaps between traced positions | info | `phase8/ui-8f-before.txt` |
| UI8E-02 | `ui-8e.sh` again (community tab, admin actions) | 19/19 | 19/19; throw-away template removed | PASS | `phase8/ui-8e-rerun-8f.txt` |
| UT8F-01 | `go test` (no backend change) | 131 | 131/131, 0 skipped | PASS | `phase8/ut-go-test-8f-frontend.txt` |
| SVC8F-01 | `svc-checks.sh`, `node-test.sh`, `check-flag-labels.sh`, `check-orphans` | 20 / 18 / 28 / 0 | 20 / 18 / 28 / 0 | PASS | — |

The browser runs found three real problems, fixed before the results above: two new nodes' labels
overlapped (test-dup-a with "Correlación de eventos"; the two new SQLi nodes with each other) and were
moved, and the jest label check added afterwards flags both old positions; the grid cut off the points
(and, in a first fix that put them in a right-hand column, the level "intermedio"), fixed by the
separate line and caught by the new on-screen check (15 cards cut before the second fix). The 15 label overlaps
between traced positions are the same position pairs before and after 8F (positions are never moved);
cripto, where nothing moved, accounts for 8 of them.

Not run again in 8F (frontend only; no lab, backend, VPN or lab-lifecycle code changed): triage,
`labs.sh`, `shared.sh`, `flags.sh`, `templates.sh`, `community.sh`, IT, load tests. Not probed: a
non-admin user's view of the tree (nodes and data are the same for every user; unlocks are 8H), small
screens. Known limits: long titles are still truncated on the cards (as before 8F); the `node`
field in `challenges/tree/build.py` (used only as a key by `seed.py` / `verify.py`) still names the
pre-8F position of the forense labs; it does not affect the map, which looks labs up by key, and the
artifacts were not regenerated. Rollback of the frontend image: `zzzizzztemazziberzeguridad-frontend:pre-8f`.

### 8.8 8G — hints and writeups: content, penalty, where they are shown

**What changed.**

- **Content** (committed separately): the 32 container labs carry `HINTS.json` (3 hints, from
  orientation to almost-solution) and SOLUTION.md (vector, tools, steps with commands, the *form* of
  the flag, never its value), in Spanish; the 25 tree downloads get a writeup from
  `challenges/tree/build.py` (`SOLUTIONS`), which writes `out/<slug>/SOLUTION.md` but keeps it out of
  the downloadable manifest. The two community downloads "Rastro en PowerShell" bring neither (checked
  in MinIO: `challenge.yaml` has no hints), so they show "no hints" and no writeup.
- **Hints storage.** `lab_templates.hints` was `db.StringList` (comma-separated): 21 of 32 container
  hints and 4 of 25 tree hints contain commas, so a hint was split in several (wrong N for the penalty,
  broken text); `seed.py` replaced commas by ";". New `db.HintList` writes a JSON array in the same text
  column and still reads the old comma text (no migration); a malformed value is read as one hint, never
  an error (an error would fail every `SELECT *` of templates). `seed.py` writes JSON.
- **Loading.** The scanner reads `HINTS.json` (else the `ctf.hints` label) and SOLUTION.md of every
  repo lab; for uploaded `reviewed-*` labs (not scanner-managed) it now updates only `hints` /
  `solution_md` from their files (outside the plan: without it their guides never reached the
  database). `review.process` stores both from an approved upload; in **download** uploads they are
  dropped from the published files (they would have been downloadable artifacts).
- **Never in the image.** `docker.ContextTag` (the image cache key) and the build tar now leave out
  the root `HINTS.json` / SOLUTION.md (`docker.IsGuideFile`): a community Dockerfile with
  `COPY . /app` would otherwise put the writeup inside the container a player attacks (path traversal /
  RCE challenges could read it). The lab store keeps hashing every file (`docker.TreeHash`, the
  previous algorithm), so existing `.manifest.json` files stay valid and a hint edit is still synced.
  Effect, approved by the user: every lab with guides is rebuilt once; after that, editing a hint
  rebuilds nothing. No repository lab copies its whole context (they `COPY` named files), so the risk
  was the community uploads.
- **Penalty** (user's decision): `round(P × (1 − 0.7 × k / N))`, in integers
  (`flags.PenalizedPoints`, half up; k clamped to N; N = 0 no penalty). `flags.Submit` stores it in the
  new `user_flags.points_awarded`; the response and the bitácora entry use it. Every sum uses
  `COALESCE(uf.points_awarded, f.points)`: ranking, crate status, the community upload requirement and
  the history (`/flags/progress`); older submissions keep their points. Hints opened after solving cost
  nothing.
- **Endpoints** (authenticated): `GET /labs/templates/{id}/hints` → `{total, revealed (texts), points,
  points_now, points_next, solved}` (`points_next` and `solved` added to the plan's fields so the UI
  needs no copy of the formula); `POST …/hints/next` reveals the next one with a single
  `INSERT … SELECT max+1 … WHERE next < N ON CONFLICT DO NOTHING` (a double click reveals one; 400
  without hints); `GET …/solution` → 200 for whoever solved it, its author (outside the plan: the author
  cannot score their own challenge, 8D) or an admin, else 403; 404 without a writeup.
  `user_hint_reveals` cascades with the user and the template.
- **Public view.** `SolutionMD` and `Hints` are `json:"-"` in `models.LabTemplate`, so no listing
  (templates, template, unlocks, community, admin) carries them. Swagger regenerated (swag v1.16.6,
  3 new paths, `hints`/`solution_md` gone from the template schemas).
- **Community uploads must bring both** (non-admin): the backend refuses the upload with 400 before
  the AI review, and the review worker's `checks.js` blocks it too (`require_guides` in the artifact).
  The community upload form says so (one line under the file field) and shows the backend's message.
- **Frontend.** Under the flag field of the challenge view: "Pistas (k/N)" with the revealed hints,
  "Ver pista k+1 (−X pts)" and a confirmation stating the points that would be left (free after
  solving); "Solución" locked ("Resuelve el reto para ver la guía") until solved (always for an
  admin), rendered by a minimal Markdown renderer that builds React elements only (no
  `dangerouslySetInnerHTML`; links are not rendered). The reward card and the map's detail panel show
  the points after the penalty.
- **Tooling.** `check-flag-labels.sh` also checks `HINTS.json` (array of non-empty strings) and
  SOLUTION.md, and that no `CTF{…}` token in them hashes to the lab's flag or carries a literal
  16-hex instance suffix; `server lab-images` prints the exact image each container template would
  start (`ctf-lab-<image>:<ContextTag>`); `check-guides-in-images.sh` lists every such image with
  `docker export | tar -t` (lab images often have no shell); `ui-8g.sh` (browser, throw-away player).
- **Fixed on the way** (outside the plan): `challenges/tree/publish.sh` picked the network by
  concatenating the backend's three network names ("network … not found"); it now uses Postgres's.
  The challenge view scrolled 7 px sideways (the briefing's corner glyphs sit 8 px outside its box;
  measured as older than 8G by removing the new section); fixed with `pr-2`.

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| UT8G-01 | `go test` (new: `HintList` round trip with commas / legacy text / malformed value; scanner loads `HINTS.json` with commas and SOLUTION.md, label fallback when missing or invalid, guides of `reviewed-*`; `ContextTag` unchanged by guide edits while `TreeHash` changes, build tar without the root guides; penalty formula for N = 1, 3, 5 and k = 0…N, exact .5 cases, clamping, cross-checked against exact rationals for P ≤ 600, N ≤ 6; `Submit` stores the penalised points, history uses them, legacy rows keep theirs; hints revealed in order, 400 without hints, 404 unknown template; concurrent `hints/next`; writeup 403 before / 200 after solving, admin and author 200, 404 without one; no penalty after solving; crate status with penalised points; no listing carries hints or writeup; ranking sums `points_awarded`; community upload without guides 400, admin upload allowed, download uploads drop the guides) | 131 + new, 0 failed | 146/146, 0 skipped | PASS | `phase8/ut-go-test-8g.txt` |
| JEST8G-01 | jest (new `challenge-upload-form.test.tsx` case: the community form says HINTS.json and SOLUTION.md are required, the admin form does not; new `challenge-guides.test.tsx`: "Pistas (k/N)", cost and confirmation with the points left, cancel, list in order, none left, free after solving, no hints, disabled while revealing; writeup locked without calling the API, loaded and rendered when unlocked, 404 message; `xss.security.test.tsx`: HTML, script, links, iframe and svg in a writeup rendered as text) | 177 + new | 186/186 (14 suites) | PASS | `phase8/jest-8g.txt` |
| BLD8G-01 | `next build` | succeeds | succeeds | PASS | `phase8/frontend-build-8g.txt` |
| RW8G-01 | `node-test.sh` (new: community uploads without / with invalid guides are blocking, admin uploads unaffected; every repository lab has a valid `HINTS.json` and SOLUTION.md) | 18 + new | 20/20 | PASS | `phase8/rw-node-test-8g.txt` |
| LBL8G-01 | `check-flag-labels.sh` with the guide checks; planted probes: `"a,b"`, object, `[""]`, `[]`, `[1]`, a literal flag and a 16-hex suffix are each reported | 28/28; every probe reported | 28/28; all probes reported (probe folder removed) | PASS | `phase8/check-flag-labels-8g.txt` |
| DB8G-01 | after `publish-labs` + restart + `challenges/tree/publish.sh`: active templates with hints / in JSON / with a writeup | all but the 2 "Rastro" downloads | 57 / 57 / 57 of 59 | PASS | — |
| API8G-01 | `GET /labs/templates`, `/labs/templates/{id}`: no `hints` / `solution_md` keys; the 3 new endpoints without a session | 0 keys; 401 | 0; 401 ×3 | PASS | — |
| IMG8G-01 | `check-guides-in-images.sh`: the exact image every container template starts (`server lab-images`), listed with `docker export` | none contains SOLUTION.md / HINTS.json | 32 ok, 0 failed, 0 not built | PASS | `phase8/guides-in-images-8g.txt` |
| IMG8G-02 | negative control: same listing on an image built by the Docker CLI (no exclusion) from a `COPY . /app` context with both files | finds them | `app/HINTS.json app/SOLUTION.md` (the 3 pre-8G lab images sampled had none: no repository lab copies its whole context) | PASS | `phase8/guides-in-images-before-8g.txt` |
| E2E8G-01 | `flags.sh` (new: hints stored as JSON, writeup 403 / 401, public listing clean, 1 of 3 hints → 115 of 150 (77 %) credited and stored, writeup 200 after solving, hint after solving free, the other user without hints gets 150) | 18 + new | 29/29 | PASS | `phase8/e2e-flags-8g.txt` |
| E2E8G-02 | `community.sh` with a real AI review (new: upload without guides 400 before the review; hints (3, one with a comma) and writeup stored; player 403 before / 200 after solving; author 200; fixture uses `COPY . /app` and neither file is inside the running container) | 33 + new | 39/39 (verdict valid, score 92) | PASS | `phase8/e2e-community-8g.txt` |
| E2E8G-03 | `labs.sh`, `templates.sh` (images rebuilt) | 32/32, 42/42 | 32/32, 42/42 | PASS | `phase8/e2e-labs-8g.txt`, `phase8/e2e-templates-8g.txt` |
| TRI8G-01 | triage, `standard` and forced `strict` (images rebuilt) | 32/32 start and flag, both | 32/32 and 32/32, both; profiles restored to `standard` | PASS | `phase8/triage-8g-standard.txt`, `phase8/triage-8g-strict.txt` |
| IT8G-01 | IT | 30 | 30 PASS, 0 failed, 0 skipped | PASS | `phase8/it-test-8g.txt` |
| UI8G-01 | `ui-8g.sh`: throw-away player in a real browser, "Cadena de custodia" (2 hints, 100 points); expected values read from `GET /hints` | panel 100; "Pistas (0/2)", "Ver pista 1 (−35 pts)", writeup locked; confirmation "65 … en lugar de 100"; "Pistas (1/2)" with the hint on screen; reward card 65; flag credits 65; writeup unlocked as Markdown, no raw HTML; no horizontal overflow and nothing cut off; no page error | 17/17 | PASS | `phase8/ui-8g.txt`, `phase8/ui-8g/*.png` |
| UI8F-03 | `ui-8f.sh` again | 11/11 | 11/11 | PASS | `phase8/ui-8f-rerun-8g.txt` |
| UI8E-03 | `ui-8e.sh` again (admin upload, community tab, admin actions) | 19/19 | 19/19; throw-away template removed | PASS | `phase8/ui-8e-rerun-8g.txt` |
| E2E8G-04 | `shared.sh` (shared labs, images rebuilt, `flags.Submit` changed) | 23/23 | 23/23 | PASS | `phase8/e2e-shared-8g.txt` |
| FLG8G-01 | what the platform serves: every `CTF{…}` token in `solution_md` and `hints` of every live template (tree, repository, `reviewed-*`, community; 57 templates, 57 tokens) hashed in Postgres and compared with its `flags.flag_hash`; tokens with a 16-hex suffix; a dynamic lab's `flag_base` inside its guides | 0 / 0 / 0 | 0 / 0 / 0 | PASS | — |
| SVC8G-01 | `svc-checks.sh`, `check-orphans`, `check-report-links.sh`; leftover e2e users / templates, shared / strict / disabled / deleted templates | 20 / 0 / 0 missing / none | 20 / 0 / 0 missing / none | PASS | — |

The browser check found two layout problems, fixed before the results above: the 7 px sideways
scroll (older than 8G, see above) and the writeup's list numbers drawn outside its box (`ml-4` with
outside markers; now `pl-5`). Evidence files were scanned for the `.env` secret values and for
`CTF{…_<16 hex>}` instance flags: none.

Not probed: the two "Rastro en PowerShell" downloads (no guides exist for them); hints on a locked
challenge (the endpoints do not check unlocks: revealing costs nothing until solved, and 8H changes
the unlock rule); small screens; load tests (no change in the lab lifecycle).
Rollback: images `zzzizzztemazziberzeguridad-backend:pre-8g` and `zzzizzztemazziberzeguridad-frontend:pre-8g`;
the schema change is additive (an older backend ignores `user_hint_reveals` and `points_awarded`
and reads JSON hints as comma text). **But the pre-8G backend serialises `hints` and `solution_md` in the
public `GET /labs/templates`, and both are now filled**: rolling the backend back publishes every
writeup unless `solution_md` is cleared first (`UPDATE lab_templates SET solution_md = NULL`; the files
in MinIO keep the content). The pre-8G lab images are still in the build cache.

### 8.9 8H (backend) — real skill tree progress: solving unlocks the next nodes, crates stay a shortcut

**What changed.**

- **One source for the tree's structure:** `backend/internal/labs/skilltree.json`, embedded with
  `go:embed`: per branch, each node's lab key (`docker_image` of a container lab, MinIO folder of a
  download) and the keys of its prerequisites. It is generated from the frontend's tree
  (`getAllNodes()` in `data.ts`) by `scripts/infra-tests/export-skilltree.sh`; the jest test
  `__tests__/lib/skilltree-sync.test.ts` fails while the two differ (`frontend-test.sh` now mounts
  `backend/internal/labs` read-only for it). The backend refuses to start with a broken file (unique
  keys, prerequisites in the same branch, one root per branch, no cycles).
- **Unlock rule** (`labs.TemplatesWithUnlocks`, first match wins): admin → **root** (branch root, or a
  tree node none of whose prerequisites is an active template: user's decision, so disabling or deleting
  a node never cuts its branch) → **tree** (the user solved *any* prerequisite; a solved prerequisite
  counts even after it was disabled or deleted) → **box** (crate; a `user_lab_unlocks` row with source
  `starter` is a manual grant and reads `starter`) → **community** → **starter** (easy and *not* on the
  tree) → **solved** (solved before and not open otherwise: outside the plan's list, decided while
  implementing, because the plan's regression note keeps solved labs playable) → locked. Tree nodes are
  no longer open for being easy. The old fallback "no easy template → the first two are starters" is
  gone (it could have opened two arbitrary tree nodes).
- **Response:** `GET /labs/templates/unlocks` adds `solved`, `solved_at` and `points_awarded` (what
  solving gave, after the hint penalty; outside the plan, for the branch cards' real points in the
  frontend step). `solved` uses the same definition as `GET …/hints` (any correct submission on the
  template's flag), also for admins.
- **Where the rule is enforced** (403 "Reto bloqueado: resuelve uno de sus requisitos o abre un
  cofre."): `StartLab` (as before, now with the tree; a disabled template still starts only for an
  admin), the artifact download of download challenges (new), `POST …/hints/next` (new, user's
  decision: no hint text and no penalty before the player may play it; `GET …/hints` stays: counts
  and already revealed hints only) and `POST /flags/submit` (new, user's decision: a flag learned
  elsewhere cannot mark a locked node solved and open its children; injected as `flags.LockCheck` from
  `main.go`, `labs` already imports `flags`). An unknown, disabled or deleted template is never
  "locked": a disabled one still takes the flag of whoever was solving it (8C).
- Crates (`CrateStatus.lockedLabs`, `OpenCrate`) draw from the same rule, so a crate can open any
  locked tree node.

- **Test adaptation:** `flags.sh` turns its second user back into a player on `idor-user-vault`, which
  is no longer open to a new player; the script now grants it with a `user_lab_unlocks` row of source
  `starter` (spends no crate, removed with the user). No suite was switched to an admin.
- **Behaviour change for existing players** (expected, the plan's warning): before 8H every easy
  challenge was a starter (17 of them). After 8H a player with no solves and no crates has 3 tree
  nodes open (the three roots). `jugador1` has no solves and no crate unlocks (checked in Postgres
  before rebuilding), so it now sees exactly what `tree.sh`'s new player sees: it lost 14 easy
  challenges (`security-headers-audit`, `endpoint-enumeration`, `idor-user-vault`, `sql-injection`,
  `sqli-lab`, `hackers-haven-sqli`, `caesars-cipher`, `crypto-starter`, `digital-footprint`,
  `forensic-file-analysis`, `test-dup-a`, `test-dup-b`, `tree-hash-de-verificacion`,
  `tree-xor-bit-a-bit`) until it solves a root or opens a crate.

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| UT8H-01 | `go test` (new: embedded tree parses, 52 nodes 20/17/15, 3 roots, every key is `labs/<key>/Dockerfile` or a `challenges/tree` download; broken trees refused (cycle, unknown or cross-branch prerequisite, two roots, duplicate, empty key, no branches, bad JSON); rule on throw-away templates: new player → root / locked easy tree node / starter off the tree / community, prerequisite solved → tree, grandchild locked, crate → box, manual grant → starter, solved without prerequisite → solved, admin with own progress, crate status counts locked tree nodes; deleted solved prerequisite still counts, node with every prerequisite gone → root; download nodes keyed by their folder; locked node: start 403 (root passes to 412 without VPN, admin passes, disabled 403), hint reveal 403 with nothing recorded, GET hints 200, flag 403 then accepted once the root is solved, disabled template not "locked"; artifact of a locked download 403) | 146 + new, 0 failed | 153/153, 0 skipped | PASS | `phase8/ut-go-test-8h.txt` |
| JEST8H-01 | jest (new `skilltree-sync.test.ts`: `skilltree.json` equals `data.ts`, prerequisites in the same branch, one root per branch = the `isRoot` node) | 186 + 3 | 189/189 (15 suites) | PASS | `phase8/jest-8h.txt` |
| E2E8H-01 | `tree.sh` (new): throw-away player; the 52 tree keys are active templates; open tree nodes = the 3 roots; an easy non-root locked; community open; nothing solved; locked container node start 403, root start 412 (VPN); locked download artifact 403, root's 200; hint reveal 403 and none recorded; GET hints 200; flag 403; root flag 201 → root `solved` with `solved_at`, child `tree`, grandchildren locked, child artifact 200, hint 200; a bronze crate opens one locked lab (`box`), one locked less, `lockedLabs` matches | all | 28/28 | PASS | `phase8/e2e-tree-8h.txt` |
| E2E8H-02 | `flags.sh` (adapted, see above), `templates.sh`, `shared.sh`, `community.sh` (real AI review; `unlock_source` community; author 403 still before the lock check), `labs.sh` | 29, 42, 23, 39, 32 | 29/29, 42/42, 23/23, 39/39, 32/32 | PASS | `phase8/e2e-{flags,templates,shared,community,labs}-8h.txt` |
| SVC8H-01 | `node-test.sh`, `svc-checks.sh`, `check-flag-labels.sh`, `check-orphans`; leftover e2e users / templates, shared / strict / disabled / deleted templates | 20 / 20 / 28 / 0 / none | 20 / 20 / 28 / 0 / none | PASS | — |
| IT8H-01 | IT (`Submit` signature changed; labs started as admin) | 30 | 30 PASS, 0 failed, 0 skipped | PASS | `phase8/it-test-8h.txt` |

Found on the way: the first `tree.sh` run failed 9 checks: download challenges were looked up by their
`docker_image`, because the public views no longer carry the storage prefix their key is derived from
(`attachFlags` blanks it); the rule now uses the view's `Key`, and `TestDownloadNodesAreKeyedByTheirFolder`
fails on the old code. Swagger regenerated (`TemplateUnlock` fields and enum, three new 403s).

F7 (new users start with 400 crate credits, so crates can skip the tree) was found here; see section 6.

Not probed: the frontend (next sub-phase); triage (only the unlock check before `StartLab`'s existing
steps changed, admins skip it, and `labs.sh` started all 32 labs); load tests.
Rollback: images `zzzizzztemazziberzeguridad-backend:pre-8h` and `zzzizzztemazziberzeguridad-frontend:pre-8h`;
no schema change. Rolling back reopens every easy challenge and drops the new 403s.

### 8.10 8H (frontend) — the map shows each player's real progress

**What changed.**

- **Real status per node:** `data.ts` no longer carries hand-written statuses (`completed`,
  `in_progress`…) nor the fake counters (`3/5`, `2/4`…). For a signed-in user `use-skill-tree.ts` reads
  `GET /labs/templates/unlocks` and `resolve-templates.ts` sets each node to `completed` (solved, with
  a check badge), `available` (the backend's rule opens it) or `locked`; without unlock data only the
  roots read as available. `in_progress` is gone from the type. After a correct flag the map asks
  again, so the solved node turns completed and its children open without a reload. Community
  challenges read completed once solved.
- **Locked nodes explain themselves** (`unlock-hint.ts`): "Resuelve A o B, o abre un cofre." (any
  prerequisite opens it) in the detail panel and the challenge view; the amber "nearly unlocked" ring
  now means "some prerequisite is already playable" (it meant "one prerequisite missing" under the old
  all-prerequisites reading). Edges light up from solved nodes only.
- **Branch cards** (user's requests): the "Injection" placeholder card is gone (those challenges are in
  the web branch); each branch shows solved/total and the points earned in it (`points_awarded`,
  after hint penalties) instead of the fake 21/39/17. **The progress bar never showed** (before 8H
  too): the card did not stretch its children, so the bar's track measured 0 px wide; now full width,
  and the fill animation is keyed by the value so it replays after a solve (the old one, with
  `fill-mode: both` towards a CSS variable, would keep its first width).
- **Same search bar on both tabs** (user's request): the community tab uses the official
  `SearchFilterBar` (title or author search with suggestions; category and difficulty filters, no
  status group) instead of its own text box.
- **Fixed header** (user's request): smaller title that reserves the width of its longest text, so the
  oficiales/comunidad selector and the search bar stay at the same pixel position on both tabs;
  the controls that differ go last.
- **User menu** (user's report): on /mapa the main panel (`z-10`, later in the DOM) covered the
  header's sign-out menu (measured with `elementFromPoint`); the header is now `z-40`, above every
  page's content and below the modals and the splash.
- **Lab address with its port** (found by the user while testing): the challenge view and the start
  notice showed `http://<vpn_ip>`; a lab on 8080 then looked down ("connection refused" on port 80
  while the VPN was up). They now show `http://<vpn_ip>:<first port>` (`lab-address.ts`; `:80` left
  out). Pre-existing, not introduced by Phase 8.
- **Test user:** `jugador1` was deleted (Logto and Postgres; it had no dependent rows) and replaced by
  `jugador2` (`jugador2@ops.range`), created with `box_credits = 0` by hand (F7 is not fixed yet: the
  schema default is still 400, and the crate formula still gives one crate under 200 points).

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| JEST8H-02 | jest (new `tree-progress.test.ts`: status from the unlock list, roots only without it, points awarded, a new player sees exactly the 3 roots, `data.ts` has no status or counter, "A, B o C, o abre un cofre"; new `lab-address.test.ts`: port kept unless 80, `5000/tcp`, lists, no IP) | 189 + new | 199/199 (17 suites) | PASS | `phase8/jest-8h-frontend.txt` |
| BLD8H-01 | `next build` | succeeds | succeeds | PASS | `phase8/frontend-build-8h.txt` |
| UI8H-01 | `ui-8h.sh` (new, read-only, as a player): 52 nodes; open nodes on the map = unlocked tree labs in the player's API answer; no counters; branch cards = solved/total from the API; a locked node's hint; selector and search bar at the same position on both tabs; community filter groups; user menu clickable on /mapa; no page error | 10/10 | 10/10 (run on `jugador2` after it solved "Cadena de custodia": 4 open, forense 6 %, 30 pts). Before that solve, the same probe on the new `jugador2` gave 49 of 52 locked, the 3 roots open, every branch at 0 % | PASS | `phase8/ui-8h.txt`, `phase8/ui-8h/*.png` |
| MAN8H-01 | the user, by hand in the browser as `jugador2`: hints and writeup of "Cadena de custodia", the next node opening after the flag, an admin upload of a community challenge, deploying it from the community tab over the VPN and solving it | works | works (after the port fix above) | PASS | — |

| UI8F-04 / UI8E-04 | `ui-8f.sh` (admin, read-only) and `ui-8e.sh` (admin upload, community tab, admin actions; throw-away template removed) again | 11/11, 19/19 | 11/11, 19/19; no e2e users or templates left | PASS | `phase8/ui-8f-rerun-8h.txt`, `phase8/ui-8e-rerun-8h.txt` |

Not probed: small screens; `ui-8g.sh` (calls the real AI review; the upload path did not change).
Rollback: image `zzzizzztemazziberzeguridad-frontend:pre-8h` (the fake statuses come back; the backend
still enforces the tree).

## 9. Phase 9

Phase 9 fixes F7 (crates), limits community uploads per user, lets authors list and delete their own
challenges, and adds an account setting for fewer animations (9A, backend: this section). The interface
work of Phase 9 (the "mis retos" view, the settings page, the UI scale) is not part of the Docker layer
and is documented separately, outside this folder. Evidence: `phase9/`.

### 9.1 9A (backend) — crates start at 0 (F7), community quota, "mis retos", deleting one's own, account setting

**What changed.**

- **F7 fixed** (owner's decisions): `users.box_credits` defaults to 0 (`schema.sql`: the `CREATE TABLE`
  and an idempotent `ALTER … SET DEFAULT 0`) and the sign-up insert (`auth.go`) writes 0. Existing
  accounts keep their credits. The crate formula (`labs.earnedBoxes`) shifts by one for everybody:
  <200 points → 0, 200–499 → 1, 500–899 → 2, 900–1399 → 3, then 4 + (points − 1400)/600. Measured
  before the change: only `jugador2` is affected (130 points, 0 credits, no crate opened: 1 available
  crate → 0); the admin keeps its 397 credits.
- **Quota** (`review/community.go`, `COMMUNITY_UPLOAD_MAX_UPLOADED`, default 5, 0 = no limit):
  `uploaded` = the user's community templates that are not deleted (published or disabled by an admin)
  + their reviews queued/running and not stale (the same `staleReview` rule as the in-progress limit).
  Rejected, failed, interrupted and deleted challenges do not count. One function (`countUploaded`)
  feeds the eligibility gate (before the body is read), the check inside `SubmitCommunity`'s
  transaction (under the per-user advisory lock) and `GET …/mine`, so the screen and the gate cannot
  disagree. Reason at 5/5: "Tienes 5/5 retos subidos: borra uno de los tuyos para subir otro." Admins
  have no quota. `eligibility` adds `uploaded` and `max_uploaded`.
- **`GET /labs/community/mine`**: the caller's challenges with an explicit projection (id or job id,
  name, category, difficulty, points, state, counts, can_delete, progress, message, dates; never the
  flag, hints, writeup or anybody's email): `en_revision`, `publicado`, `deshabilitado` and every
  `rechazado` / `fallido` review the user ever submitted (owner's decision; a stale queued/running
  review reads `fallido`, "se interrumpió"). `deshabilitado` means only that an admin decided the
  challenge cannot be deployed (`admin_disabled`, 8C; owner's definition): a template that is merely
  inactive reads `publicado`. A review that published a template is listed once, as the template.
- **`DELETE /labs/community/{id}`**: author only; 404 for anything else (another user's challenge, an
  official template, already deleted, unknown or malformed id), so it does not confirm ids. It reuses
  `labs.DeleteTemplate` (logical delete: instances stopped, files removed, flags and `user_flags` kept,
  so whoever solved it keeps the points) and writes an `audit_logs` row `community.delete` (written in
  `review`, which cannot import `admin`; same partial-error handling as the admin delete). Reviews in
  progress cannot be cancelled.
- **Account setting**: `users.reduce_motion boolean NOT NULL DEFAULT false` (idempotent) with its field
  in `models.User` (read with `SELECT *`) and in `auth.Profile`; `PATCH /auth/me/settings`
  `{"reduce_motion": bool}`: the field is required (a pointer: missing or `null` is 400, never read
  as false) and unknown fields are refused. Swagger regenerated (additions only).
- **Outside the plan:** `scripts/infra-tests/go-test.sh` no longer publishes the throw-away Postgres on
  host port 55432: after a reboot Windows reserved 55410–55509 and the gate could not start; the tests
  never used the host port. `tree.sh` gives its player one crate credit by SQL before its crate
  section (a new player now has none) and checks that it starts with 0 (28 → 29 checks).

| ID | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| UT9A-01 | `go test` (new: `earnedBoxes` shifted; a new player has 0 crates and a bronze crate is refused; sign-up writes 0 credits and `reduce_motion` false; quota: other users' challenges never count, published + disabled count, deleted / manual / rejected / failed / stale do not, in review counts, 4/5 allowed, 5/5 refused in the gate and in `SubmitCommunity` with the reason, admin unlimited, 0 = no limit; `mine`: states, counts, can_delete, an inactive template without `admin_disabled` reads publicado, 6 extra rejected/failed reviews all listed, no deleted or foreign challenge, a published review listed once, no email / flag / hints / solution in the JSON; author delete: 404 for another user, an admin, a manual template, malformed and unknown ids, author 200 with the solve kept and one audit row, then 404, quota back down; `PATCH /me/settings`: 401 without token, 400 for `{}`, `null`, a string, an extra field and no body, true/false stored, `/me` returns it, other users untouched) | 153 + new, 0 failed | 158/158, 0 skipped | PASS | `phase9/ut-go-test-9a.txt` |
| E2E9A-01 | `community-quota.sh` (new, no AI): new player 0 credits, 0/0 crates, bronze 400, open tree nodes = 3 roots; `reduce_motion` false → PATCH 401/400/400/200 → true, other user and role unchanged; 300 points → 0/5 allowed; 5 own SQL templates (one disabled) → 5/5 refused with the reason, upload and metadata 403 at the gate, no review row; `mine` 5/5 with 4 publicado + 1 deshabilitado, all 4 rejected and 3 failed SQL reviews listed (not counting, not deletable), no foreign challenge, no email/flag; deletes: foreign 404 (untouched), unknown 404, malformed 404, official 404, no token 401, own disabled 200 (deleted_at, flag kept, audit row), again 404 → 4/5 allowed; public list has the 4 | 41 | 41/41 | PASS | `phase9/e2e-community-quota-9a.txt` |
| E2E9A-02 | `tree.sh` (adapted, see above) | 29 | 29/29 | PASS | `phase9/e2e-tree-9a.txt` |
| E2E9A-03 | `community.sh` (real AI review: one per run; the upload gate changed), `flags.sh`, `templates.sh`, `shared.sh` | 39, 29, 42, 23 | 39/39, 29/29, 42/42, 23/23 | PASS | `phase9/e2e-community-9a.txt`, `phase9/e2e-flags-9a.txt`, `phase9/e2e-templates-9a.txt`, `phase9/e2e-shared-9a.txt` |
| E2E9A-04 | `labs.sh` (every active container lab started through the VPN) | 33 (one more lab than in 8H, see below) | 32/33 | FAIL (accepted by the owner: test upload, see below) | `phase9/e2e-labs-9a.txt` |
| IT9A-01 | IT | 30 | 30 PASS, 0 failed, 0 skipped | PASS | `phase9/it-test-9a.txt` |
| SVC9A-01 | `node-test.sh`, `svc-checks.sh`, `check-flag-labels.sh`, `check-orphans`; leftover e2e users / templates / running instances | 20 / 20 / 28 / 0 / none | 20 / 20 / 28 / 0 / none | PASS | — |

E2E9A-04: the failing lab is "Backup olvidado", a container challenge an admin uploaded through the
review on 2026-11-21 02:25, before this sub-phase (so `labs.sh` now starts 33 labs, 32 in 8H). It
starts and answers over the VPN, but its flag is written in its `server.py` instead of
`/run/ctf/flag`, `CTF_FLAG` or `/flag.txt`, which is where `labs.sh` looks for it. A limitation of the
check (or of that upload), not of 9A; the other 32 pass. Owner's decision: it is a test upload, left as is
for now and deleted before the server deployment (`SERVER_DEPLOYMENT.md`). A `templates.sh` run before the final campaign
failed one check ("2 objetos bajo challenges/e2e-dl-…/": the `mc` client inside the MinIO container,
which the script already retries because it gets OOM-killed); the re-run and the final run passed 42/42.

Known limits: between the review's `CreateTemplate` and its row turning `completed` (seconds), the
challenge counts twice and `mine` lists it twice (`en_revision` and `publicado`); the one-review-at-a-
time limit already blocks a new upload during that window.

Not probed: the frontend (9B uses these endpoints); deleting a challenge with a running instance or
files through the author route (the route only adds an ownership check in front of
`labs.DeleteTemplate`, whose instance and file handling 8C tests); running the `:pre-9a` image against
the migrated schema (the rollback below follows from sqlx's strict scan, not from a run).
Rollback: `ALTER TABLE users DROP COLUMN reduce_motion; ALTER TABLE users ALTER COLUMN box_credits SET
DEFAULT 400;` then image `zzzizzztemazziberzeguridad-backend:pre-9a` (the old binary scans `users`
with `SELECT *` into a struct without `reduce_motion`, which strict sqlx refuses). New users created
while 9A ran keep their 0 credits.
