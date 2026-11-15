"""Vulnerable guestbook — Stored XSS + cookie theft challenge."""
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs
import html as htmlmod, json, time

import os
# Per-instance flag from the platform (CTF_FLAG); the original value is only a fallback.
FLAG = os.environ.get("CTF_FLAG") or "CTF{st0r3d_xss_c00ki3_th3ft}"
MESSAGES = []
ADMIN_COOKIE = "session=ADMIN_TOKEN_" + FLAG

PAGE_TEMPLATE = """<!DOCTYPE html>
<html>
<head><title>GuestBook v2.0</title></head>
<body style="background:#0d1117;color:#c9d1d9;font-family:monospace;padding:30px;max-width:800px;margin:0 auto">
  <h1 style="color:#58a6ff">&#128221; GUESTBOOK v2.0</h1>
  <p style="color:#8b949e">Leave a message for the admin. The admin bot reviews all messages every 30 seconds.</p>
  <div style="border:1px solid #30363d;padding:15px;margin:20px 0">
    <form method="POST" action="/post">
      <label style="color:#58a6ff">Your message:</label><br>
      <textarea name="message" rows="3" style="width:100%;background:#161b22;color:#c9d1d9;border:1px solid #30363d;padding:10px;font-family:monospace;box-sizing:border-box;margin:8px 0"></textarea><br>
      <button style="padding:8px 20px;background:#238636;color:#fff;border:none;cursor:pointer;font-family:monospace">Post Message</button>
    </form>
  </div>
  <h3 style="color:#58a6ff">Messages:</h3>
  <div id="messages">{messages}</div>
  <div style="margin-top:30px;padding:15px;border:1px solid #30363d;background:#161b22">
    <p style="color:#f0883e;font-size:12px">&#9888; HINT: The admin bot visits this page with a special cookie. Can you steal it?</p>
    <p style="color:#8b949e;font-size:11px">Admin cookie endpoint: <a href="/admin/cookie-jar" style="color:#58a6ff">/admin/cookie-jar</a></p>
  </div>
</body>
</html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            msgs_html = ""
            for m in MESSAGES[-20:]:
                # VULNERABLE: no sanitization on output
                msgs_html += f'<div style="border-bottom:1px solid #21262d;padding:10px 0"><span style="color:#8b949e;font-size:11px">{m["time"]}</span><br>{m["content"]}</div>'
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(PAGE_TEMPLATE.format(messages=msgs_html).encode())
        elif self.path == "/admin/cookie-jar":
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(f"Admin cookie: {ADMIN_COOKIE}\n\nThe flag is inside the cookie value.\n".encode())
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == "/post":
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length).decode()
            params = parse_qs(body)
            message = params.get("message", [""])[0]
            if message.strip():
                MESSAGES.append({
                    "content": message,  # NOT sanitized — XSS vulnerability
                    "time": time.strftime("%Y-%m-%d %H:%M:%S")
                })
            self.send_response(302)
            self.send_header("Location", "/")
            self.end_headers()
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 80), Handler)
    print("[*] GuestBook running on :80")
    server.serve_forever()
