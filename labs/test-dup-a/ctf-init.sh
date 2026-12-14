#!/bin/sh
# ctf-init.sh - standard entrypoint of a container lab with a per-instance flag.
#
# The backend starts every container of a "dynamic" lab (Dockerfile label ctf.flag_base) with
# CTF_FLAG=<base + random suffix> and a small tmpfs at /run/ctf (mode 1777). This script, run as
# the image's USER, writes the flag to /run/ctf/flag, runs an optional seed hook, removes CTF_FLAG
# from the environment and execs the lab's command. The lab's usual flag path (/flag.txt,
# /root/flag.txt...) is a symlink to /run/ctf/flag created at build time, so the lab itself does
# not change. Works with a read-only root filesystem (strict profile) too.
#
# Copy this file into the lab directory (each lab is its own build context) and see
# labs/_template/Dockerfile.example. Environment knobs (set with ENV in the Dockerfile):
#   CTF_FLAG_MODE   mode of the flag file (default 444; 600 for a root-only flag)
#   CTF_SEED        optional executable run once with CTF_FLAG set (e.g. put the flag in a database)
#
# The flag is never printed: a dedicated lab's logs are readable by its owner.
set -eu

if [ -z "${CTF_FLAG:-}" ]; then
  echo "ctf-init: CTF_FLAG is not set (is the template's flag_mode dynamic?)" >&2
  exit 1
fi
if [ ! -d /run/ctf ] || [ ! -w /run/ctf ]; then
  echo "ctf-init: /run/ctf is missing or not writable (the backend mounts it for dynamic labs)" >&2
  exit 1
fi

umask 077
printf '%s\n' "$CTF_FLAG" > /run/ctf/flag
chmod "${CTF_FLAG_MODE:-444}" /run/ctf/flag

if [ -n "${CTF_SEED:-}" ]; then
  "$CTF_SEED"
fi

unset CTF_FLAG
exec "$@"
