#!/usr/local/bin/python3
"""Seed hook (CTF_SEED): run once by ctf-init.sh at container start, with CTF_FLAG set.

Creates the SQLite database. The admin's password is this instance's flag.
"""
import os
import sqlite3

DB_PATH = "/tmp/blind1.db"

if os.path.exists(DB_PATH):
    os.remove(DB_PATH)
conn = sqlite3.connect(DB_PATH)
c = conn.cursor()
c.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT)")
c.executemany(
    "INSERT INTO users (username, password) VALUES (?, ?)",
    [("admin", os.environ["CTF_FLAG"]), ("guest", "guest"), ("j.smith", "Summer2024!")],
)
conn.commit()
conn.close()
os.chmod(DB_PATH, 0o600)
