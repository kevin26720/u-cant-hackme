# Allowed base images for challenges (review-worker rule)

Phase 5 of the Docker infrastructure work (task 16). Evidence: `evidence/phase5/`.

## Rule

For every uploaded challenge, every `FROM` of every Dockerfile (`Dockerfile`, `Dockerfile.*`,
`*.dockerfile`) must name an `image:tag` from `review-worker/src/allowed-images.json`.

| Accepted | Rejected |
|---|---|
| an allowlisted `image:tag` | an image not on the list |
| the same with `docker.io/library/`, `docker.io/`, `library/` prefix, any case | no tag (means `latest`), `:latest` |
| the same with a `@sha256:` digest after the tag | only a digest (`image@sha256:...`): the tag is what was scanned |
| `--platform=...` | any other `FROM` flag |
| a reference to an **earlier** build stage (`FROM builder`) | a stage name used before it is defined |
| `scratch` (no OS, nothing to be vulnerable) | `ARG`/variables in `FROM` (`FROM ${BASE}`) |
| | a container challenge with no Dockerfile, or one whose content could not be read |

A violation is **blocking**: the worker answers `invalid` (score 0) immediately, without calling
the LLM, with a finding (`category: imagen_base`) that names the problem line and lists the allowed
images. Otherwise the review continues to DeepSeek as before.

Code: `review-worker/src/checks.js` (moved out of `index.js` so it can be tested without RabbitMQ);
`index.js` only wires `localChecks` + `blockingVerdict`. The rule lives only in the review-worker
(not in the Go scanner nor in the AI generator), as decided.

## How the list was decided

Policy: a challenge may be vulnerable by design in its own code; the base image must not be the
vulnerability. An image is allowed when a Trivy scan finds **no fixable HIGH/CRITICAL
vulnerability in the operating system or the language runtime**. Fixable findings that sit only
inside the package manager's own bundled tooling (npm's `node_modules`, `setuptools`' vendored
libraries) are accepted and recorded: a challenge's server process does not load them, and no
Node.js image was free of them.

Scanner: Trivy 0.76.2 (`aquasec/trivy@sha256:8f6bb947…`), 2026-11-15, HIGH and CRITICAL, run
without access to the Docker daemon (`scripts/infra-tests/scan-base-images.sh`). Raw reports:
`evidence/phase5/trivy/*.json.gz`, `evidence/phase5/trivy-extra/*.json.gz` (gzip; read with `zcat`); summaries in `summary.tsv`.

| Image | OS | CRITICAL / HIGH (all) | Fixable CRITICAL / HIGH | Where the fixable ones are | Decision |
|---|---|---|---|---|---|
| python:3.11-slim-bookworm | Debian 12.15 | 2 / 102 | 0 / 2 | `setuptools` vendored `jaraco.context`, `wheel` | **allowed** (tooling only) |
| python:3.12-slim-bookworm | Debian 12.15 | 2 / 100 | 0 / 0 | — | **allowed** |
| python:3.13-slim-bookworm | Debian 12.15 | 2 / 49 | 0 / 5 | installed `urllib3`, `msgpack`, `setuptools` | excluded |
| python:3.11.9-slim-bookworm | Debian 12.7 | 11 / 163 | 11 / 59 | OS packages (old patch release) | excluded |
| node:20.18-bookworm-slim | Debian 12.9 | 7 / 79 | 7 / 41 | OS (gnutls, perl-base, …) + npm | excluded |
| node:20-bookworm-slim | Debian 12.13 | 7 / 73 | 7 / 35 | OS (gnutls, perl-base, …) + npm | excluded |
| node:22-bookworm-slim | Debian 12.15 | 1 / 48 | 0 / 10 | npm's bundled `node_modules` only | **allowed** (tooling only) |
| node:24-bookworm-slim | Debian 12.15 | 1 / 44 | 0 / 6 | npm's bundled `node_modules` only | **allowed** (tooling only) |
| node:22-alpine | Alpine 3.24.4 | 0 / 10 | 0 / 10 | npm only | excluded (not needed) |
| node:24-alpine | Alpine 3.24.4 | 0 / 6 | 0 / 6 | npm only | excluded (not needed) |
| debian:bookworm-slim | Debian 12.15 | 1 / 38 | 0 / 0 | — | **allowed** |
| ubuntu:22.04 | Ubuntu 22.04 | 0 / 0 | 0 / 0 | — | **allowed** |
| ubuntu:24.04 | Ubuntu 24.04 | 0 / 0 | 0 / 0 | — | **allowed** |
| alpine:3.20 | Alpine 3.20.10 | 0 / 2 | 0 / 2 | musl (OS) | excluded |
| alpine:3.21 | Alpine 3.21.10 | 0 / 0 | 0 / 0 | — | **allowed** |
| alpine:3.22 | Alpine 3.22.8 | 0 / 0 | 0 / 0 | — | **allowed** |
| nginx:stable-alpine | Alpine 3.24.4 | 0 / 3 | 0 / 3 | libxslt (OS) | excluded |
| php:8.3-apache-bookworm | Debian 12.15 | 8 / 348 | 5 / 32 | OS + PHP | excluded |

Notes:

- Ubuntu images report 0 HIGH/CRITICAL because Trivy uses Ubuntu's own priority ratings (most CVEs
  are "medium" there); this is the scanner's view, not a claim that Ubuntu has no CVEs.
- Unfixed CVEs (no patched package yet) are listed in the raw reports but do not exclude an image:
  no tag of that distribution would avoid them.
- Results age: tags such as `python:3.11-slim-bookworm` are rebuilt upstream, and new CVEs appear.
  Re-scan before adding or bumping an image, and periodically.

## Challenges that need another technology

An upload whose base image is not on the list (e.g. `php:8.3-apache`, `golang:1.23`, `ruby:3.3`)
is rejected before the AI review, with a message that lists the allowed images. Two ways forward:

1. **Build on an allowed base** and install the technology with the distribution's package manager
   (`FROM debian:bookworm-slim` + `apt-get install php apache2`, `FROM alpine:3.22` + `apk add go`),
   or use a multi-stage build whose stages all start from allowed images. The packages come from the
   distribution's current, patched repository.
2. **Extend the list**: scan the candidate (`scripts/infra-tests/scan-base-images.sh <image:tag>`),
   apply the same policy, add it with its scan result to `allowed-images.json`, rebuild the
   review-worker (`docker compose up -d --build review-worker`), and run `node --test`.

Limit of the rule: it checks what the challenge is built **from**, not what it installs on top. A
Dockerfile that installs a deliberately old package or downloads an old binary passes this rule;
that case is left to the AI review (second line) and to the administrator who publishes the lab.
The rule does not apply to challenges produced by the AI generator (decision taken with the
project owner).

## Effect on the existing labs

The initial labs used four base images; two of them were excluded by the scan, so the labs were
moved to the nearest allowed image (only the `FROM` line changed):

| Before | After | Labs |
|---|---|---|
| node:20.18-bookworm-slim | node:22-bookworm-slim | csrf-account-takeover, insecure-deserialization, rce-chain-final, security-headers-audit, ssrf-internal-probe |
| python:3.11.9-slim-bookworm | python:3.11-slim-bookworm (same Python minor) | endpoint-enumeration, idor-user-vault, ssti-template-vault, xxe-file-disclosure, reviewed-agua-cyberreport-studio-ssti-bf4f0ab4, reviewed-cyberreport-studio-de14f621, reviewed-portal-de-documentos-aurelia-9b0debae, reviewed-web-server-side-template-injection-4f07742e |
| python:3.11-slim-bookworm, ubuntu:22.04 | unchanged | the rest |

`labs/reviewed-portal-de-documentos-aurelia-85827ecf/` is outside version control; with the
project owner's approval its `FROM` line was changed the same way (python:3.11.9 → 3.11) on the
development machine. It still builds, starts and holds its flag (`triage-bumped.txt`). A clone of
the repository does not contain it.

## Tests

| ID | Test | Result | Evidence |
|---|---|---|---|
| RW-01..18 | `node --test` (`review-worker/test/checks.test.js`): allowlist well formed; accepted forms (prefixes, case, digest after tag, `--platform`, earlier stages, `scratch`); rejected forms (not listed, no tag, `latest`, digest only, `ARG`, unknown flag, no `FROM`, stage used before definition); every `FROM` of multi-stage builds; continuations/comments/CRLF; Dockerfile detection; blocking verdict without LLM and message listing the allowed images; allowlisted upload continues; container upload without/unreadable Dockerfile blocked; download challenge not blocked | 17/17 PASS | `node-test.txt` |
| RW-18 | every `labs/*/Dockerfile` uses allowlisted images | PASS (18/18 with RW-01..17). Before the untracked lab's `FROM` was changed this test failed for that lab only | `node-test.txt` |
| RW-E2E | running worker, through RabbitMQ: `FROM php:5.6-apache` → `invalid`, blocking `imagen_base` finding, no `deepseek` stage; `FROM python:3.11-slim-bookworm` → passes the rule and goes on to the DeepSeek review | PASS | `review-probe.txt` |
| RW-LABS | the 13 labs whose base image changed still build, start, answer through the VPN, hold their (instance) flag and, where probed, can still be exploited | PASS: per-lab result (build, running, ports, flag location, probed exploits) identical to Phase 3; no permission errors | `triage-bumped.txt` |
| GATE | `go test` 105/105, `svc-checks` 20/20, `labs.sh` 18/14 (same labs as Phase 4), `shared.sh` 23/23, `flags.sh` 18/18 | PASS | `go-test.txt`, `svc-checks.txt`, `*-e2e.txt` |
