#!/bin/bash
# Phase 8H: regenerates backend/internal/labs/skilltree.json (the skill tree the backend's unlock rule
# uses, embedded with go:embed) from the frontend's tree, frontend/src/components/skill-tree/data.ts
# (getAllNodes(): each node's templateSlug and its prerequisites' slugs). Run it after moving a node,
# changing a prerequisite or a node's lab, then rebuild the backend. The jest test
# __tests__/lib/skilltree-sync.test.ts fails while the two differ.
#   scripts/infra-tests/export-skilltree.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
FILE=backend/internal/labs/skilltree.json
[ -f "$FILE" ] || echo '{}' > "$FILE"
WRITE_SKILLTREE=1 bash scripts/infra-tests/frontend-test.sh --testPathPattern=skilltree-sync
echo "wrote $FILE ($(grep -c '"key"' "$FILE") nodes)"
