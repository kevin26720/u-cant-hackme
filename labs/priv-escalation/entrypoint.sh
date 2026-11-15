#!/bin/bash
# Start SSH. /run/sshd is created at build time, but under a read-only root fs (strict profile)
# /run is a fresh tmpfs: create it again or sshd refuses to start.
mkdir -p /run/sshd
/usr/sbin/sshd

# Simple status page
python3 -c "
from http.server import HTTPServer, BaseHTTPRequestHandler

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type','text/html')
        self.end_headers()
        self.wfile.write(b'''<!DOCTYPE html>
<html><body style=\"background:#0a0a0a;color:#ff6b6b;font-family:monospace;padding:40px\">
<h1>&#9760; TARGET SYSTEM</h1>
<p style=\"color:#888\">This machine is running SSH on port 22.</p>
<p style=\"color:#888\">Credentials: operator / operator123</p>
<p style=\"color:#ff0\">Goal: Escalate to root and read /root/flag.txt</p>
<p style=\"color:#555;font-size:12px\">Hint: Look for misconfigured SUID binaries</p>
</body></html>''')
    def log_message(self, *a): pass

HTTPServer(('0.0.0.0', 80), H).serve_forever()
"
