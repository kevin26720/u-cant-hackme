#!/usr/local/bin/python3
"""Seed hook (CTF_SEED): run once by ctf-init.sh at container start, with CTF_FLAG set.

Creates the blog's SQLite database. The attacker's message (with this instance's flag) is stored
in a table the application never queries: the player has to enumerate the schema to find it.
"""
import os
import sqlite3

DB_PATH = "/tmp/darkside.db"

if os.path.exists(DB_PATH):
    os.remove(DB_PATH)
conn = sqlite3.connect(DB_PATH)
c = conn.cursor()
c.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT)")
c.executemany(
    "INSERT INTO users (username, password) VALUES (?, ?)",
    [("admin", os.urandom(12).hex()), ("vader", os.urandom(12).hex())],
)
c.execute("CREATE TABLE shadow_messages (id INTEGER PRIMARY KEY, author TEXT, message TEXT)")
c.execute(
    "INSERT INTO shadow_messages (author, message) VALUES (?, ?)",
    ("darth_sql", "Your blog belongs to the dark side now. " + os.environ["CTF_FLAG"]),
)
conn.commit()
conn.close()
os.chmod(DB_PATH, 0o600)
