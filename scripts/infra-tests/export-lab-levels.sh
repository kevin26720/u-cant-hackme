#!/bin/bash
# Snapshot of the real difficulty and points of every active lab except community uploads (not on the
# map; their keys carry a random suffix, so they would differ on every server), taken from the public
# GET /api/labs/templates (the same data the map shows), for the jest test that checks the skill
# tree's order (frontend/__tests__/lib/tree-order.test.ts: no reto easier than its prerequisites).
#   scripts/infra-tests/export-lab-levels.sh           rewrites frontend/__tests__/fixtures/lab-levels.json
#   CHECK=1 scripts/infra-tests/export-lab-levels.sh   only compares it with the live API (exit 1 on drift)
# Re-run it after changing a lab's ctf.difficulty / ctf.points (or a download's challenge.json) and
# publishing it, then re-run jest. Needs the stack up (backend on 127.0.0.1:4000).
set -euo pipefail
cd "$(dirname "$0")/../.."
FIXTURE=frontend/__tests__/fixtures/lab-levels.json
API=${API:-http://127.0.0.1:4000/api}
TMP=$(mktemp -d)
trap 'rm -rf "${TMP:?}"' EXIT
curl -sf "$API/labs/templates" -o "$TMP/templates.json"
# Keyed by the lab's key (docker_image or MinIO folder), sorted, one line per lab: stable diffs.
docker run --rm -i node:22-alpine node -e '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const out = {};
  for (const t of JSON.parse(s).sort((a, b) => a.key.localeCompare(b.key))) {
    // Community uploads are not on the map and their keys differ on every server.
    if (!t.key || t.generated_by === "review") continue;
    out[t.key] = { difficulty: t.difficulty, points: t.flags?.[0]?.points ?? null };
  }
  const lines = Object.entries(out).map(([k, v]) => "  " + JSON.stringify(k) + ": " + JSON.stringify(v));
  process.stdout.write("{\n" + lines.join(",\n") + "\n}\n");
});' < "$TMP/templates.json" > "$TMP/lab-levels.json"
if [ "${CHECK:-0}" = 1 ]; then
  if diff -u "$FIXTURE" "$TMP/lab-levels.json"; then
    echo "fixture up to date ($(grep -c '"difficulty"' "$FIXTURE") labs)"
  else
    echo "fixture differs from the live API: re-run without CHECK=1"; exit 1
  fi
else
  mkdir -p "$(dirname "$FIXTURE")"
  cp "$TMP/lab-levels.json" "$FIXTURE"
  echo "wrote $FIXTURE ($(grep -c '"difficulty"' "$FIXTURE") labs)"
fi
