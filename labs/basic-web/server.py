"""Minimal vulnerable web app with a hidden flag."""
from http.server import HTTPServer, BaseHTTPRequestHandler
import html

import os
# Per-instance flag from the platform (CTF_FLAG); the original value is only a fallback.
FLAG = os.environ.get("CTF_FLAG") or "CTF{w3lcome_to_cibersistema}"

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"""<!DOCTYPE html>
<html>
<head><title>Basic Web Challenge</title></head>
<body style="background:#111;color:#eee;font-family:monospace;padding:40px">
  <h1>Welcome to the Basic Web Challenge</h1>
  <p>Find the hidden flag on this server.</p>
  <p>Hint: try looking at different endpoints...</p>
</body>
</html>""")
        elif self.path == "/robots.txt":
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"User-agent: *\nDisallow: /secret\n")
        elif self.path == "/secret":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            body = f"<pre>{html.escape(FLAG)}</pre>"
            self.wfile.write(body.encode())
        else:
            self.send_response(404)
            self.end_headers()
            self.wfile.write(b"Not found")

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    server = HTTPServer(("0.0.0.0", 80), Handler)
    print("Listening on :80")
    server.serve_forever()
