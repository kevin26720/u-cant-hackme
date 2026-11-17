"""Broken AES: an encryption service that appends a secret to your data and uses AES-ECB."""
from http.server import BaseHTTPRequestHandler, HTTPServer
import base64
import os
import urllib.parse

from Crypto.Cipher import AES
from Crypto.Util.Padding import pad

FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)

with open(FLAG_PATH, "rb") as f:
    SECRET = f.read().strip()

KEY = os.urandom(16)  # fixed for the life of this lab instance
MAX_INPUT = 4096


def encrypt(data):
    # VULNERABLE: ECB mode (identical plaintext blocks give identical ciphertext blocks) and the
    # secret is appended to attacker-controlled data (CWE-327).
    return AES.new(KEY, AES.MODE_ECB).encrypt(pad(data + SECRET, 16))


PAGE = """<!DOCTYPE html>
<html><head><title>CryptoVault Encryption Service</title></head>
<body style="font-family:monospace;background:#0b1021;color:#c8d3f5;padding:40px;max-width:900px">
<h1>CryptoVault Encryption Service</h1>
<p>Our partners send us their data and we return it encrypted with AES-128, together with our
signature token, so that only we can read it.</p>
<p>API: <code>POST /encrypt</code> with form field <code>data</code> = your data in hex.
The answer is <code>base64(AES-128(data || token))</code>.</p>
<p>Encrypted token (for your records): <code>{token}</code></p>
<form action="/encrypt" method="post">
<input type="text" name="data" placeholder="hex data, e.g. 41414141" size="60">
<input type="submit" value="Encrypt">
</form>
</body></html>"""


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, code, ctype, body):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        token = base64.b64encode(encrypt(b"")).decode()
        self._send(200, "text/html", PAGE.replace("{token}", token).encode())

    def do_POST(self):
        if urllib.parse.urlparse(self.path).path != "/encrypt":
            self._send(404, "text/plain", b"Not found")
            return
        length = int(self.headers.get("Content-Length", 0))
        if length > 4 * MAX_INPUT:
            self._send(413, "text/plain", b"Too much data")
            return
        form = urllib.parse.parse_qs(self.rfile.read(length).decode("ascii", "replace"))
        try:
            data = bytes.fromhex(form.get("data", [""])[0])
        except ValueError:
            self._send(400, "text/plain", b"data must be hex")
            return
        if len(data) > MAX_INPUT:
            self._send(413, "text/plain", b"Too much data")
            return
        self._send(200, "text/plain", base64.b64encode(encrypt(data)) + b"\n")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("CryptoVault on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
