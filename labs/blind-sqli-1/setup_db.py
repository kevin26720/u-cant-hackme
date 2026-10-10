import sqlite3
import hashlib

conn = sqlite3.connect('database.db')
c = conn.cursor()
c.execute('CREATE TABLE IF NOT EXISTS users (username text, password text)')
password = hashlib.sha256('admin'.encode()).hexdigest()
c.execute('INSERT INTO users (username, password) VALUES ('admin', '' + password + '')')
conn.commit()
conn.close()