"""Crypto Starter: a 'secret' message protected with a Caesar cipher (ROT13)."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import codecs
import html
import urllib.parse

FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)

with open(FLAG_PATH) as f:
    SECRET = f.read().strip()


def encrypt(text):
    # "Military-grade" Caesar cipher. The shift is a secret (it is 13).
    return codecs.encode(text, "rot13")


PAGE = """<!DOCTYPE html>
<html><head><title>Crypto Starter</title></head>
<body style="font-family:monospace;background:#101418;color:#d8dee9;padding:40px">
<h1>Crypto Starter</h1>
<p>Our encryption service protects every message with a secret shift.</p>
<p>Encrypted message: <code>{secret}</code></p>
<form action="/encrypt" method="post">
<input type="text" name="message" placeholder="Message to encrypt">
<input type="submit" value="Encrypt">
</form>
{result}
</body></html>"""


class RequestHandler(BaseHTTPRequestHandler):
    def _page(self, result=""):
        body = PAGE.replace("{secret}", html.escape(encrypt(SECRET))).replace("{result}", result)
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(body.encode())

    def do_GET(self):
        self._page()

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        data = urllib.parse.parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
        message = data.get("message", [""])[0]
        self._page(f"<p>Encrypted: <code>{html.escape(encrypt(message))}</code></p>")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Crypto Starter on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
