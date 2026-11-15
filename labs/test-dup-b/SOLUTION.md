# Writeup: Digital Footprint: Hidden Tracker

## Attack vector

`/logs/access.log` (combined log format) mixes normal shop traffic with a "tracking pixel" client
(`10.13.37.66`) that exfiltrates data: every request to `/static/pixel.gif` carries a sequence
number (`seq`) and 8 hex characters (`d`). The chunks are logged out of order. Sorted by `seq`,
joined and hex-decoded, they give the flag.

## Tools

- `curl`, `awk`, `sort`, `grep`, `xxd`

## Steps

```bash
curl -s http://TARGET/logs/access.log -o access.log
# Requests per client IP: the odd one out
awk '{print $1}' access.log | sort | uniq -c | sort -n
# Its requests
grep '^10.13.37.66' access.log | head
# Reassemble: sort by seq, join d, decode
grep -o 'pixel.gif?seq=[0-9]*&d=[0-9a-f]*' access.log \
  | sed -E 's/.*seq=([0-9]+)&d=([0-9a-f]+)/\1 \2/' | sort -n | awk '{printf "%s", $2}' | xxd -r -p; echo
```

## Flag

Generated for each lab instance: `CTF{hidden_in_logs_<16 hex chars>}`.
