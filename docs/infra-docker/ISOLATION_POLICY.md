# Isolation policy for challenge containers and platform services

The rules the Docker layer enforces, where each one is implemented, and how it is verified.
Measured results: `TEST_REPORT.md`.

## 1. Network

| Rule | Implementation | Verified by |
|---|---|---|
| Every lab runs on its own network (`/24` inside 172.20.0.0/16), created per start and removed with the lab. | `docker.CreateNetwork` (unchanged) | IT (`TestIntegrationLabs`: network internal, removed after `Destroy`) |
| Lab networks are `internal`: no route to the internet or to other Docker networks. | `docker.CreateNetwork` (`Internal: true`) | SEC-04..08, SEC-10, SEC-12 |
| A lab is reachable only from its owner's VPN tunnel (shared lab: from each user on it). | VPN nodes attached to each lab network + per-user `LAB_ACL` (out of scope of this work; not modified) | **Not verified here**: it is the VPN's ACL, out of scope. E2E only shows the owner reaches the lab (`labs.sh`, `shared.sh`) and that `shared.sh` counts one ACL rule per tunnel; no test tries to reach lab A from tunnel B |
| A lab cannot reach another lab. | separate internal networks | SEC-01, SEC-13 |
| Lab containers publish no host port and mount nothing from the host. | `docker.buildSpec` (`ExposeToHost=false`, no binds/mounts) | UT `TestBuildSpec*`, IT `checkSpec` |
| Platform services are split by function: `app_network` (frontend, API, identity), `data_network` (Postgres, MinIO, RabbitMQ and their clients), `docker_control` (`internal`: Docker API proxy and backend only), `vpn_network` (`internal`: VPN nodes and HAProxy) and `vpn_edge` (HAProxy only, publishes the VPN ports). | `docker-compose.yml` | INF (`inf-checks.sh`) |
| A compromised VPN node cannot reach the API, the frontend, Logto, the data services or the host. | `vpn_network` is `internal`; the backend manages the nodes through `docker exec` | `vpn-security-test.sh` (B8) |
| On the server the data services publish no port and `data_network` is `internal`; only 3000, 1194 and 443 (VPN) face the LAN. | `docker-compose.server.yml` | INF with the override (Phase 4 evidence) |
| The host must not be reachable from labs. | **Not enforced by the platform**: needs the host firewall rule in `SERVER_DEPLOYMENT.md` (`iptables -I INPUT -s 172.20.0.0/16 -j DROP`) | SEC-09 (FAIL on the development machine) |

## 2. Privileges

| Rule | Implementation | Verified by |
|---|---|---|
| No lab or service runs privileged. | `buildSpec`, compose | UT, IT, INF |
| Every lab drops all capabilities; only `NET_BIND_SERVICE` is added back. Extra capabilities only from an allowlist (`AUDIT_WRITE, CHOWN, DAC_OVERRIDE, FOWNER, KILL, NET_BIND_SERVICE, SETGID, SETUID, SYS_CHROOT`), declared per lab, rejected at every entry point otherwise. | `docker/profile.go`, scanner, admin API, `StartLab`, `buildSpec` | UT `TestBuildSpecRejectsDangerousCapabilities`, `TestStartLabRefusesForbiddenCapability`, SEC-14/15/17 (bounding set read from `/proc/1/status`) |
| `no-new-privileges` on every lab, unless the challenge is a SUID escalation (declared). | `buildSpec` | IT, SEC-16 |
| Shared labs (one container, several users) always run the `strict` profile: read-only root fs, noexec tmpfs, lower PID limit, no exceptions. | `labs.effectiveProfile` | UT `TestEffectiveProfile`, IT `TestIntegrationSharedStrict`, SEC-26..30, `shared.sh` |
| Uploaded challenges get the default profile; only an administrator can grant exceptions. | review flow + `UpdateTemplate` | UT `TestUpdateTemplateHardening` |
| App services drop all capabilities (Postgres/RabbitMQ keep the five their entrypoint needs), use `no-new-privileges` and a read-only root fs (except Logto). | `docker-compose.yml` | INF |
| The Docker API is reachable only by the backend, through a proxy with no outbound access. | `docker_control` network | INF-iso, INF-net |

## 3. Resources

| Rule | Implementation | Verified by |
|---|---|---|
| Each lab has CPU, memory and PID limits from its template (PIDs 512, 256 when strict). | `buildSpec` | IT, SEC-19/20 |
| No swap beyond the memory limit. | `MemorySwap = Memory` | UT, SEC-18 (`memory.swap.max` = 0) |
| A memory or process exhaustion stays inside the lab. | cgroup limits | SEC-21..25b |
| New labs are admitted only within the capacity budget (RAM/CPU of the host minus the platform reserve). | `backend/internal/labs/capacity.go` (unchanged) | LOAD |
| App services have CPU, memory (= swap) and PID limits sized from measured peaks. | `docker-compose.yml` | INF |

## 4. Content of the challenges

| Rule | Implementation | Verified by |
|---|---|---|
| Every container lab gets its own flag; another user's flag is never accepted. | `flags.Generate`, `StartLab`, `flags.Submit` | UT, IT, `flags.sh` |
| Uploaded challenges must build from an allowlisted, scanned base image. | `review-worker/src/checks.js` | RW tests, `review-probe.js` |
