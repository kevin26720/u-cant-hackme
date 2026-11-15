#!/usr/local/bin/python3
"""Seed hook (CTF_SEED): run once by ctf-init.sh at container start.

Creates the forum's users. Passwords are random: the way in is the SQL injection, not guessing.
"""
import os
import sqlite3

DB_PATH = "/tmp/forum.db"

if os.path.exists(DB_PATH):
    os.remove(DB_PATH)
conn = sqlite3.connect(DB_PATH)
c = conn.cursor()
c.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT)")
c.executemany(
    "INSERT INTO users (username, password) VALUES (?, ?)",
    [("admin", os.urandom(12).hex()), ("z3r0c00l", os.urandom(12).hex()), ("acid_burn", os.urandom(12).hex())],
)
conn.commit()
conn.close()
os.chmod(DB_PATH, 0o600)
