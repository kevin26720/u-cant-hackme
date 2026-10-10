"""Setup SQLite DB with users and a hidden flag."""
import sqlite3

conn = sqlite3.connect("/app/database.db")
c = conn.cursor()
c.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT, role TEXT)")
c.execute("INSERT INTO users VALUES (1, 'admin', 's3cr3t_p4ss!', 'admin')")
c.execute("INSERT INTO users VALUES (2, 'guest', 'guest123', 'user')")
c.execute("INSERT INTO users VALUES (3, 'operator', 'op_pass', 'user')")
c.execute("CREATE TABLE secrets (id INTEGER PRIMARY KEY, content TEXT)")
c.execute("INSERT INTO secrets VALUES (1, 'CTF{sql_1nj3ct10n_m4st3r}')")
conn.commit()
conn.close()
print("[+] Database initialized")
