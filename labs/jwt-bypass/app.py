"""Vulnerable JWT authentication — algorithm confusion + none bypass."""
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs
import jwt, json, html, base64, time

SECRET = "super_secret_key_2024"
import os
# Per-instance flag from the platform (CTF_FLAG); the original value is only a fallback.
FLAG = os.environ.get("CTF_FLAG") or "CTF{jwt_4lg0_c0nfus10n_byp4ss}"

USERS_DB = {
    "guest": {"password": "guest", "role": "user"},
    "admin": {"password": "REDACTED", "role": "admin"},
}

PAGE = """<!DOCTYPE html>
<html>
<head><title>SecureAPI Gateway</title></head>
<body style="background:#0d1117;color:#c9d1d9;font-family:monospace;padding:30px;max-width:900px;margin:0 auto">
  <h1 style="color:#bd93f9">&#128272; SECURE API GATEWAY</h1>
  <p style="color:#8b949e">JWT-authenticated API portal. Login to get your token.</p>

  <div style="display:flex;gap:20px;margin:20px 0">
    <div style="flex:1;border:1px solid #30363d;padding:20px">
      <h3 style="color:#bd93f9">Login</h3>
      <form method="POST" action="/login">
        <input name="username" placeholder="username" style="width:100%;padding:8px;background:#161b22;color:#c9d1d9;border:1px solid #30363d;font-family:monospace;margin:5px 0;box-sizing:border-box" /><br>
        <input name="password" type="password" placeholder="password" style="width:100%;padding:8px;background:#161b22;color:#c9d1d9;border:1px solid #30363d;font-family:monospace;margin:5px 0;box-sizing:border-box" /><br>
        <button style="padding:8px 15px;background:#238636;color:#fff;border:none;cursor:pointer;font-family:monospace;margin-top:5px">Login</button>
      </form>
      <p style="color:#666;font-size:11px;margin-top:10px">Guest: guest/guest</p>
    </div>

    <div style="flex:1;border:1px solid #30363d;padding:20px">
      <h3 style="color:#bd93f9">Access Admin Panel</h3>
      <form method="POST" action="/admin">
        <label style="font-size:12px">JWT Token:</label><br>
        <textarea name="token" rows="4" style="width:100%;padding:8px;background:#161b22;color:#c9d1d9;border:1px solid #30363d;font-family:monospace;margin:5px 0;box-sizing:border-box"></textarea><br>
        <button style="padding:8px 15px;background:#bd93f9;color:#000;border:none;cursor:pointer;font-family:monospace;margin-top:5px">Access</button>
      </form>
    </div>
  </div>

  {message}

  <div style="margin-top:30px;border:1px solid #30363d;padding:15px;background:#161b22">
    <p style="color:#f0883e;font-size:12px">&#9888; HINTS:</p>
    <ul style="color:#8b949e;font-size:11px">
      <li>The JWT uses HS256. What happens if you change the algorithm to "none"?</li>
      <li>Try decoding the JWT at jwt.io and modifying the payload</li>
      <li>Set "role" to "admin" and "alg" to "none", remove the signature</li>
      <li>Format: header.payload. (empty signature)</li>
    </ul>
  </div>
</body>
</html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE.format(message="").encode())

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode()
        params = parse_qs(body)

        if self.path == "/login":
            username = params.get("username", [""])[0]
            password = params.get("password", [""])[0]
            user = USERS_DB.get(username)
            if user and user["password"] == password:
                token = jwt.encode(
                    {"sub": username, "role": user["role"], "iat": int(time.time())},
                    SECRET, algorithm="HS256"
                )
                msg = f'<div style="border:1px solid #238636;padding:15px;background:#0d1117"><p style="color:#3fb950">&#10004; Logged in as {html.escape(username)}</p><p style="color:#8b949e;font-size:12px">Your JWT:</p><code style="color:#bd93f9;word-break:break-all">{token}</code></div>'
            else:
                msg = '<p style="color:#f85149">Invalid credentials</p>'

        elif self.path == "/admin":
            token = params.get("token", [""])[0].strip()
            try:
                # VULNERABLE: accepts "none" algorithm — no verification
                payload = jwt.decode(token, SECRET, algorithms=["HS256", "none"], options={"verify_signature": False})
                if payload.get("role") == "admin":
                    msg = f'<div style="border:2px solid #bd93f9;padding:20px;background:#161b22"><h2 style="color:#bd93f9">&#127942; ADMIN ACCESS GRANTED</h2><p style="color:#3fb950;font-size:18px">{FLAG}</p></div>'
                else:
                    msg = f'<p style="color:#f0883e">Access denied. Your role: {html.escape(str(payload.get("role", "unknown")))}</p>'
            except Exception as e:
                msg = f'<p style="color:#f85149">JWT Error: {html.escape(str(e))}</p>'
        else:
            msg = ""

        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE.format(message=msg).encode())

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    server = HTTPServer(("0.0.0.0", 80), Handler)
    print("[*] SecureAPI Gateway running on :80")
    server.serve_forever()
