# Writeup: Forensic Analysis: Hidden Messages

## Attack vector

`/log` is the web server's request log: every request line is followed by the client's
`User-Agent`. One `POST /contact` request carries the flag as its User-Agent.

## Tools

- `curl`, `grep`, `sort`, `uniq`

## Steps

```bash
curl -s http://TARGET/log -o log.txt
# List the User-Agents seen and how often: the odd one appears once
grep '^User-Agent:' log.txt | sort | uniq -c | sort -n
```

## Flag

The odd User-Agent, generated for each lab instance: `CTF{HIDDEN_IN_PLAIN_SIGHT_<16 hex chars>}`.
