#!/usr/local/bin/python3
"""Seed hook (CTF_SEED): run once by ctf-init.sh at container start, with CTF_FLAG set.

The admin's password is this instance's flag.
"""
import os
import sqlite3

DB_PATH = "/tmp/users.db"

if os.path.exists(DB_PATH):
    os.remove(DB_PATH)
conn = sqlite3.connect(DB_PATH)
c = conn.cursor()
c.execute("CREATE TABLE users (username TEXT, password TEXT)")
c.executemany(
    "INSERT INTO users VALUES (?, ?)",
    [("admin", os.environ["CTF_FLAG"]), ("alice", "alice2024"), ("bob", "letmein")],
)
conn.commit()
conn.close()
os.chmod(DB_PATH, 0o600)
