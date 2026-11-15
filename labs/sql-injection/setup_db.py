#!/usr/local/bin/python3
"""Seed hook (CTF_SEED): run once by ctf-init.sh at container start, with CTF_FLAG set.

Creates the SQLite database with users and the hidden flag (this instance's) in `secrets`.
"""
import os
import sqlite3

DB_PATH = "/tmp/sqli.db"

if os.path.exists(DB_PATH):
    os.remove(DB_PATH)
conn = sqlite3.connect(DB_PATH)
c = conn.cursor()
c.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT, role TEXT)")
c.execute("INSERT INTO users VALUES (1, 'admin', ?, 'admin')", (os.urandom(12).hex(),))
c.execute("INSERT INTO users VALUES (2, 'guest', 'guest123', 'user')")
c.execute("INSERT INTO users VALUES (3, 'operator', 'op_pass', 'user')")
c.execute("CREATE TABLE secrets (id INTEGER PRIMARY KEY, content TEXT)")
c.execute("INSERT INTO secrets VALUES (1, ?)", (os.environ["CTF_FLAG"],))
conn.commit()
conn.close()
os.chmod(DB_PATH, 0o600)
print("[+] Database initialized")
