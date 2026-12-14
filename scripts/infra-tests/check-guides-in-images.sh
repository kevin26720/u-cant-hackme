#!/bin/bash
# Phase 8G: no lab image contains a lab's hints or writeup. The backend leaves HINTS.json and SOLUTION.md
# out of the build context (docker.IsGuideFile), so a "COPY . ." cannot put the solution inside the
# container a player attacks.
# The images checked are exactly the ones a start would use now: `server lab-images` prints
# ctf-lab-<image>:<docker.ContextTag> for every live container template (build them first, e.g. with
# challenges/e2e/labs.sh or the triage). Each one is listed with `docker export | tar -t` (many lab
# images have no shell nor find). Older tags of the same repositories are build caches that are never
# started again (their tag no longer matches the files) and are not checked.
#   scripts/infra-tests/check-guides-in-images.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
LIST=$(MSYS_NO_PATHCONV=1 docker compose exec -T backend /app/server lab-images) || { echo "server lab-images failed"; exit 1; }
ok=0; fail=0; missing=0
while read -r kind ref rest; do
  case "$kind" in
    missing) missing=$((missing+1)); printf 'MISS  %s %s\n' "$ref" "$rest"; continue ;;
    image) ;;
    *) continue ;;
  esac
  if ! docker image inspect "$ref" >/dev/null 2>&1; then
    missing=$((missing+1)); printf 'MISS  %-70s not built yet\n' "$ref"; continue
  fi
  cid=$(docker create "$ref" 2>/dev/null) || { printf 'FAIL  %-70s cannot create a container\n' "$ref"; fail=$((fail+1)); continue; }
  hits=$(docker export "$cid" | tar -t 2>/dev/null | grep -iE '(^|/)(SOLUTION\.md|HINTS\.json)$' | tr '\n' ' ')
  docker rm "$cid" >/dev/null
  if [ -z "$hits" ]; then ok=$((ok+1)); printf 'ok    %s\n' "$ref"
  else fail=$((fail+1)); printf 'FAIL  %-70s %s\n' "$ref" "$hits"; fi
done <<< "$LIST"
echo
echo "$ok ok, $fail failed, $missing not built"
[ "$fail" -eq 0 ] && [ "$missing" -eq 0 ]
