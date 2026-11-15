# Writeup: Digital Footprint: Metadata Mishap

## Attack vector

The leaked PDF (`/document.pdf`) keeps the metadata of the tool that produced it. The `Author`
field names the leaker and the `Subject` field holds the flag, stored as a PDF hex string
(`<...>`), so a plain `strings | grep CTF` does not find it but any metadata reader does.

## Tools

- `curl`, and `exiftool` or `pdfinfo` (poppler-utils), or `xxd`

## Steps

```bash
curl -s -o document.pdf http://TARGET/document.pdf
exiftool document.pdf      # Author: John Doe, Subject: CTF{...}
# or
pdfinfo document.pdf
# or by hand: the Info dictionary is plain text in the file
grep -a '/Subject' document.pdf | sed -E 's/.*\/Subject <([0-9a-f]+)>.*/\1/' | xxd -r -p
```

## Flag

The document's Subject, generated for each lab instance: `CTF{leaked_by_john_doe_<16 hex chars>}`.
