"""CyberReport Studio — Server-Side Template Injection (SSTI) Challenge.

A web application designed for security auditors to generate dynamic vulnerability reports.
The template engine compiles user-supplied template strings without sandboxing (CWE-1336),
enabling Server-Side Template Injection and Remote Code Execution.
"""

from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse
import html
import json
import os

try:
    import jinja2
except ImportError:
    import subprocess
    import sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--no-cache-dir", "jinja2"])
    import jinja2

DEFAULT_TEMPLATE = """=== SECURITY AUDIT REPORT ===
Analyst: {{ analyst }}
Target System: {{ title }}
Status: EVALUATION COMPLETE
Findings Summary: All baseline integrity checks processed.
System Timestamp: Active Session"""

HTML_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CyberReport Studio // Diagnostic Hub</title>
  <style>
    :root {
      --bg: #090d16;
      --card-bg: #111827;
      --border: #1f293d;
      --accent: #00ff88;
      --cyan: #00d8ff;
      --text: #e2e8f0;
      --muted: #64748b;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Courier New", monospace;
      padding: 30px 20px;
      line-height: 1.5;
    }
    .container {
      max-width: 960px;
      margin: 0 auto;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 20px;
      margin-bottom: 25px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .badge {
      background: rgba(0, 255, 136, 0.12);
      color: var(--accent);
      border: 1px solid rgba(0, 255, 136, 0.3);
      padding: 4px 10px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 1px;
      text-transform: uppercase;
    }
    h1 {
      font-size: 22px;
      color: #fff;
      font-weight: 700;
      letter-spacing: -0.5px;
    }
    .status-pill {
      font-size: 12px;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 8px var(--accent);
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
    }
    @media (max-width: 768px) {
      .grid { grid-template-columns: 1fr; }
    }
    .card {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 22px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.4);
    }
    .card h2 {
      font-size: 14px;
      color: var(--cyan);
      text-transform: uppercase;
      letter-spacing: 0.8px;
      margin-bottom: 15px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 6px;
      text-transform: uppercase;
    }
    input, textarea {
      width: 100%;
      background: #0b0f19;
      border: 1px solid #243048;
      color: var(--text);
      padding: 10px 12px;
      border-radius: 6px;
      font-family: inherit;
      font-size: 13px;
      margin-bottom: 14px;
      transition: border-color 0.2s;
    }
    input:focus, textarea:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 2px rgba(0, 255, 136, 0.15);
    }
    textarea {
      height: 160px;
      resize: vertical;
      font-family: monospace;
    }
    .btn {
      background: var(--accent);
      color: #050b14;
      font-weight: 700;
      border: none;
      padding: 11px 20px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 13px;
      letter-spacing: 0.5px;
      transition: opacity 0.2s;
      width: 100%;
    }
    .btn:hover {
      opacity: 0.9;
    }
    .preview-box {
      background: #060911;
      border: 1px solid #1e293b;
      border-radius: 6px;
      padding: 16px;
      font-family: monospace;
      font-size: 13px;
      min-height: 240px;
      white-space: pre-wrap;
      word-break: break-all;
      color: #a7f3d0;
    }
    .info-bar {
      margin-top: 25px;
      background: rgba(15, 23, 42, 0.8);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px 20px;
      font-size: 12px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
    }
    .info-item b {
      color: var(--text);
    }
    .hint-note {
      margin-top: 15px;
      font-size: 11px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">
        <span class="badge">SEC-OPS</span>
        <h1>CyberReport Studio v2.4</h1>
      </div>
      <div class="status-pill">
        <span class="status-dot"></span>
        <span>Jinja2 Template Engine Active</span>
      </div>
    </header>

    <div class="grid">
      <div class="card">
        <h2>&#9881; Report Template Builder</h2>
        <form method="POST" action="/preview">
          <label for="analyst">Analyst Identifier</label>
          <input id="analyst" name="analyst" value="{analyst_val}" placeholder="e.g. sec_lead_01" required>

          <label for="title">Report Target / Scope</label>
          <input id="title" name="title" value="{title_val}" placeholder="e.g. Infrastructure Audit" required>

          <label for="template">Template Definition (Jinja2 Syntax)</label>
          <textarea id="template" name="template" required>{template_val}</textarea>

          <button type="submit" class="btn">&#9658; Compile &amp; Render Preview</button>
        </form>
        <p class="hint-note">&#9432; Variables available in scope: <code>analyst</code>, <code>title</code>.</p>
      </div>

      <div class="card">
        <h2>&#128196; Live Engine Output</h2>
        <div class="preview-box">{output_val}</div>
      </div>
    </div>

    <div class="info-bar">
      <div class="info-item">Execution Mode: <b>In-Memory Dynamic Rendering</b></div>
      <div class="info-item">Sandboxing: <b>Standard Evaluation</b></div>
      <div class="info-item">Environment: <b>Container Target Host</b></div>
    </div>
  </div>
</body>
</html>
"""

def render_page(**values):
    # HTML_PAGE has CSS rules with literal braces, so str.format() raised KeyError on every
    # request. Replace only the four known placeholders.
    page = HTML_PAGE
    for key, value in values.items():
        page = page.replace("{" + key + "}", value)
    return page


class CyberReportHandler(BaseHTTPRequestHandler):
    def send_html(self, content: str, status: int = 200):
        body = content.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            data = json.dumps({"status": "online", "service": "cyber-report-studio", "engine": "Jinja2"}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        initial_html = render_page(
            analyst_val="SecAnalyst_Alpha",
            title_val="Enterprise Security Perimeter",
            template_val=html.escape(DEFAULT_TEMPLATE),
            output_val="Press 'Compile & Render Preview' to execute the template."
        )
        self.send_html(initial_html)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/preview":
            self.send_response(404)
            self.end_headers()
            return

        content_length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(content_length).decode("utf-8", errors="replace")
        params = parse_qs(body)

        analyst_name = params.get("analyst", ["SecAnalyst_Alpha"])[0]
        report_title = params.get("title", ["Internal Perimeter"])[0]
        template_raw = params.get("template", [DEFAULT_TEMPLATE])[0]

        # VULNERABLE: Direct compilation of untrusted template string via Jinja2
        try:
            env = jinja2.Environment(autoescape=False)
            tpl = env.from_string(template_raw)
            rendered_output = tpl.render(analyst=analyst_name, title=report_title)
        except Exception as err:
            rendered_output = f"[Template Execution Error]\n{type(err).__name__}: {str(err)}"

        response_html = render_page(
            analyst_val=html.escape(analyst_name),
            title_val=html.escape(report_title),
            template_val=html.escape(template_raw),
            output_val=html.escape(rendered_output)
        )
        self.send_html(response_html)

    def log_message(self, format, *args):
        # Keep stdout quiet during testing
        pass

def run():
    port = int(os.environ.get("PORT", "80"))
    server_address = ("0.0.0.0", port)
    httpd = HTTPServer(server_address, CyberReportHandler)
    print(f"[*] CyberReport Studio active on port {port}")
    httpd.serve_forever()

if __name__ == "__main__":
    run()
