#!/bin/bash
# Scans candidate base images for challenges with Trivy and writes the evidence used to decide
# review-worker/src/allowed-images.json.
#
#   scripts/infra-tests/scan-base-images.sh [image ...]     (default: the candidate list below)
#
# Trivy runs in a container WITHOUT the Docker socket: it pulls each image straight from its
# registry, so the scanner never gets control of the local Docker daemon. Its vulnerability DB is
# cached in the volume ctf-trivy-cache.
#
# Output (OUT_DIR, default docs/infra-docker/evidence/phase5/trivy):
#   <image>.json    full Trivy report (HIGH and CRITICAL, fixed and unfixed)
#   summary.tsv     image, digest, OS, CRITICAL/HIGH total, CRITICAL/HIGH with a fix available
#   trivy-version.txt
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
export MSYS_NO_PATHCONV=1
OUT_DIR=${OUT_DIR:-docs/infra-docker/evidence/phase5/trivy}
TRIVY=${TRIVY_IMAGE:-aquasec/trivy:latest}
mkdir -p "$OUT_DIR"

if [ $# -gt 0 ]; then IMAGES="$*"; else IMAGES="
  python:3.11-slim-bookworm python:3.11.9-slim-bookworm python:3.12-slim-bookworm python:3.13-slim-bookworm
  node:20.18-bookworm-slim node:20-bookworm-slim node:22-bookworm-slim
  ubuntu:22.04 ubuntu:24.04 debian:bookworm-slim
  alpine:3.20 alpine:3.21 alpine:3.22
  nginx:stable-alpine php:8.3-apache-bookworm"; fi

docker pull -q "$TRIVY" >/dev/null
docker run --rm "$TRIVY" --version > "$OUT_DIR/trivy-version.txt"
docker image inspect "$TRIVY" -f 'image digest: {{index .RepoDigests 0}}' >> "$OUT_DIR/trivy-version.txt"
date -u +'scan date (UTC): %Y-%m-%dT%H:%M:%SZ' >> "$OUT_DIR/trivy-version.txt"

printf 'image\tdigest\tos\tcritical\thigh\tcritical_fixable\thigh_fixable\n' > "$OUT_DIR/summary.tsv"
for img in $IMAGES; do
  f="$OUT_DIR/$(echo "$img" | tr '/:' '__').json"
  if ! docker run --rm -v ctf-trivy-cache:/root/.cache "$TRIVY" image --quiet --scanners vuln \
       --severity HIGH,CRITICAL --format json "$img" > "$f" 2> "$f.err"; then
    printf '%s\tERROR\t-\t-\t-\t-\t-\n' "$img" >> "$OUT_DIR/summary.tsv"; echo "ERROR $img: $(head -c 200 "$f.err")"; continue
  fi
  rm -f "$f.err"
  # Counts from the JSON with the trivy image's own tools is not possible (no jq); use node-free awk.
  dig=$(grep -A2 '"RepoDigests"' "$f" | grep -oE 'sha256:[0-9a-f]{64}' | head -1)
  os=$(grep -oE '"Family": *"[^"]+"|"Name": *"[0-9][^"]*"' "$f" | head -2 | sed -E 's/.*: *"//; s/"$//' | paste -sd' ')
  crit=$(grep -c '"Severity": "CRITICAL"' "$f"); high=$(grep -c '"Severity": "HIGH"' "$f")
  # A vulnerability has a fix when its FixedVersion is non-empty; FixedVersion precedes Status/Severity in each entry.
  critf=$(awk '/"FixedVersion":/{fx=($0 !~ /"FixedVersion": ""/)} /"Severity": "CRITICAL"/{if(fx)n++; fx=0} END{print n+0}' "$f")
  highf=$(awk '/"FixedVersion":/{fx=($0 !~ /"FixedVersion": ""/)} /"Severity": "HIGH"/{if(fx)n++; fx=0} END{print n+0}' "$f")
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$img" "${dig:-?}" "${os:-?}" "$crit" "$high" "$critf" "$highf" >> "$OUT_DIR/summary.tsv"
  echo "$img crit=$crit high=$high fixable: crit=$critf high=$highf"
done
column -t -s $'\t' "$OUT_DIR/summary.tsv"
