"""Digital Footprint: Hidden Tracker. An access log where one client exfiltrates data in chunks.

The log is generated in memory at start: a "tracking pixel" carries this instance's flag,
hex-encoded and split across requests that are not in order.
"""
from http.server import BaseHTTPRequestHandler, HTTPServer
import random
import urllib.parse

FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)
CHUNK = 8  # hex characters per request

CLIENTS = ["198.51.100.23", "198.51.100.87", "203.0.113.14", "192.0.2.140", "192.0.2.201"]
PAGES = ["/", "/products", "/products/42", "/cart", "/login", "/static/main.css", "/static/app.js"]
AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2) Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Firefox/121.0",
]
TRACKER_IP = "10.13.37.66"


def build_log(flag):
    rng = random.Random()
    data = flag.encode().hex()
    chunks = [data[i:i + CHUNK] for i in range(0, len(data), CHUNK)]
    order = list(range(len(chunks)))
    rng.shuffle(order)  # the tracker does not send its chunks in order
    events = []
    for _ in range(250):
        events.append((rng.choice(CLIENTS), "GET " + rng.choice(PAGES), 200, rng.choice(AGENTS)))
    for n in order:
        pos = rng.randint(0, len(events))
        req = f"GET /static/pixel.gif?seq={n}&d={chunks[n]}"
        events.insert(pos, (TRACKER_IP, req, 200, "Mozilla/5.0 (compatible; Updater/1.0)"))
    lines = []
    for i, (ip, req, status, agent) in enumerate(events):
        ts = f"14/Mar/2024:10:{(i // 60) % 60:02d}:{i % 60:02d} +0000"
        size = 43 if "pixel.gif" in req else rng.randint(300, 9000)
        lines.append(f'{ip} - - [{ts}] "{req} HTTP/1.1" {status} {size} "-" "{agent}"')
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
        path = urllib.parse.urlparse(self.path).path
        if path == "/logs/access.log":
            self._send(200, "text/plain", LOG)
        elif path == "/":
            self._send(200, "text/html", b"<html><body><h1>Shop web server</h1>"
                                         b"<p>Incident response: the access log of the last hour is at "
                                         b'<a href="/logs/access.log">/logs/access.log</a>.</p></body></html>')
        else:
            self._send(404, "text/plain", b"Not found\n")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Shop web server on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
