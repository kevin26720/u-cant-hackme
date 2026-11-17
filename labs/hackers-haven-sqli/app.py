"""Hacker's Haven forum: SQL injection in the login gives access to the admin panel."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import html
import secrets
import sqlite3
import urllib.parse

DB_PATH = "/tmp/forum.db"
FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)
SESSIONS = {}  # session token -> username


def read_flag():
    with open(FLAG_PATH) as f:
        return f.read().strip()


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="text/html", headers=()):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _session_user(self):
        for part in self.headers.get("Cookie", "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == "session" and value in SESSIONS:
                return SESSIONS[value]
        return None

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path in ("/", "/login"):
            with open("index.html", "rb") as f:
                self._send(200, f.read())
        elif path == "/style.css":
            with open("style.css", "rb") as f:
                self._send(200, f.read(), "text/css")
        elif path == "/admin":
            user = self._session_user()
            if user is None:
                self._send(302, b"", headers=[("Location", "/login")])
            elif user != "admin":
                self._send(403, f"Welcome {html.escape(user)}. The admin panel is for admins only.".encode())
            else:
                self._send(200, f"<h1>Admin panel</h1><p>Forum secret: {html.escape(read_flag())}</p>".encode())
        else:
            self._send(404, b"Not found")

    def do_POST(self):
        if urllib.parse.urlparse(self.path).path != "/login":
            self._send(404, b"Not found")
            return
        length = int(self.headers.get("Content-Length", 0))
        data = urllib.parse.parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
        username = data.get("username", [""])[0]
        password = data.get("password", [""])[0]
        conn = sqlite3.connect(DB_PATH)
        try:
            # VULNERABLE: user input concatenated into the query (CWE-89).
            query = ("SELECT username FROM users WHERE username = '" + username +
                     "' AND password = '" + password + "'")
            row = conn.execute(query).fetchone()
        except sqlite3.Error:
            row = None
        finally:
            conn.close()
        if row:
            token = secrets.token_hex(16)
            SESSIONS[token] = row[0]
            self._send(302, b"", headers=[("Location", "/admin"),
                                          ("Set-Cookie", f"session={token}; HttpOnly; Path=/")])
        else:
            self._send(401, b"Invalid credentials")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Hacker's Haven on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
