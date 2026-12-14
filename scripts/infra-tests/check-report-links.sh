#!/bin/bash
# Checks that every evidence file or document cited in the reports exists.
#   scripts/infra-tests/check-report-links.sh [report.md ...]
#   (default: every docs/infra-docker/*.md and, since Phase 9B, every docs/frontend/*.md)
# Cited paths are the backticked ones that look like files, resolved against the report's own folder:
# evidence paths (phaseN/... in docs/infra-docker, evidence/... in both) under its evidence/, *.md names
# next to the report (or from the root), repository paths (scripts/, backend/, frontend/, labs/,
# review-worker/, challenges/, docs/, docker-compose*) against the root.
cd "$(dirname "$0")/../.." || exit 1
[ $# -eq 0 ] && set -- docs/infra-docker/*.md docs/frontend/*.md
missing=0; total=0
for r in "$@"; do
  [ -e "$r" ] || continue
  D=$(dirname "$r")
  for p in $(grep -oE '`[^` ]+`' "$r" | tr -d '`' | sort -u); do
    case "$p" in
      phase[0-9]/*|phase[0-9]) f="$D/evidence/$p" ;;
      evidence/*) f="$D/$p" ;;
      [A-Z_]*.md) f="$D/$p"; [ -e "$f" ] || f="$p" ;;
      scripts/*|backend/*|frontend/*|labs/*|review-worker/*|challenges/*|docker-compose*.yml|docs/*) f="$p" ;;
      *) continue ;;
    esac
    case "$f" in *'*'*|*'<'*|*'…'*|*'{'*) continue ;; esac   # globs and placeholders
    total=$((total+1))
    if [ ! -e "$f" ]; then echo "MISSING $r: $p"; missing=$((missing+1)); fi
  done
done
echo "$total references checked, $missing missing"
[ "$missing" -eq 0 ]
