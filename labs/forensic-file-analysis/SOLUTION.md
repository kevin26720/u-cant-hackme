# Writeup: Forensic File Analysis: Hidden Message

## Attack vector

`/log.txt` is a 400-line system log. All lines but one repeat a small set of normal messages; the
odd one (from `backupd`) is ROT13-encoded and contains the flag (`CTF{` becomes `PGS{`).

## Tools

- `curl`, `grep`, `tr` (or CyberChef)

## Steps

```bash
curl -s http://TARGET/log.txt -o log.txt
# The intro lines already hint at ROT13 ("Or does it?"). Find the line that is not like the others:
cut -d: -f4- log.txt | sort | uniq -c | sort -n | head
grep backupd log.txt
# Decode it
grep backupd log.txt | cut -d: -f4- | tr 'A-Za-z' 'N-ZA-Mn-za-m'
# note to self: the key is CTF{...}
```

## Flag

Generated for each lab instance: `CTF{HIDDEN_MESSAGE_FOUND_<16 hex chars>}`.
