"""SecureVault — Insecure Direct Object Reference (IDOR) Challenge.

A secure-looking notes vault where each user has private notes.
The API endpoint /api/notes?user_id=<id> fails to verify that the
requesting session owns the queried user_id (CWE-639 / OWASP A01:2021),
allowing horizontal privilege escalation. The flag is stored in the
admin user's private note (user_id=1).
"""

from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse
import html
import hashlib
import json
import os
import secrets
import time

FLAG = os.environ.get("CTF_FLAG", open("/flag.txt").read().strip())

# ── In-memory "database" ──
USERS = {
    1: {"username": "vault_admin",   "password": "Sup3rS3cur3!Adm1n#2026", "role": "admin"},
    2: {"username": "alice_sec",     "password": "alice1234",               "role": "analyst"},
    3: {"username": "bob_pentester", "password": "bob5678",                 "role": "analyst"},
    4: {"username": "guest",         "password": "guest",                   "role": "guest"},
}

NOTES = {
    1: [
        {"id": 1, "title": "🔒 CLASSIFIED — Root Flag",     "content": f"TOP SECRET — Flag: {FLAG}", "created": "2026-01-15T08:00:00Z"},
        {"id": 2, "title": "Server Maintenance Schedule",   "content": "Monthly patching every first Saturday at 02:00 UTC.", "created": "2026-02-10T14:30:00Z"},
    ],
    2: [
        {"id": 3, "title": "Penetration Test Notes",       "content": "Found XSS in search endpoint. Reported to dev team.", "created": "2026-03-22T11:00:00Z"},
        {"id": 4, "title": "VPN Access Credentials",       "content": "VPN server: vpn.internal.corp — ask IT for cert renewal.", "created": "2026-04-01T09:15:00Z"},
    ],
    3: [
        {"id": 5, "title": "Bug Bounty Findings",          "content": "Open redirect on /callback?next= parameter.", "created": "2026-05-18T16:45:00Z"},
    ],
    4: [
        {"id": 6, "title": "Welcome",                      "content": "Welcome to SecureVault! Your notes are private and encrypted.", "created": "2026-06-01T00:00:00Z"},
    ],
}

SESSIONS: dict[str, int] = {}

def create_session(user_id: int) -> str:
    token = secrets.token_hex(24)
    SESSIONS[token] = user_id
    return token

def get_session_user(cookie_header: str | None) -> int | None:
    if not cookie_header:
        return None
    for part in cookie_header.split(";"):
        k, _, v = part.strip().partition("=")
        if k == "session":
            return SESSIONS.get(v)
    return None


HTML_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SecureVault // Private Notes System</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');
    :root {
      --bg: #0a0e1a;
      --surface: #111827;
      --surface-2: #1a2332;
      --border: #1e293b;
      --border-hover: #334155;
      --accent: #6366f1;
      --accent-glow: rgba(99,102,241,0.25);
      --cyan: #22d3ee;
      --emerald: #34d399;
      --amber: #fbbf24;
      --rose: #fb7185;
      --text: #e2e8f0;
      --muted: #64748b;
      --danger: #ef4444;
      --radius: 10px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Inter', -apple-system, system-ui, sans-serif;
      min-height: 100vh;
    }
    .top-bar {
      background: linear-gradient(135deg, rgba(99,102,241,0.08), rgba(34,211,238,0.05));
      border-bottom: 1px solid var(--border);
      padding: 14px 28px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-icon {
      width: 36px; height: 36px;
      background: linear-gradient(135deg, var(--accent), var(--cyan));
      border-radius: 8px;
      display: flex; align-items: center; justify-content: center;
      font-size: 18px; font-weight: 700; color: #fff;
    }
    .brand h1 { font-size: 18px; font-weight: 700; color: #fff; letter-spacing: -0.3px; }
    .brand small { font-size: 11px; color: var(--muted); font-weight: 500; }
    .user-pill {
      display: flex; align-items: center; gap: 8px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 6px 14px 6px 10px;
      font-size: 12px; color: var(--text);
    }
    .user-pill .dot {
      width: 8px; height: 8px; border-radius: 50%;
      background: var(--emerald);
      box-shadow: 0 0 6px var(--emerald);
    }
    .container {
      max-width: 1100px;
      margin: 0 auto;
      padding: 30px 24px;
    }

    /* ── Login ── */
    .login-wrapper {
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 80vh;
    }
    .login-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 36px 32px;
      width: 380px;
      box-shadow: 0 8px 40px rgba(0,0,0,0.5);
    }
    .login-card h2 {
      font-size: 20px; color: #fff; margin-bottom: 6px;
    }
    .login-card .sub {
      font-size: 13px; color: var(--muted); margin-bottom: 24px;
    }
    .form-group { margin-bottom: 16px; }
    .form-group label {
      display: block; font-size: 12px; font-weight: 600;
      color: var(--muted); text-transform: uppercase;
      letter-spacing: 0.5px; margin-bottom: 6px;
    }
    .form-group input {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 10px 14px;
      border-radius: 8px;
      font-family: 'Inter', sans-serif;
      font-size: 14px;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .form-group input:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 3px var(--accent-glow);
    }
    .btn-primary {
      width: 100%;
      background: linear-gradient(135deg, var(--accent), #818cf8);
      color: #fff;
      border: none;
      padding: 12px;
      border-radius: 8px;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
      transition: opacity 0.2s, transform 0.1s;
      margin-top: 8px;
    }
    .btn-primary:hover { opacity: 0.9; }
    .btn-primary:active { transform: scale(0.98); }
    .login-hint {
      margin-top: 20px;
      padding: 12px;
      background: rgba(34,211,238,0.06);
      border: 1px solid rgba(34,211,238,0.15);
      border-radius: 8px;
      font-size: 12px;
      color: var(--cyan);
    }
    .login-hint code {
      font-family: 'JetBrains Mono', monospace;
      background: rgba(0,0,0,0.3);
      padding: 1px 5px;
      border-radius: 3px;
    }

    /* ── Dashboard ── */
    .dash-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 28px;
    }
    .dash-header h2 {
      font-size: 22px; color: #fff; font-weight: 700;
    }
    .dash-header p { font-size: 13px; color: var(--muted); margin-top: 4px; }
    .btn-logout {
      background: transparent;
      border: 1px solid var(--border);
      color: var(--muted);
      padding: 8px 16px;
      border-radius: 8px;
      font-size: 12px;
      cursor: pointer;
      transition: all 0.2s;
    }
    .btn-logout:hover {
      border-color: var(--danger);
      color: var(--danger);
    }
    .stats-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 14px;
      margin-bottom: 28px;
    }
    .stat-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 18px 20px;
      transition: border-color 0.2s;
    }
    .stat-card:hover { border-color: var(--border-hover); }
    .stat-card .label {
      font-size: 11px; text-transform: uppercase;
      letter-spacing: 0.8px; color: var(--muted);
      margin-bottom: 6px;
    }
    .stat-card .value {
      font-size: 24px; font-weight: 700; color: #fff;
    }
    .stat-card .value.accent { color: var(--accent); }
    .stat-card .value.cyan { color: var(--cyan); }
    .stat-card .value.emerald { color: var(--emerald); }

    .notes-section h3 {
      font-size: 15px; color: var(--cyan);
      text-transform: uppercase;
      letter-spacing: 0.8px;
      margin-bottom: 16px;
      display: flex; align-items: center; gap: 8px;
    }
    .note-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px 22px;
      margin-bottom: 12px;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .note-card:hover {
      border-color: var(--accent);
      box-shadow: 0 0 20px var(--accent-glow);
    }
    .note-title {
      font-size: 15px; font-weight: 600; color: #fff;
      margin-bottom: 8px;
    }
    .note-content {
      font-size: 13px; color: var(--muted); line-height: 1.6;
      font-family: 'JetBrains Mono', monospace;
    }
    .note-meta {
      font-size: 11px; color: var(--muted);
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
    }

    /* ── API Explorer (in-page) ── */
    .api-explorer {
      margin-top: 32px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 22px;
    }
    .api-explorer h3 {
      font-size: 14px;
      color: var(--amber);
      text-transform: uppercase;
      letter-spacing: 0.6px;
      margin-bottom: 14px;
    }
    .api-url-bar {
      display: flex;
      gap: 10px;
      margin-bottom: 14px;
    }
    .api-url-bar input {
      flex: 1;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--cyan);
      padding: 10px 14px;
      border-radius: 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
    }
    .api-url-bar input:focus {
      outline: none;
      border-color: var(--accent);
    }
    .btn-fetch {
      background: var(--accent);
      color: #fff;
      border: none;
      padding: 10px 20px;
      border-radius: 8px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
      white-space: nowrap;
    }
    .api-result {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      color: var(--emerald);
      white-space: pre-wrap;
      word-break: break-all;
      max-height: 300px;
      overflow-y: auto;
    }

    .error-msg {
      background: rgba(239,68,68,0.08);
      border: 1px solid rgba(239,68,68,0.2);
      color: var(--rose);
      padding: 12px 16px;
      border-radius: 8px;
      font-size: 13px;
      margin-bottom: 16px;
    }
    .footer-bar {
      margin-top: 40px;
      text-align: center;
      font-size: 11px;
      color: var(--muted);
      padding: 16px;
      border-top: 1px solid var(--border);
    }
  </style>
</head>
<body>
  <div class="top-bar">
    <div class="brand">
      <div class="brand-icon">SV</div>
      <div>
        <h1>SecureVault</h1>
        <small>Enterprise Notes Management v3.1</small>
      </div>
    </div>
    [[USER_PILL]]
  </div>
  <div class="container">
    [[CONTENT]]
  </div>
  <div class="footer-bar">
    SecureVault &copy; 2026 — Authorization Engine v3.1.0 &middot; All access is logged and monitored
  </div>
</body>
</html>"""

LOGIN_FORM = """
<div class="login-wrapper">
  <div class="login-card">
    <h2>&#128274; Authenticate</h2>
    <p class="sub">Sign in to access your private vault</p>
    [[ERROR]]
    <form method="POST" action="/login">
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" name="username" type="text" placeholder="Enter your username" required autofocus>
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" name="password" type="password" placeholder="Enter your password" required>
      </div>
      <button type="submit" class="btn-primary">&#9654; Sign In</button>
    </form>
    <div class="login-hint">
      &#128161; <strong>Hint:</strong> A guest account is available &mdash;
      <code>guest</code> / <code>guest</code>
    </div>
  </div>
</div>
"""

def render_dashboard(user_id: int) -> str:
    user = USERS[user_id]
    notes = NOTES.get(user_id, [])
    notes_html = ""
    for n in notes:
        notes_html += f"""
        <div class="note-card">
          <div class="note-title">{html.escape(n['title'])}</div>
          <div class="note-content">{html.escape(n['content'])}</div>
          <div class="note-meta">ID: {n['id']} &middot; Created: {n['created']}</div>
        </div>"""
    if not notes_html:
        notes_html = '<div class="note-card"><div class="note-content">No notes found.</div></div>'

    return f"""
    <div class="dash-header">
      <div>
        <h2>&#128193; Your Vault</h2>
        <p>Viewing notes for <strong>{html.escape(user['username'])}</strong> (User ID: {user_id}) &middot; Role: {html.escape(user['role'])}</p>
      </div>
      <a href="/logout" class="btn-logout">&#9211; Sign Out</a>
    </div>
    <div class="stats-row">
      <div class="stat-card">
        <div class="label">Your Notes</div>
        <div class="value accent">{len(notes)}</div>
      </div>
      <div class="stat-card">
        <div class="label">Access Level</div>
        <div class="value cyan">{html.escape(user['role'].upper())}</div>
      </div>
      <div class="stat-card">
        <div class="label">User ID</div>
        <div class="value emerald">{user_id}</div>
      </div>
      <div class="stat-card">
        <div class="label">Total Users</div>
        <div class="value">{len(USERS)}</div>
      </div>
    </div>
    <div class="notes-section">
      <h3>&#128196; Private Notes</h3>
      {notes_html}
    </div>
    <div class="api-explorer">
      <h3>&#9881; API Explorer (Debug Console)</h3>
      <div class="api-url-bar">
        <input type="text" id="apiUrl" value="/api/notes?user_id={user_id}" placeholder="/api/notes?user_id=...">
        <button class="btn-fetch" onclick="fetchAPI()">&#9654; Execute</button>
      </div>
      <div class="api-result" id="apiResult">// API response will appear here...</div>
    </div>
    <script>
    async function fetchAPI() {{
      const url = document.getElementById('apiUrl').value;
      const box = document.getElementById('apiResult');
      box.textContent = '⏳ Fetching...';
      try {{
        const res = await fetch(url, {{ credentials: 'same-origin' }});
        const data = await res.json();
        box.textContent = JSON.stringify(data, null, 2);
      }} catch(e) {{
        box.textContent = '❌ Error: ' + e.message;
      }}
    }}
    </script>
    """

def render_page(content: str, username: str | None = None) -> str:
    pill = ""
    if username:
        pill = f'<div class="user-pill"><span class="dot"></span>{html.escape(username)}</div>'
    return HTML_PAGE.replace("[[USER_PILL]]", pill).replace("[[CONTENT]]", content)


class VaultHandler(BaseHTTPRequestHandler):
    def send_html(self, body: str, status: int = 200, extra_headers: dict | None = None):
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, data: any, status: int = 200):
        body = json.dumps(data, indent=2, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        cookie = self.headers.get("Cookie")
        uid = get_session_user(cookie)

        # ── Health endpoint ──
        if parsed.path == "/health":
            self.send_json({"status": "online", "service": "secure-vault", "version": "3.1.0"})
            return

        # ── VULNERABLE API ENDPOINT ──
        # Does NOT verify that the session user owns the requested user_id.
        if parsed.path == "/api/notes":
            if uid is None:
                self.send_json({"error": "Authentication required"}, 401)
                return
            qs = parse_qs(parsed.query)
            try:
                target_id = int(qs.get("user_id", [str(uid)])[0])
            except ValueError:
                self.send_json({"error": "Invalid user_id"}, 400)
                return
            # BUG: No authorization check — any authenticated user can query any user_id
            notes = NOTES.get(target_id, [])
            target_user = USERS.get(target_id)
            self.send_json({
                "user_id": target_id,
                "username": target_user["username"] if target_user else "unknown",
                "role": target_user["role"] if target_user else "unknown",
                "note_count": len(notes),
                "notes": notes,
            })
            return

        # ── API users list (limited info) ──
        if parsed.path == "/api/users":
            if uid is None:
                self.send_json({"error": "Authentication required"}, 401)
                return
            users = [{"id": k, "username": v["username"], "role": v["role"]} for k, v in USERS.items()]
            self.send_json({"users": users})
            return

        # ── Logout ──
        if parsed.path == "/logout":
            if cookie:
                for part in cookie.split(";"):
                    k, _, v = part.strip().partition("=")
                    if k == "session":
                        SESSIONS.pop(v, None)
            self.send_response(302)
            self.send_header("Location", "/")
            self.send_header("Set-Cookie", "session=; Path=/; Max-Age=0")
            self.end_headers()
            return

        # ── Dashboard or Login ──
        if uid and uid in USERS:
            page = render_page(render_dashboard(uid), USERS[uid]["username"])
            self.send_html(page)
        else:
            page = render_page(LOGIN_FORM.replace("[[ERROR]]", ""))
            self.send_html(page)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/login":
            self.send_response(404)
            self.end_headers()
            return

        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode("utf-8", errors="replace")
        params = parse_qs(body)

        username = params.get("username", [""])[0].strip()
        password = params.get("password", [""])[0]

        matched_uid = None
        for uid, u in USERS.items():
            if u["username"] == username and u["password"] == password:
                matched_uid = uid
                break

        if matched_uid is None:
            err = '<div class="error-msg">&#10060; Invalid credentials. Please try again.</div>'
            page = render_page(LOGIN_FORM.replace("[[ERROR]]", err))
            self.send_html(page, 401)
            return

        token = create_session(matched_uid)
        self.send_response(302)
        self.send_header("Location", "/")
        self.send_header("Set-Cookie", f"session={token}; Path=/; HttpOnly; SameSite=Lax")
        self.end_headers()

    def log_message(self, fmt, *args):
        pass


def run():
    port = int(os.environ.get("PORT", "80"))
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    httpd = HTTPServer(("0.0.0.0", port), VaultHandler)
    print(f"[*] SecureVault active on port {port}")
    httpd.serve_forever()


if __name__ == "__main__":
    run()
