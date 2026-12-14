# Capacity: how many users can play at the same time

How the platform decides whether one more challenge may start, what was measured on the development
machine, and an estimate for the production server (32 GB RAM). Measurements: `TEST_REPORT.md`
sections 4.9 (LOAD) and 4.9b (LOAD-SHARED); evidence in `evidence/phase7/`.

## 1. The rules (as implemented)

| Rule | Where | Effect |
|---|---|---|
| **One running lab per user** | `labs.StartLab` | A user with a running lab gets `400 You already have a running lab`; they must stop it first. |
| **Dedicated lab = one container + one network** | `StartLab`, `docker.CreateNetwork` | Every user who starts a dedicated lab gets their own container and their own internal `/24` network. |
| **Shared lab = one container for everybody** | `StartLab` (`findSharedRuntime`) | The first user creates it; the others join it (no new container, no new network). An admin decides which labs are shared. |
| **Capacity check (global, per host)** | `backend/internal/labs/capacity.go` | Only when a **new container** would be created: the sum of the memory/CPU **limits** of the running lab containers (a shared container counts once) plus the new one must fit in the budget, otherwise `503 El servidor está al límite de capacidad`. Joining a running shared lab is never refused for capacity. |
| **Live usage guard** | `RunCapacitySampler` | A new container is also refused while the host's real CPU or memory use (30 s average) is at or above `CAPACITY_PCT` (80 %). |
| **Network ceiling** | `docker.CreateNetwork` | Lab networks are `/24`s inside `172.20.0.0/16`: at most **254** lab networks at a time, i.e. at most 254 dedicated labs (shared labs use one network each). |
| **VPN ceiling** (not part of this work) | `openvpn-cluster/config/server-node*.conf` | 3 nodes × `max-clients 100` = **300 connected users**; a user needs a tunnel to start or join a lab. |
| **Starts are serialised** | `startMu` in `StartLab` | One start (or join) at a time: about 0.3 s each without the VPN, about 0.85 s with it (L2). |

So the limit is **global per server**, not per network: the networks are only one more ceiling (254),
and in practice RAM or CPU is reached first.

Budget formula (`labs.Budgets`), with the defaults of `docker-compose.yml`:

```
reserve_RAM = min(PLATFORM_RESERVE_RAM_MB = 6144 MiB, RAM/4)
reserve_CPU = min(PLATFORM_RESERVE_CPU = 2, cores/4)
RAM budget  = CAPACITY_PCT (80 %) × RAM   − reserve_RAM          (never oversold)
CPU budget  = (80 % × cores − reserve_CPU) × CPU_OVERCOMMIT (2.5)  (limits may be oversold)
```

The check uses each lab's **limits** (`ctf.memory`, `ctf.cpu`), not what it really uses.

## 2. What the 32 labs ask for

| Memory limit | CPU limit | Labs |
|---|---|---|
| 128 MiB | 0.5 | 18 |
| 256 MiB | 0.5 | 11 |
| 512 MiB | 0.5 | 1 |
| 512 MiB | 1.0 | 2 |

If players spread evenly over the 32 labs, an average running lab reserves **208 MiB and 0.53 CPU**.
What they really use is far less: in LOAD, 32 running `idor-user-vault` containers used 454 MiB in
total (≈ 14 MiB each) and about 2 cores together; a shared lab under 200 players stayed at 15 MiB and
8 % of a core (section 4).

## 3. Estimate for the production server (32 GB RAM)

A 32 GB machine reports about 31.3 GiB (`MemTotal` ≈ 32 050 MiB). If the whole machine is given to the
platform, the RAM budget for labs is `0.8 × 32 050 − 6 144 ≈ 19 500 MiB`. The number of cores is not
known yet, and with the current settings **the CPU budget is usually the tighter one**:

Simultaneous **dedicated** labs (= simultaneous users, one lab each):

| Cores | CPU budget (× 2.5) | Limit by CPU (avg lab) | Limit by RAM (avg lab / all 128 MiB) | **Result (avg mix)** |
|---|---|---|---|---|
| 8 | 11.0 | 20 | 93 / 152 | **≈ 20** |
| 12 | 19.0 | 35 | 93 / 152 | **≈ 35** |
| 16 | 27.0 | 50 | 93 / 152 | **≈ 50** |
| 24 | 43.0 | 81 | 93 / 152 | **≈ 80** |
| 32 | 59.0 | 111 | 93 / 152 | **≈ 93** (RAM) |

If only part of the server is given to the platform (a VM or a Docker host with less RAM):

| RAM seen by Docker | RAM budget | Dedicated labs (avg mix / all 128 MiB) |
|---|---|---|
| 16 GB | ≈ 8 800 MiB (reserve shrinks to RAM/4 = 4 000 MiB) | ≈ 42 / 68 |
| 24 GB | ≈ 13 200 MiB | ≈ 63 / 103 |
| 32 GB | ≈ 19 500 MiB | ≈ 93 / 152 |

(then apply the CPU column above for the cores of that VM; the smaller number wins). Note that with
16 GB the reserve (4 000 MiB) is below what the platform services may use (their limits add up to
≈ 4.9 GB with the VPN), so 16 GB is the practical minimum.

**Shared labs change the picture**: their users do not count against the budget. One shared container
took **200 simultaneous players** in the test without errors (section 4). A class doing the same
challenge at the same time should use a shared lab; the number of *users* is then bounded by the VPN
(300 tunnels) and by how fast the lab's own web server answers, not by RAM.

Other limits to keep in mind for a busy session:

- **Arrival rate.** Starts are serialised (≈ 0.85 s each with the VPN): 90 users pressing "start" in
  the same second wait up to ≈ 80 s for the last one; spread over a few minutes it is not noticed.
  A cold image build inside that lock makes everybody wait (pre-build, `SERVER_DEPLOYMENT.md`).
- **Not tested above 40 dedicated labs.** The VPN nodes are attached to every lab network and their
  ACL is rewritten on every start; this was measured up to 40 dedicated starts only.

### Tuning (environment variables of the backend)

| Variable | Default | Raise it when |
|---|---|---|
| `CPU_OVERCOMMIT` | 2.5 | The CPU budget is what refuses labs and the host CPU stays low (labs are idle most of the time; the 80 % live guard still protects the host). With 16 cores, 4.0 gives ≈ 81 labs. |
| `CAPACITY_PCT` | 80 | Not recommended above 85. |
| `PLATFORM_RESERVE_RAM_MB` / `_CPU` | 6144 / 2 | Lower only if the services' real use is measured lower on the server. |
| Lab `ctf.memory` / `ctf.cpu` | per lab | Lowering the limits of light labs (most use < 20 MiB) admits more labs; each lab must be re-tested. |

## 4. Shared lab under many players (LOAD-SHARED)

Procedure: `TestIntegrationSharedLoad` (`scripts/infra-tests/it-test.sh`, real daemon through the
socket proxy, capacity control on, fakeVPN). N users join one shared lab at the same moment; then a
generator container on the lab network runs N players at once for 30 s; the lab container's memory,
PIDs and CPU are sampled every second.

| Lab / mode | N players | Joined (1 container, 1 flag) | Join time p50 / max | Requests ok / errors | Req/s | Latency p50 / p95 / p99 | Peak mem / PIDs / CPU | Lab alive after |
|---|---|---|---|---|---|---|---|---|
| basic-web, 1 req/s per player | 10 | 10 | 0.35 / 0.38 s | 298 / 0 | 9.9 | 1.1 / 7.5 / 15 ms | 14 MiB / 1 / 0 % | yes |
| | 25 | 25 | 0.40 / 0.49 s | 743 / 0 | 24.7 | 1.6 / 6.8 / 19 ms | 14 MiB / 1 / 1 % | yes |
| | 50 | 50 | 0.53 / 0.70 s | 1 441 / 0 | 47.4 | 1.8 / 11 / **2 064** ms | 14 MiB / 1 / 3 % | yes |
| | 100 | 100 | 0.78 / 1.17 s | 2 754 / 0 | 90.4 | 2.0 / **1 024** / **2 048** ms | 15 MiB / 1 / 5 % | yes |
| | 200 | 200 | 1.18 / 1.96 s | 5 593 / 0 | 177.8 | 2.1 / **1 015** / **2 047** ms | 15 MiB / 1 / 8 % | yes |
| ssti-template-vault (Jinja2), 1 req/s | 10 | 10 | 0.53 / 0.56 s | 300 / 0 | 10.0 | 2.0 / 7.1 / 12 ms | 15 MiB / 1 / 1 % | yes |
| | 50 | 50 | 0.64 / 0.83 s | 1 442 / 0 | 47.6 | 1.6 / 11 / **1 231** ms | 16 MiB / 1 / 3 % | yes |
| | 100 | 100 | 0.86 / 1.25 s | 2 877 / 0 | 92.1 | 1.6 / 11 / **1 235** ms | 16 MiB / 1 / 6 % | yes |
| basic-web, stress (no pause) | 10 | 10 | 0.45 / 0.48 s | 57 400 / 0 | 1 852 | 3.5 / 5.3 / 6.9 ms | 15 MiB / 1 / 34 % | yes |
| | 25 | 25 | 0.45 / 0.54 s | 57 657 / 0 | 1 865 | 3.6 / 5.6 / 9.6 ms | 15 MiB / 1 / 34 % | yes |
| | 50 | 50 | 0.61 / 0.79 s | 57 803 / 0 | 1 865 | 3.7 / 6.2 / **1 025** ms | 16 MiB / 1 / 34 % | yes |
| | 100 | 100 | 0.87 / 1.26 s | 57 728 / 2 (timeouts) | 1 861 | 3.9 / 8.0 / **1 032** ms | 16 MiB / 1 / 35 % | yes |

Evidence: `evidence/phase7/load-shared-realistic.txt`, `evidence/phase7/load-shared-ssti.txt`,
`evidence/phase7/load-shared-stress.txt`. Every run: one container for all users, one flag, capacity
counted once, no OOM, lab answering afterwards, nothing left after teardown.

Reading the results:

- **The container is not the bottleneck.** Memory stays at 14–16 MiB of 128 MiB, one process of 256
  allowed, CPU at most 35 % of its 0.5 core even under stress: the hardening limits of the `strict`
  profile are far from being reached.
- **The lab's web server is.** The labs use Python's single-threaded `http.server.HTTPServer`, whose
  listen backlog is 5 connections. From ≈ 50 simultaneous players, some connections are dropped by the
  kernel and retried after 1 s and 3 s: that is the exact shape of the p95/p99 values (1.0, 2.0, 3.1 s).
  The median stays at 2 ms. It degrades gracefully (0 errors at 200 players at 1 req/s; 2 timeouts in
  57 730 requests under stress) but players notice occasional 1–3 s waits. **Fixed in Phase 8A** for
  16 labs (section 4.1 below).
- **Stress throughput (≈ 1 860 req/s) does not grow with N** while the lab's CPU stays at 34 %:
  the single-threaded server and the Python load generator (itself bound by its interpreter lock)
  both cap it, so this number is a lower bound of what the container can serve, not an exact maximum.
- **Joining is cheap:** 200 users joined in under 2 s in total here. With the real VPN each join also
  updates the ACL in the three nodes (serialised, see L2), so 200 joins in the same second would take
  minutes in production; spread over the start of a session it is fine. Not measured with the VPN.

Limits of the method: fakeVPN (no ACL sync); one generator container instead of N tunnels (the traffic
does not cross the VPN nodes); GET requests to one page (an exploit that runs commands would cost
more CPU); 30 s per step.

### 4.1 Phase 8A: listen backlog 128 in the read-only Python labs

The 16 read-only Python labs (list: `TEST_REPORT.md` section 8.1) now open their listening socket with
a backlog of 128 instead of 5 (`request_queue_size`), still with one thread. Same test, same machine
(`evidence/phase8/load-shared-<lab>-<mode>-after.txt`):

| Lab / mode | N players | Requests ok / errors | Req/s | Latency p50 / p95 / p99 | Peak CPU (throttled periods) |
|---|---|---|---|---|---|
| basic-web, 1 req/s per player | 50 | 1 500 / 0 | 49.6 | 1.6 / 17 / 41 ms | 3 % (0/99) |
| | 100 | 3 000 / 0 | 99.0 | 2.2 / 17 / 25 ms | 4 % (0/116) |
| | 200 | 6 000 / 0 | 196.1 | 4.1 / 25 / 34 ms | 9 % (0/152) |
| basic-web, stress | 100 | 59 274 / 0 | 1 974 | 49 / 70 / 85 ms | 31 % (0/292) |
| sql-injection (POST login → SQLite), 1 req/s | 200 | 6 000 / 0 | 196.3 | 3.5 / 35 / 77 ms | 14 % (2/169) |
| sql-injection, stress | 100 | 31 460 / 0 | 1 047 | 95 / 149 / 175 ms | 51 % (293/293) |

- The 1–3 s retries are gone: 0 errors in every run, p99 under 80 ms with 200 players at 1 req/s.
- Under stress a single thread serves requests one after another, so latency grows with N (about
  0.5 ms per waiting player for basic-web) instead of jumping to 1–3 s. A lab whose request costs more
  (sql-injection) reaches its 0.5 CPU limit under stress; raising `ctf.cpu` would raise its ceiling.
- `ThreadingHTTPServer` was measured and rejected: under the 0.5 CPU limit it spends 4–6× more CPU per
  request, is throttled, serves 3–4× fewer requests under stress and keeps the tail (`TEST_REPORT.md` 8.1).
- Labs still on a backlog of 5: xss-attack, file-upload, command-injection, the 4 SSTI labs. Do not
  share them with a whole class without the same one-line change (and they are poor candidates for
  sharing anyway: their exploits change state or run commands).
