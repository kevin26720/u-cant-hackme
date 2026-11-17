"""Forensic Analysis: Hidden Messages. A web server log with a message in a request header.

The log is generated in memory at start, with this instance's flag in it.
"""
from http.server import BaseHTTPRequestHandler, HTTPServer
import random
from urllib.parse import urlparse

PORT = 80
FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)

AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0",
    "curl/8.4.0",
    "Googlebot/2.1 (+http://www.google.com/bot.html)",
]
PATHS = ["/", "/index.html", "/about", "/contact", "/static/app.js", "/favicon.ico"]


def build_log(flag):
    rng = random.Random()
    lines, hidden_at = [], rng.randint(40, 90)
    for i in range(120):
        ts = f"2024-01-01 00:{i // 60:02d}:{i % 60:02d}"
        if i == hidden_at:
            lines.append(f"{ts} POST /contact HTTP/1.1 200 OK")
            lines.append(f"User-Agent: {flag}")
        else:
            lines.append(f"{ts} GET {rng.choice(PATHS)} HTTP/1.1 200 OK")
            lines.append(f"User-Agent: {rng.choice(AGENTS)}")
    return ("\n".join(lines) + "\n").encode()


with open(FLAG_PATH) as f:
    LOG = build_log(f.read().strip())


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, code, ctype, body):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/log":
            self._send(200, "text/plain", LOG)
        elif path == "/":
            self._send(200, "text/html", b'<html><body><h1>Web server</h1>'
                                         b'<p>Request log: <a href="/log">/log</a></p></body></html>')
        else:
            self._send(404, "text/plain", b"Not Found")

    def do_POST(self):
        self._send(200, "text/plain", b"Received")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Log server on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("", PORT), RequestHandler).serve_forever()
