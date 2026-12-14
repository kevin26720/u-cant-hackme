#!/bin/bash
# UI check of Phase 8F in a real browser (headless Chromium, Playwright), signed in as the admin.
# Read-only (changes nothing). On /mapa, official tree:
#   - screenshots of the map, a detail panel, the grid and the grid filtered by "experto";
#   - the 52 nodes are drawn and no two discs overlap;
#   - the detail panel of 7 nodes (3 of them new in 8F) shows the real level, duration and points of
#     its lab; the expected values are read from GET /api/labs/templates, not written here;
#   - every grid card shows level and points; the "experto" filter keeps exactly the insane labs.
# Screenshots go to $OUT (default: a temporary directory; printed at the end).
# Usage (repository root, stack up, Git Bash WITHOUT exporting MSYS_NO_PATHCONV):
#   scripts/infra-tests/ui-8f.sh
#   MEASURE_ONLY=1 scripts/infra-tests/ui-8f.sh   only measures the map (node count, overlaps), e.g. on
#                                                 an older frontend image for comparison
set -u
cd "$(dirname "$0")/../.." || exit 1
. challenges/e2e/lib.sh
OUT=${OUT:-$E2E_TMP/ui-8f}
mkdir -p "$OUT"
PLAYWRIGHT_IMAGE=${PLAYWRIGHT_IMAGE:-mcr.microsoft.com/playwright/python:v1.49.0-noble}
FRONT=$(docker compose ps -q frontend)
# Next listens on the container's own address (HOSTNAME), not on loopback.
FRONT_IP=$(docker inspect "$FRONT" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
PWA=$(grep ^ADMIN_PASSWORD .env | cut -d= -f2 | tr -d '\r')

# Node title on the map -> its lab's key. The panel must show that lab's real data.
NODES='{"JWT / sesiones":"jwt-bypass","Blind SQLi avanzada":"blind-sqli-dark-side",
"Subida de archivos y Path Traversal":"file-upload","Mensaje oculto en un log":"test-dup-a",
"SSTI":"ssti-template-vault","Cadena de custodia":"tree-cadena-de-custodia","ECC mal implementada":"tree-ecc-mal-implementada"}'
# Titles of the 7 nodes added in 8F (maskId >= 45 in data.ts).
NEW_TITLES='["Mensaje oculto en un log","Logs del servidor web","SQLi en un foro","Extracción con SQLi",
"Blind SQLi avanzada","Prompt injection","SSTI"]'
curl -sf "$API/labs/templates" -o "$E2E_TMP/templates.json" || { echo "GET /labs/templates failed"; exit 1; }
PROBES=$(docker run --rm -i -e NODES="$NODES" node:22-alpine node -e '
const L = { easy: "básico", medium: "intermedio", hard: "avanzado", insane: "experto" };
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const byKey = Object.fromEntries(JSON.parse(s).map((t) => [t.key, t]));
  const out = {};
  for (const [title, key] of Object.entries(JSON.parse(process.env.NODES))) {
    const t = byKey[key];
    out[title] = t ? [L[t.difficulty], t.max_time_minutes + " min", String(t.flags[0].points)] : ["missing"];
  }
  process.stdout.write(JSON.stringify(out));
});' < "$E2E_TMP/templates.json")
INSANE=$(docker run --rm -i node:22-alpine node -e '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  console.log(JSON.parse(s).filter((t) => t.difficulty === "insane").map((t) => t.key).join(" "));
});' < "$E2E_TMP/templates.json")
echo "     insane labs: $INSANE"

ROOT=$(pwd -W 2>/dev/null || pwd)
OUTW=$(cd "$OUT" && { pwd -W 2>/dev/null || pwd; })
RES=$(MSYS_NO_PATHCONV=1 docker run --rm --network "container:$FRONT" -e BASE="http://$FRONT_IP:3000" -e ADMIN_PASSWORD="$PWA" \
  -e PROBES="$PROBES" -e NEW_TITLES="$NEW_TITLES" -e MEASURE_ONLY="${MEASURE_ONLY:-0}" -v "$ROOT/scripts/infra-tests/ui:/ui:ro" -v "$OUTW:/out" "$PLAYWRIGHT_IMAGE" sh -c \
  'pip install -q --break-system-packages playwright==1.49.0 >/dev/null 2>&1; python3 -I /ui/ui_8f.py' 2>&1)
echo "$RES" | sed 's/^/     /'
val() { echo "$RES" | sed -nE "s/^$1 (.*)$/\1/p"; }
check "login in the browser" test "$(val login)" = 200
check "map draws the 52 nodes" test "$(val map-nodes)" = 52
check "the 7 new nodes are drawn" test "$(val new-nodes-drawn)" = 7
check "no two discs overlap on the map" test "$(val map-overlaps)" = 0
# Labels of the traced nodes already touched each other before 8F (listed above, informative);
# the new nodes must not add any.
check "no title label of a new node overlaps another label or disc" test "$(val label-overlaps-new)" = 0
check "detail panel shows the real level / duration / points (7 nodes, 3 new)" \
  test "$(grep -c '^panel ok ' <<< "$RES")/$(grep -c '^panel ' <<< "$RES")" = 7/7
check "grid shows the 52 cards" test "$(val grid-cards)" = 52
check "every grid card shows level and points" test "$(val grid-cards-with-level-and-points)" = 52
check "level and points are not cut off on any card (detail panel open)" test "$(val grid-cards-cut | cut -d' ' -f1)" = 0
# 4 insane labs are on the map (rce-chain-final + 3 crypto); the filter must keep exactly those.
check "filter \"experto\" keeps the insane labs on the map (4)" test "$(val filter-experto | cut -d' ' -f1)" = 4
check "no page error" test "$(val page-errors)" = 0
echo "screenshots: $OUT"
summary
