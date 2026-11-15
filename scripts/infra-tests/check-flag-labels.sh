#!/bin/bash
# Static checks of every scanner-managed lab (labs/*/Dockerfile, reviewed-* skipped like the scanner):
#   - ctf.flag_hash is a SHA-256 (64 lowercase hex characters);
#   - a dynamic lab's ctf.flag_base hashes to its ctf.flag_hash;
#   - a dynamic lab that uses ctf-init.sh ships a copy identical to labs/_template/ctf-init.sh;
#   - the lab's text files have LF line endings in the working copy (what the backend builds from).
# Prints one line per lab and a summary; exit status 1 if any check fails. No secrets are printed:
# flag bases are public labels; nothing here reads a running container.
set -u
cd "$(dirname "$0")/../.."

label() { # label <Dockerfile> <name>: value of LABEL <name>="..." (single- or multi-line LABEL)
  sed -nE "s/.*$2=\"([^\"]*)\".*/\1/p" "$1" | head -1
}

ok=0; fail=0
for df in labs/*/Dockerfile; do
  dir=${df%/Dockerfile}; slug=${dir#labs/}
  case "$slug" in reviewed-*|_template) continue ;; esac
  errs=""
  hash=$(label "$df" ctf.flag_hash); base=$(label "$df" ctf.flag_base)
  printf '%s' "$hash" | grep -qE '^[0-9a-f]{64}$' || errs="$errs flag_hash-not-sha256(${#hash})"
  if [ -n "$base" ]; then
    [ "$(printf '%s' "$base" | sha256sum | cut -c1-64)" = "$hash" ] || errs="$errs flag_base-does-not-hash-to-flag_hash"
    if grep -q 'ctf-init.sh' "$df"; then
      cmp -s "$dir/ctf-init.sh" labs/_template/ctf-init.sh || errs="$errs ctf-init.sh-missing-or-different"
      mode=dynamic
    else
      mode=dynamic-env   # reads CTF_FLAG from its environment (Phase 3 pattern, no ctf-init.sh)
    fi
  else
    mode=static
  fi
  crlf=$(git ls-files --eol -- "$dir" | awk '$2 ~ /crlf/ {print $NF}' | tr '\n' ' ')
  [ -z "$crlf" ] || errs="$errs crlf:$crlf"
  if [ -z "$errs" ]; then ok=$((ok+1)); printf 'ok    %-28s %s\n' "$slug" "$mode"
  else fail=$((fail+1)); printf 'FAIL  %-28s %s:%s\n' "$slug" "$mode" "$errs"; fi
done
echo
echo "$ok ok, $fail failed"
[ "$fail" -eq 0 ]
