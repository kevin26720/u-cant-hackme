"""Blind SQL injection: the login only answers "success" or "failure"."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import sqlite3
import urllib.parse

DB_PATH = "/tmp/blind1.db"


def check_login(username, password):
    conn = sqlite3.connect(DB_PATH)
    try:
        # VULNERABLE: user input concatenated into the query (CWE-89).
        query = ("SELECT id FROM users WHERE username = '" + username +
                 "' AND password = '" + password + "'")
        return conn.execute(query).fetchone() is not None
    except sqlite3.Error:
        # Errors are hidden: the attacker only gets a true/false answer (blind).
        return False
    finally:
        conn.close()


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, code, ctype, body):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/style.css":
            with open("style.css", "rb") as f:
                self._send(200, "text/css", f.read())
            return
        with open("index.html", "rb") as f:
            self._send(200, "text/html", f.read())

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        data = urllib.parse.parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
        username = data.get("username", [""])[0]
        password = data.get("password", [""])[0]
        if check_login(username, password):
            self._send(200, "text/html", b"Login successful!")
        else:
            self._send(401, "text/html", b"Invalid username or password.")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Starting httpd on port 80...", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
