# App services hardening (`docker-compose.yml`)

Phase 4 of the Docker infrastructure work. Evidence: `evidence/phase4/` (before: `evidence/phase0/`).

Method: one service at a time — apply the settings, restart it, read its logs, then run the
functional battery `scripts/infra-tests/svc-checks.sh` (20 checks: every service running, login
through Logto, backend ↔ Postgres, frontend pages and `/api` proxy, VPN profile generation with
easy-rsa writing the PKI, artifact download from MinIO, review queue consumer on RabbitMQ, backend
↔ Docker API through the proxy). A setting that broke a service was rolled back for that service
only and is listed as "not applicable" with the reason.

## Result per service

| Service | `cap_drop ALL` | Added caps | `no-new-privileges` | Read-only root fs (+ tmpfs) | User | Limits (CPU / RAM = swap / PIDs) | Networks |
|---|---|---|---|---|---|---|---|
| dockerproxy | ✅ | — | ✅ | ✅ `/tmp`, `/run` | root (image) | 0.5 / 128M / 128 | docker_control (internal) |
| backend | ✅ | — | ✅ | ✅ `/tmp` | root (owner of PKI and `/labs`) | 1.0 / 512M / 256 | app, data, docker_control |
| frontend | ✅ | — | ✅ | ✅ `/tmp`, `/app/.next/cache` | **node** (was root) | 1.0 / 512M / 256 | app |
| review-worker | ✅ | — | ✅ | ✅ `/tmp`, `/home/node/.npm` | node | 0.5 / 256M / 128 | data, app (egress to DeepSeek) |
| postgres | ✅ | CHOWN, DAC_OVERRIDE, FOWNER, SETUID, SETGID | ✅ | ✅ `/var/run/postgresql`, `/tmp` | root → postgres | 1.0 / 1G / 256 | data |
| rabbitmq | ✅ | CHOWN, DAC_OVERRIDE, FOWNER, SETUID, SETGID | ✅ | ✅ `/tmp` | root → rabbitmq | 1.0 / 512M / 512 | data |
| minio | ✅ | — | ✅ | ✅ `/tmp` | 65532 (nonroot) | 0.5 / 512M / 256 | data |
| logto | ✅ | — | ✅ | ❌ not applicable | root | 1.0 / 768M / 256 | app, data |
| openvpn-node1..3, haproxy, haproxy-alt, pki-init | unchanged (out of scope; the VPN nodes were already hardened) | | | | | | vpn_network; haproxy and haproxy-alt also vpn_edge |

`Privileged` is false everywhere; `MemorySwap` equals the memory limit (no swap beyond it).

### Not applied, and why

| Service | Control | Reason |
|---|---|---|
| logto | read-only root fs | Tested: at start Logto copies its database alteration scripts into its own package tree (`/etc/logto/packages/cli/...`) and fails with `EROFS` (`evidence/phase4/logto-readonly-erofs.txt`). A tmpfs there would hide the files the image ships. |
| postgres, rabbitmq | full `cap_drop` | Their entrypoints `chown` the data directory and drop to the service user; the five capabilities listed are the minimum (both start healthy with them, and with a read-only root fs). |
| backend | non-root user | It writes the easy-rsa PKI (`shared_pki` volume, root-owned files) and lab folders in `/labs` (the `labs_data` volume since Phase 8B, rebuilt from MinIO). As the owner it needs no capability: `CapEff` is 0 inside the container. |
| dockerproxy | API restrictions | `CONTAINERS, NETWORKS, EXEC, BUILD, IMAGES, POST` stay enabled: the backend builds and runs labs and runs `iptables-restore` inside the VPN nodes (EXEC). The proxy is instead only reachable from the backend. |
| all | `userns-remap` | Host daemon setting; conflicts with the socket proxy (and, until Phase 8B, with the `./labs` bind mount). Optional, documented in `docker-compose.server.yml`. |

## Resource limits

Measured with `docker stats` every 3 s while `labs.sh` and `shared.sh` ran (113 samples,
`evidence/phase4/docker-stats-peaks.txt`), then given headroom:

| Service | Peak RAM | Limit | Peak PIDs | PID limit |
|---|---|---|---|---|
| logto | 284 MiB | 768M | 35 | 256 |
| rabbitmq | 222 MiB | 512M | 108 | 512 |
| minio | 74 MiB | 512M | 21 | 256 |
| postgres | 58 MiB | 1G (cache, one process per connection) | 18 | 256 |
| dockerproxy | 41 MiB | 128M | 17 | 128 |
| frontend | 39 MiB | 512M (SSR under real browser load) | 11 | 256 |
| review-worker | 37 MiB | 256M (2 MB artifacts) | 22 | 128 |
| backend | 21 MiB | 512M (builds tar lab contexts in memory) | 17 | 256 |

Sum of memory limits of the app services: 4 224 MiB, plus the VPN nodes (3 × 256 MiB) = 4 992 MiB,
inside `PLATFORM_RESERVE_RAM_MB` = 6 144 (what the capacity controller keeps away from labs).
CPU limits are caps on bursts, not reservations (their sum, 6.5 cores, is above
`PLATFORM_RESERVE_CPU` = 2); the measured steady load of all services together was well under one
core, with RabbitMQ showing short spikes at start-up.

## Networks (control 3.2)

| Network | Subnet | Internal | Members |
|---|---|---|---|
| app_network (`ctf_app_network`) | 172.30.0.0/24 (unchanged) | no | frontend, backend, logto, review-worker |
| vpn_network (`ctf_vpn_network`) | 172.31.2.0/24 | yes | VPN nodes, haproxy, haproxy-alt, pki-init |
| vpn_edge (`ctf_vpn_edge`) | 172.31.3.0/24 | no | haproxy, haproxy-alt |
| data_network (`ctf_data_network`) | 172.31.0.0/24 | no locally, **yes on the server** | postgres, minio, rabbitmq, backend, logto, review-worker |
| docker_control (`ctf_docker_control`) | 172.31.1.0/24 | yes | dockerproxy, backend |
| lab networks | 172.20.N.0/24 (unchanged) | yes | one lab + the VPN nodes |

All new subnets are outside 172.20.0.0/16 (labs, routed by the VPN) and the VPN client pools.

Isolation probes from the frontend container (`evidence/phase4/network-isolation*.txt`):

| From frontend to | Local config (by name / by IP) | Server override (by name / by IP) |
|---|---|---|
| dockerproxy:2375 | blocked / blocked | blocked / blocked |
| postgres:5432 | blocked / **reachable** | blocked / blocked |
| minio:9000 | blocked / **reachable** | blocked / blocked |
| rabbitmq:5672 | blocked / **reachable** | blocked / blocked |

Finding: on this Docker Desktop engine (29.8.2, WSL2, iptables backend) traffic between
non-internal bridge networks is not blocked (the frontend even reaches a container on the default
bridge). Only `internal: true` networks are isolated. Locally `data_network` must stay
non-internal to publish the debugging ports on 127.0.0.1, so there the separation is by DNS only.
`docker-compose.server.yml` removes those ports and makes `data_network` internal; it was brought
up on the development machine and verified: every service still works (svc-checks 20/20,
review-worker still reaches the DeepSeek API through app_network), the frontend can no longer reach
any data service, and only ports 3000 and 1194 are published to the LAN.

## Image pinning

`cgr.dev/chainguard/minio:latest`, `ghcr.io/logto-io/logto:latest` and
`tecnativa/docker-socket-proxy` (untagged) are pinned by digest to the images already in use.
Both environment failures of the baseline came from `:latest` drifting under existing volumes
(MinIO switched to a nonroot user; Logto upgraded and required a manual database migration).
Postgres (`16-alpine`) and RabbitMQ (`3.13-management-alpine`) keep their minor-version tags so
they receive patch releases.

## Other findings

- The local `.env` uses the repository's default passwords for Postgres and RabbitMQ
  (`ctf_secret`, `ctf_review_local`). They must be replaced on the server.
