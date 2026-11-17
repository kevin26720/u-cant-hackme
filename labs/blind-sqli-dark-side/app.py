"""Dark Side Blog: a login form with a blind SQL injection."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import sqlite3
import urllib.parse

DB_PATH = "/tmp/darkside.db"


def page(name):
    with open(name, "rb") as f:
        return f.read()


def login(username, password):
    conn = sqlite3.connect(DB_PATH)
    try:
        # VULNERABLE: user input concatenated into the query (CWE-89).
        query = ("SELECT username FROM users WHERE username = '" + username +
                 "' AND password = '" + password + "'")
        return conn.execute(query).fetchone() is not None
    except sqlite3.Error:
        return False  # errors look like a failed login: the only signal is success/failure
    finally:
        conn.close()


class RequestHandler(BaseHTTPRequestHandler):
    def _html(self, body):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._html(page("index.html"))

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        data = urllib.parse.parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
        ok = login(data.get("username", [""])[0], data.get("password", [""])[0])
        self._html(page("login_success.html" if ok else "login_failure.html"))

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Dark Side Blog on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
