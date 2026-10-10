"""Vulnerable network diagnostic tool — Command Injection challenge."""
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlparse
import subprocess, html

PAGE = """<!DOCTYPE html>
<html>
<head><title>NetDiag Tool</title></head>
<body style="background:#0a0a0a;color:#00ff88;font-family:monospace;padding:30px;max-width:900px;margin:0 auto">
  <h1>&#128225; NETWORK DIAGNOSTIC TOOL v3.1</h1>
  <p style="color:#666">Internal network diagnostic utility. Enter a host to ping.</p>
  <form method="POST" action="/ping" style="margin:20px 0">
    <label>Target Host:</label><br>
    <input name="host" placeholder="e.g. 10.0.0.1" style="width:300px;padding:8px;background:#111;border:1px solid #00ff88;color:#00ff88;font-family:monospace;margin:8px 0" />
    <button style="padding:8px 15px;background:#00ff88;color:#000;border:none;cursor:pointer;font-family:monospace;font-weight:bold">PING</button>
  </form>
  <div style="margin-top:10px">{result}</div>
  <div style="margin-top:30px;border-top:1px solid #333;padding-top:15px">
    <p style="color:#ff6600;font-size:12px">&#9888; HINT: What if the input isn't just a hostname?</p>
    <p style="color:#444;font-size:11px">Try: <code>; cat /root/flag.txt</code></p>
  </div>
</body>
</html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE.format(result="").encode())

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length).decode()
        params = parse_qs(body)
        host = params.get("host", [""])[0]

        if host:
            # VULNERABLE: command injection — user input passed directly to shell
            cmd = f"ping -c 2 {host}"
            try:
                output = subprocess.check_output(cmd, shell=True, stderr=subprocess.STDOUT, timeout=10)
                result = f"<pre style='background:#111;padding:15px;border:1px solid #333;white-space:pre-wrap'>{html.escape(output.decode())}</pre>"
            except subprocess.TimeoutExpired:
                result = "<pre style='color:#f00'>Command timed out</pre>"
            except subprocess.CalledProcessError as e:
                result = f"<pre style='background:#111;padding:15px;border:1px solid #333;white-space:pre-wrap'>{html.escape(e.output.decode())}</pre>"
        else:
            result = "<p style='color:#f00'>Please enter a host</p>"

        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE.format(result=result).encode())

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 80), Handler)
    print("[*] NetDiag Tool running on :80")
    server.serve_forever()
