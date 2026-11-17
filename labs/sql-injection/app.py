"""Vulnerable login form — SQL Injection challenge."""
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse
import sqlite3, html, json

DB_PATH = "/tmp/sqli.db"

LOGIN_HTML = """<!DOCTYPE html>
<html>
<head><title>SecureCorp Login</title></head>
<body style="background:#0a0a0a;color:#00ff41;font-family:monospace;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0">
<div style="border:1px solid #00ff41;padding:40px;width:320px">
  <h2 style="text-align:center;margin-bottom:20px">&#128274; SECURECORP LOGIN</h2>
  <form method="POST" action="/login">
    <div style="margin-bottom:15px">
      <label>USERNAME</label><br>
      <input name="username" style="width:100%;padding:8px;background:#111;border:1px solid #00ff41;color:#00ff41;font-family:monospace;box-sizing:border-box" />
    </div>
    <div style="margin-bottom:15px">
      <label>PASSWORD</label><br>
      <input name="password" type="password" style="width:100%;padding:8px;background:#111;border:1px solid #00ff41;color:#00ff41;font-family:monospace;box-sizing:border-box" />
    </div>
    <button style="width:100%;padding:10px;background:#00ff41;color:#000;border:none;font-family:monospace;font-weight:bold;cursor:pointer">ACCESS</button>
  </form>
  {message}
</div>
</body>
</html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(LOGIN_HTML.format(message="").encode())

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode()
        params = parse_qs(body)
        username = params.get("username", [""])[0]
        password = params.get("password", [""])[0]

        conn = sqlite3.connect(DB_PATH)
        c = conn.cursor()
        # VULNERABLE: SQL Injection — no parameterized query
        query = f"SELECT * FROM users WHERE username='{username}' AND password='{password}'"
        try:
            c.execute(query)
            user = c.fetchone()
            if user:
                # Check if admin
                if user[3] == "admin":
                    c.execute("SELECT content FROM secrets LIMIT 1")
                    secret = c.fetchone()
                    msg = f"<p style='color:#ff0;margin-top:20px'>&#9733; Welcome admin! Secret: {html.escape(secret[0])}</p>"
                else:
                    msg = f"<p style='margin-top:20px'>Welcome {html.escape(user[1])}. You don't have admin access.</p>"
            else:
                msg = "<p style='color:#f00;margin-top:20px'>&#10008; Invalid credentials</p>"
        except Exception as e:
            msg = f"<p style='color:#f00;margin-top:20px'>SQL Error: {html.escape(str(e))}</p>"
        conn.close()

        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(LOGIN_HTML.format(message=msg).encode())

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    server = HTTPServer(("0.0.0.0", 80), Handler)
    print("[*] SecureCorp Login running on :80")
    server.serve_forever()
