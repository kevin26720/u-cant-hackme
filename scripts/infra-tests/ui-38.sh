#!/bin/bash
# Browser check of Phase 38 (terms checkbox on /register + notice under Google/GitHub). No account is created or needed:
# the sign-up is only submitted WITHOUT the box ticked, which the form blocks before any request.
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV): scripts/infra-tests/ui-38.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-38}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" \
  sh -c 'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_38.py' 2>&1)
echo "$RES" | sed 's/^/     /'
has() { echo "$RES" | grep -qF -- "$1"; }
for s in 1366x768 1920x1080 2560x1440; do
  check "register ($s): checkbox before the button, link in a new tab, submit blocked with a visible error, no overflow" has "register $s: ok=True"
done
check "notice under Google/GitHub on /register and /login, buttons unchanged" has "notice: ok=True"
check "no page errors" has "errors 0"
echo "     screenshots: $OUT"
summary
