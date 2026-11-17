"""SQLi Lab: a login that greets the user it found, which leaks query results (UNION-based)."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import html
import sqlite3
import urllib.parse

DB_PATH = "/tmp/users.db"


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
        conn = sqlite3.connect(DB_PATH)
        try:
            # VULNERABLE: user input concatenated into the query (CWE-89); the first column of
            # the first row is echoed back in the greeting.
            query = ("SELECT username FROM users WHERE username = '" + username +
                     "' AND password = '" + password + "'")
            row = conn.execute(query).fetchone()
        except sqlite3.Error as e:
            self._send(500, "text/html", f"Database error: {html.escape(str(e))}".encode())
            return
        finally:
            conn.close()
        if row:
            self._send(200, "text/html", f"Login successful! Welcome, {html.escape(str(row[0]))}!".encode())
        else:
            self._send(401, "text/html", b"Invalid credentials")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("SQLi Lab on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
