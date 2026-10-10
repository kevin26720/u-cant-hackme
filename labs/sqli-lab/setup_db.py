import sqlite3
import hashlib

conn = sqlite3.connect('users.db')
c = conn.cursor()
c.execute('CREATE TABLE IF NOT EXISTS users (username text, password text)')
c.execute('INSERT INTO users VALUES ('admin', '')
conn.commit()
conn.close()