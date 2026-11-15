#!/bin/bash
# Checks that every evidence file or document cited in the infra-docker reports exists.
#   scripts/infra-tests/check-report-links.sh [report.md ...]   (default: every docs/infra-docker/*.md)
# Cited paths are the backticked ones that look like files: evidence paths (phaseN/...) are
# resolved against docs/infra-docker/evidence/, *.md names against docs/infra-docker/, repository
# paths (scripts/, backend/, labs/, review-worker/, challenges/, docker-compose*) against the root.
cd "$(dirname "$0")/../.." || exit 1
D=docs/infra-docker
[ $# -eq 0 ] && set -- $D/*.md
missing=0; total=0
for r in "$@"; do
  for p in $(grep -oE '`[^` ]+`' "$r" | tr -d '`' | sort -u); do
    case "$p" in
      phase[0-9]/*|phase[0-9]) f="$D/evidence/$p" ;;
      evidence/*) f="$D/$p" ;;
      [A-Z_]*.md) f="$D/$p"; [ -e "$f" ] || f="$p" ;;
      scripts/*|backend/*|labs/*|review-worker/*|challenges/*|docker-compose*.yml|docs/*) f="$p" ;;
      *) continue ;;
    esac
    case "$f" in *'*'*|*'<'*|*'…'*|*'{'*) continue ;; esac   # globs and placeholders
    total=$((total+1))
    if [ ! -e "$f" ]; then echo "MISSING $r: $p"; missing=$((missing+1)); fi
  done
done
echo "$total references checked, $missing missing"
[ "$missing" -eq 0 ]
