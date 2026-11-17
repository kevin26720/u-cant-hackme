"""Caesar's Cipher: the flag is encrypted with a Caesar cipher; the service also encrypts for you."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import html
import secrets
import urllib.parse

FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)

with open(FLAG_PATH) as f:
    FLAG = f.read().strip()

SHIFT = secrets.randbelow(25) + 1  # 1..25, chosen at every start


def encrypt(text, shift=SHIFT):
    out = []
    for ch in text:
        if ch.isascii() and ch.isalpha():
            base = 97 if ch.islower() else 65
            out.append(chr((ord(ch) - base + shift) % 26 + base))
        else:
            out.append(ch)
    return "".join(out)


FORM = (b'<br><form action="/" method="post">'
        b'<input type="text" name="message" placeholder="Message">'
        b'<input type="submit" value="Encrypt"></form>')


class RequestHandler(BaseHTTPRequestHandler):
    def _html(self, body):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._html(f"Encrypted flag: <code>{html.escape(encrypt(FLAG))}</code>".encode() + FORM)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        data = urllib.parse.parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
        message = data.get("message", [""])[0]
        self._html(f"Encrypted message: <code>{html.escape(encrypt(message))}</code>".encode() + FORM)

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Starting httpd...", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
