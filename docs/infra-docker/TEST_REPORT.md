# Test report — Docker infrastructure for challenges and platform services

Scope: the Docker layer that hosts the challenges and runs the platform services (branch
`infra-docker-hardening`). Out of scope: frontend code, authentication/user data, and the VPN
(stubbed as `fakeVPN` in Go tests; used as-is in end-to-end tests, never tested itself).

All evidence paths are relative to `docs/infra-docker/evidence/`. Final campaign: `phase6/`, run
2026-11-15 02:21–03:03 UTC by `scripts/infra-tests/run-all.sh` (summary: `phase6/SUMMARY.txt`).
Earlier phases keep their own evidence (`phase0/` … `phase5/`). Every cited path is checked by
`scripts/infra-tests/check-report-links.sh`.

## 1. Environment

| Item | Value |
|---|---|
| Host | Windows 11, Docker Desktop, engine 29.8.2 (WSL2 kernel 6.18), iptables firewall backend |
| Docker VM | 7 747 MiB RAM, 16 CPUs |
| Stack | `docker-compose.yml`, local configuration (data services publish debugging ports on 127.0.0.1) |
| Go tests | `golang:1.27-alpine` container; throw-away Postgres 16 (`ctf-test-pg`) |
| Node tests | `node:22-bookworm-slim` container |
| Image scanner | Trivy 0.76.2 |

Reproduce: `scripts/infra-tests/run-all.sh` (≈ 45 min). Suites individually: `go-test.sh` (UT),
`node-test.sh` (RW), `svc-checks.sh` (SVC), `inf-checks.sh` (INF), `triage-labs.sh` (TR),
`challenges/e2e/labs.sh`, `shared.sh`, `flags.sh` (E2E), `sec-probes.sh` (SEC), `it-test.sh` (IT),
`LOAD_N=5,10,20,40 it-test.sh -run TestIntegrationLoad -v ./internal/labs/` (LOAD),
`scan-base-images.sh` (Trivy).

## 2. Summary

| Suite | What it proves | Result | Evidence |
|---|---|---|---|
| UT | lifecycle, profiles, flags, scanner labels, capability allowlist (mocked Docker) | 105/105 PASS, 0 skipped | `phase6/ut-go-test.txt` |
| RW | review-worker base-image rule | 18/18 PASS; end-to-end probe PASS | `phase6/rw-node-test.txt`, `phase5/review-probe.txt` |
| SVC | every service works after hardening | 20/20 PASS before and after LOAD | `phase6/svc-checks.txt`, `phase6/svc-checks-after.txt` |
| INF | app service hardening, networks, ports, isolation | 101 PASS, **3 FAIL** (F2, local configuration only) | `phase6/inf-checks.txt` |
| TR | every challenge: start, reachability, flag, applied hardening, intended exploit | identical to the baseline per lab; 10 exploits PASS under both profiles | `phase6/triage-standard.txt`, `phase6/triage-strict.txt` |
| E2E | API + real VPN tunnels | `labs.sh` 18 ok / 14 FAIL (= the 14 labs broken at baseline); `shared.sh` 23/23; `flags.sh` 18/18 | `phase6/e2e-labs.txt`, `phase6/e2e-shared.txt`, `phase6/e2e-flags.txt` |
| SEC | isolation and limits from inside real labs | 38 PASS, **4 FAIL** (F1, F3) + 1 port-scan finding (F1) | `phase6/sec-probes.txt` |
| IT | real daemon through the socket proxy | 15/15 labs + shared PASS, nothing left behind | `phase6/it-test.txt` |
| LOAD | simultaneous starts with capacity control on | 0 non-capacity failures, 0 leftovers, 7 capacity rejections at N=40 (lower bound: see 4.9) | `phase6/load-test.txt` |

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

Evidence: `phase0/inspect-before-lab/idor-user-vault.json`, `phase6/inspect-lab/idor-user-vault.json`.

## 4. Test cases

Every row: ID · objective · procedure · expected · actual · result · evidence.

### 4.1 UT — unit tests (Go, mocked Docker)

Procedure for all rows: `scripts/infra-tests/go-test.sh -count=1 -v ./...` (fakeDocker + fakeVPN + test Postgres). The suite has 105 tests; the rows below are the ones written for this work.

| ID | Objective | Procedure (test functions) | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| UT-01 | Dedicated lab is isolated | `TestStartLabCreatesIsolatedDedicatedContainer` | build context from `LABS_PATH`; no host port; labels; template limits; standard profile; lease recorded; network attached to VPN; ACL synced | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-02 | Nothing left on failure | `TestStartLabRollsBackWhenContainerCreationFails`, `TestStartLabBuildFailureCreatesNothing` | network removed and detached; no lease; nothing created on a build error | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-03 | Shared lifecycle | `TestSharedLabRunsOnceAndIsHardened`, `TestSharedLabRejoinDuringGraceReusesContainer`, `TestSharedLabDeadContainerIsRecreated` | one strict container; parked after the last user; reaped after grace; reused during grace; recreated if dead | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-04 | Teardown paths | `TestDestroyDedicatedRemovesContainerAndNetwork`, `TestExpireOnceRemovesTheExpiredContainer`, `TestReconcileRemovesOnlyOrphans`, `TestLogsOwnerReadsDedicatedButNotShared` | container and network removed; only orphans reconciled; shared logs 403 | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-05 | Spec builder | `TestBuildSpecStandardProfile`, `…StrictProfile`, `…Exceptions`, `…StrictKeepsDeclaredTmpfs`, `…Ports`, `…FlagTmpfsAndEnv` | `cap_drop ALL`; nnp; `MemorySwap=Memory`; no host mounts; PIDs 512/256; read-only only when strict; flag tmpfs options | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-06 | Capability allowlist | `TestBuildSpecRejectsDangerousCapabilities`, `TestBuildSpecRejectsBadProfileAndTmpfs`, `TestStartLabRefusesForbiddenCapability` | SYS_ADMIN, NET_ADMIN, NET_RAW, SYS_PTRACE, SYS_MODULE, ALL rejected; bad tmpfs paths rejected; nothing built | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-07 | Profile decision | `TestEffectiveProfile`, `TestStartLabAppliesTemplateExceptions`, `TestUpdateTemplateHardening` | shared → strict, exceptions ignored; dedicated keeps declared exceptions; repo labs not editable through the API; uploads editable within the allowlist | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-08 | Scanner labels | `TestParseDockerfileHardeningDefaults`, `…HardeningLabels`, `TestSyncStoresHardeningAndKeepsShared`, `TestParseDockerfileFlagBase` | labels parsed; invalid values dropped; `shared` survives a rescan; `ctf.flag_base` → dynamic | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-09 | Flag generation | `TestGenerateAddsRandomSuffixInsideBraces`, `TestGenerateIsUniqueOverManyRuns` | `base_<16 hex>`; 2 000 draws unique | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-10 | Flag validation | `TestDynamicSubmitAcceptsOnlyOwnContainerFlag`, `TestDynamicSubmitUnknownTemplate`, `TestStaticTemplateIgnoresInstanceFlags` | own flag accepted once; other user's, static and wrong flags → same `400 Incorrect flag`; static templates unchanged | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-11 | Flag delivery | `TestDynamicLabGetsItsOwnFlagPerStart`, `TestStaticLabGetsNoFlagEnv`, `TestDynamicLabWithoutBaseCreatesNothing`, `TestSharedDynamicLabSharesOneFlagPerContainer` | `CTF_FLAG` + tmpfs; hash on the lease; new flag per start; shared: one flag per container, new one when recreated | as expected | PASS | `phase6/ut-go-test.txt` |
| UT-12 | Upload flag mode | `TestReadsCTFFlag` | upload reading `CTF_FLAG` → dynamic, otherwise static | as expected | PASS | `phase6/ut-go-test.txt` |

### 4.2 RW — review-worker base-image rule

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| RW-01..17 | Rule cases: accepted `FROM` forms (allowlisted, prefixes, case, digest after tag, `--platform`, earlier stage, `scratch`) and rejected ones (not listed, no tag, `latest`, digest only, `ARG`, unknown flag, no `FROM`, stage before definition); multi-stage; CRLF/continuations; Dockerfile detection; blocking verdict without LLM listing the allowed images; allowed upload continues; container upload without/unreadable Dockerfile blocked; download challenge not blocked | `scripts/infra-tests/node-test.sh` (`review-worker/test/checks.test.js`) | every case as specified | 17/17 | PASS | `phase6/rw-node-test.txt` |
| RW-18 | Every lab in the repository uses allowed images | same, test `every labs/*/Dockerfile…` | 0 violations | 0 | PASS | `phase6/rw-node-test.txt` |
| RW-E2E | The running worker applies the rule | `review-probe.js`: two review requests published to RabbitMQ in the backend's format (`FROM php:5.6-apache` / `FROM python:3.11-slim-bookworm`), job events read back | first: `invalid`, blocking `imagen_base`, no `deepseek` stage; second: reaches DeepSeek | as expected | PASS | `phase5/review-probe.txt` |

### 4.3 SVC — services work after hardening

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| SVC-01..12 | Every compose service is running | `svc-checks.sh`: `docker inspect` State.Running | 12 running | 12 | PASS | `phase6/svc-checks.txt` |
| SVC-13 | Login works | admin login through the API (backend → Logto → Postgres) | token | token | PASS | `phase6/svc-checks.txt` |
| SVC-14..16 | API and frontend | `/api/labs/templates` on the backend and through the frontend proxy; `/login` page | 200 | 200 | PASS | `phase6/svc-checks.txt` |
| SVC-17 | PKI writes (read-only backend) | `POST /api/vpn/generate` | 201 | 201 | PASS | `phase6/svc-checks.txt` |
| SVC-18 | MinIO | download an artifact of a download challenge | 200 | 200 | PASS | `phase6/svc-checks.txt` |
| SVC-19 | RabbitMQ | `review_requests` has a consumer | ≥ 1 | 1 | PASS | `phase6/svc-checks.txt` |
| SVC-20 | Docker API through the proxy | backend → `dockerproxy:2375/images/json` | answers | answers | PASS | `phase6/svc-checks.txt` |
| SVC-AFTER | Same 20 checks after LOAD | `svc-checks.sh` | 20 ok | 20 ok | PASS | `phase6/svc-checks-after.txt` |

### 4.4 INF — app service hardening and isolation

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| INF-svc (8 services × 10) | Each service matches the hardening table | `inf-checks.sh`: `docker inspect` of cap_drop, cap_add, nnp, read-only, user, memory = swap, PIDs, CPUs, privileged, networks | match `APP_SERVICES_HARDENING.md` | 80/80 | PASS | `phase6/inf-checks.txt` |
| INF-net | Networks | `docker network inspect` | docker_control internal with only proxy + backend; subnets 172.30.0.0/24, 172.31.0.0/24, 172.31.1.0/24 | as expected | PASS | `phase6/inf-checks.txt` |
| INF-ports | Published ports | `HostConfig.PortBindings` of every service | only 3000 and 1194 on 0.0.0.0; the rest on 127.0.0.1 | as expected | PASS | `phase6/inf-checks.txt` |
| INF-iso-name | Frontend → data services and Docker API by name | `nc -z` from the frontend container | blocked | blocked (4/4) | PASS | `phase6/inf-checks.txt` |
| INF-iso-ip-proxy | Frontend → Docker API by IP | same, by IP | blocked | blocked | PASS | `phase6/inf-checks.txt` |
| INF-iso-ip-data | Frontend → Postgres, MinIO, RabbitMQ by IP (local configuration) | same, by IP | blocked | **reachable** (3/3) | **FAIL** (F2) | `phase6/inf-checks.txt` |
| INF-iso-ip-data-server | Same with `docker-compose.server.yml` | stack brought up with the override, same probes, then restored | blocked; only 3000/1194 published; services working | blocked (4/4); only 3000/1194; svc-checks 20/20 | PASS | `phase4/network-isolation-server.txt`, `phase4/server-override-svc-checks.txt` |
| INF-egress | Docker API proxy has no outbound access | `wget 1.1.1.1` from the proxy | fails | fails | PASS | `phase6/inf-checks.txt` |

### 4.5 TR — every challenge (`triage-labs.sh`)

Procedure: each template started through `POST /api/labs/start` with a real OpenVPN client; every
declared port probed through the tunnel; flag read inside the container and compared with the
instance hash (dynamic) or the registered hash (static); hardening read back with `docker inspect`;
write probe as the runtime user; intended exploit for 10 labs; container logs scanned for
`read-only file system` / `permission denied` / `operation not permitted`.

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| TR-01 | No regression under `standard` (32 templates) | as above | same per-lab result as the baseline | identical to Phases 0–3 (18 working, 14 broken at baseline); 0 permission errors | PASS | `phase6/triage-standard.txt` |
| TR-02 | All working labs survive `strict` (18) | as above, template forced to `strict` for the run and restored | all 18 still work | 18/18; 0 permission errors | PASS | `phase6/triage-strict.txt` |
| TR-03 | Intended exploit still works | `exploit-probes.sh` through the VPN: command-injection, file-upload, rce-chain-final, insecure-deserialization, csrf-account-takeover, idor-user-vault, basic-web, jwt-bypass, prompt-injection-01, xss-attack | each returns this instance's flag | 10/10, both profiles | PASS | `phase6/triage-standard.txt`, `phase6/triage-strict.txt` |

The other 8 working labs were checked for start, HTTP answer and flag presence only ("not probed" is not an exploit pass).

Applicability matrix (condensed; full table with notes: `HARDENING_MATRIX.md`):

| Lab(s) | `standard` | `strict` (if shared) | Exploit probed | Exceptions |
|---|---|---|---|---|
| basic-web, command-injection, csrf-account-takeover, idor-user-vault, insecure-deserialization, jwt-bypass, prompt-injection-01, rce-chain-final, xss-attack | ✅ | ✅ | ✅ both profiles | — |
| file-upload | ✅ | ⚠️ upload directory read-only (needs `ctf.tmpfs=/app/uploads`) | ✅ both profiles | — |
| endpoint-enumeration, security-headers-audit, ssrf-internal-probe, ssti-template-vault, xxe-file-disclosure, reviewed-agua…-bf4f0ab4, reviewed-cyberreport…-de14f621, reviewed-portal…-85827ecf | ✅ | ✅ | not probed | — |
| priv-escalation | N/A (broken at baseline) | — | — | `SETUID, SETGID, SYS_CHROOT, CHOWN, DAC_OVERRIDE, AUDIT_WRITE, KILL`; nnp off (SUID challenge + sshd); verified in `docker inspect` |
| 13 other labs broken at baseline | N/A | — | — | — |

### 4.6 E2E

| ID | Objective | Procedure | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| E2E-LABS | Every container template, end to end | `challenges/e2e/labs.sh`: start via API, HTTP through the VPN, flag in the container equals the instance hash, stop | the 18 working labs pass | 18 ok; the 14 FAIL are exactly the 14 broken at baseline | PASS (no regression) | `phase6/e2e-labs.txt` |
| E2E-SHARED | Shared lab | `shared.sh`: two users, one container, both reach it, strict, ACL rule per tunnel, logs hidden, same flag, grace period, reaping | 23 ok | 23 ok | PASS | `phase6/e2e-shared.txt` |
| E2E-FLAGS | Per-instance flags | `flags.sh`: two throw-away users, two starts, cross submissions | different flag per start; other user's and static flags 400; own 201 once; `CTF_FLAG` not in the process; flag not in logs | 18 ok | PASS | `phase6/e2e-flags.txt` |

`labs.sh` went from 12 ok at baseline to 18 ok because it now also reads flags from the process
environment and from `/root`, and compares with the instance hash; per lab, the 18 working labs pass
and the 14 broken ones fail, exactly as at baseline.

### 4.7 SEC — isolation and limits, from inside real labs

Procedure for all rows: `sec-probes.sh`. Two throw-away users with real VPN tunnels each start a lab
through the API (`idor-user-vault` = lab A, `csrf-account-takeover` = lab B); the three VPN nodes
are attached to both lab networks, as in production. Probes run inside lab A **as root**
(`docker exec -u 0`). TCP results: *open*, *refused* (a route exists, port closed), *timeout*
(blocked). Evidence for every row: `phase6/sec-probes.txt` (route table: `phase6/sec-lab-route.txt`).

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
| IT-LABS (×15: every working repo lab) | Real container matches the profile; per-instance flags | `TestIntegrationLabs/<lab>`: `StartLab`; `docker inspect` (caps, nnp, read-only, PIDs, memory = swap, CPUs, no ports/mounts, flag tmpfs iff dynamic, internal lab network in 172.20/16, running); flag read in the container vs hash; `Destroy`; dynamic labs: second start and a second user, cross submission | spec as declared; flag = instance hash; container and network gone; flags differ; other user's flag 400, own accepted | 15/15 | PASS | `phase6/it-test.txt` |
| IT-SHARED | Shared container on the real daemon | `TestIntegrationSharedStrict`: two users on shared `basic-web`, write test, `Destroy` + reaper | one container and flag; strict spec; root fs not writable; removed after grace | as expected | PASS | `phase6/it-test.txt` |
| IT-CLEAN | Tests leave nothing behind | count of containers labelled with the test templates and of new lab networks, before/after | 0 | 0 | PASS | `phase6/it-test.txt` |

### 4.9 LOAD — simultaneous starts (task 18)

Procedure: `TestIntegrationLoad`. N users with an active (fake) VPN session start `idor-user-vault`
(128 MiB, 0.5 CPU, dynamic flag) at the same instant through the real daemon and the socket proxy,
with the capacity controller ON (same settings as `docker-compose.yml`: 80 %, reserve 6 144 MiB /
2 CPU, CPU overcommit 2.5). Image cache warmed first. Then every lab is destroyed and leftovers are
counted. `docker stats` of every container sampled every 3 s (`phase6/load-docker-stats.txt`).
Budget computed by the platform on this host: RAM 7 747 MiB → 4 261 MiB for labs; 16 CPUs → 10.8 CPU
(× 2.5 overcommit) → at most 33 labs of 128 MiB.

Expected for every N: no start fails for a reason other than capacity; rejections (503) only when
the budget is exceeded; no container or network left after teardown.

| ID | N | Started | 503 (capacity) | Other failures | p50 | p95 | max | Median service time | Teardown | Leftovers | Result | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| LOAD-05 | 5 | 5 | 0 | 0 | 0.98 s | 1.26 s | 1.55 s | 285 ms | 27 s | 0 / 0 | PASS | `phase6/load-test.txt` |
| LOAD-10 | 10 | 10 | 0 | 0 | 1.57 s | 2.90 s | 3.20 s | 311 ms | 54 s | 0 / 0 | PASS | `phase6/load-test.txt` |
| LOAD-20 | 20 | 20 | 0 | 0 | 3.07 s | 6.17 s | 6.49 s | 316 ms | 1 min 49 s | 0 / 0 | PASS | `phase6/load-test.txt` |
| LOAD-40 | 40 | 33 | 7 | 0 | 5.16 s | 9.79 s | 10.45 s | 309 ms | 2 min 59 s | 0 / 0 | PASS | `phase6/load-test.txt` |

Peak while running (`phase6/load-stats-peaks.txt`): 32 lab containers in one sample using 454 MiB;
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
| F1 | SEC-09, 09d, 09e, port scan | A lab reaches the **Docker host** through its network gateway (172.20.N.1); any service the host listens on 0.0.0.0 is reachable from a challenge (rpcbind/111 on the Docker Desktop VM). Ports published by Docker are filtered. | High on a real server (e.g. `sshd`) | Host firewall `iptables -I INPUT -s 172.20.0.0/16 -j DROP` (`SERVER_DEPLOYMENT.md`). A platform-side fix (bridge option `com.docker.network.bridge.inhibit_ipv4`) needs a change to `docker.CreateNetwork`, which was out of bounds; not done, not tested. |
| F2 | INF-iso-ip-data | In the **local** configuration the frontend reaches Postgres/MinIO/RabbitMQ by IP: this engine does not block traffic between non-internal bridge networks, and `data_network` stays non-internal locally to publish debugging ports. | Medium (local only) | Fixed by `docker-compose.server.yml` (verified, INF-iso-ip-data-server). |
| F3 | SEC-02 | A lab reaches the OpenVPN port (1194) of the VPN node attached to its network. Connecting still needs a client certificate and the tls-crypt key. | Low | VPN owner's decision (out of scope): listen only on app_network, or filter 1194 on lab interfaces. |

### 6.2 Not applied (by design or after testing)

| Item | Reason | Evidence |
|---|---|---|
| Logto read-only root fs | copies alteration scripts into its own package tree at start (`EROFS`); rolled back | `phase4/logto-readonly-erofs.txt` |
| Full `cap_drop` for Postgres/RabbitMQ | entrypoints `chown` and drop to the service user (5 capabilities kept) | `APP_SERVICES_HARDENING.md` |
| `no-new-privileges` and full `cap_drop` for priv-escalation | SUID-escalation challenge running sshd (declared exceptions) | `HARDENING_MATRIX.md` |
| Read-only root fs for dedicated labs | labs that write at runtime; per-user disposable containers | `HARDENING_MATRIX.md` |
| Dynamic flags for downloadable challenges and uploaded (reviewed) labs | not containers / not scanner-managed | `DYNAMIC_FLAGS.md` |
| `userns-remap` | conflicts with the socket proxy and the `./labs` bind mount | `SERVER_DEPLOYMENT.md` |

### 6.3 Limitations of the platform measured here

| ID | Limitation |
|---|---|
| L1 | 14 of the 32 container challenges do not work at baseline: 4 do not build, 2 exit, 2 do not answer HTTP, 6 have an invalid `flag_hash` (not a SHA-256, so they cannot be solved). To be fixed in Phase 7 (`phase0/BASELINE.md`). |
| L2 | `StartLab` holds one mutex for the whole call, including image builds and the VPN network attach / ACL sync: concurrent starts queue (≈ 0.85 s each with warm images, more with a cold build). |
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

## 7. Related documents

`HARDENING_MATRIX.md` (per-challenge applicability), `APP_SERVICES_HARDENING.md` (services,
networks, limits), `DYNAMIC_FLAGS.md`, `BASE_IMAGES.md`, `ISOLATION_POLICY.md`, `STATUS.md`,
`SERVER_DEPLOYMENT.md`.
