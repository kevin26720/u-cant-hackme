"""Vulnerable file upload — unrestricted upload + path traversal challenge."""
from http.server import HTTPServer, BaseHTTPRequestHandler
from email.parser import BytesParser
from email.policy import HTTP
import os, html


def parse_upload(headers, body):
    """Return (filename, content_type, data) of the multipart field "file", or (None, None, None).
    Replaces cgi.FieldStorage (deprecated; raised TypeError with this server on Python 3.11)."""
    ctype = headers.get("Content-Type", "")
    if not ctype.startswith("multipart/form-data"):
        return None, None, None
    msg = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + ctype.encode() + b"\r\n\r\n" + body)
    for part in msg.iter_parts():
        if part.get_param("name", header="content-disposition") == "file":
            return part.get_filename(), part.get_content_type(), part.get_payload(decode=True) or b""
    return None, None, None

UPLOAD_DIR = "/app/uploads"

PAGE = """<!DOCTYPE html>
<html>
<head><title>FileVault</title></head>
<body style="background:#0d1117;color:#e6edf3;font-family:monospace;padding:30px;max-width:800px;margin:0 auto">
  <h1 style="color:#ff7b72">&#128193; FILEVAULT - Secure File Storage</h1>
  <p style="color:#8b949e">Upload documents to our secure cloud storage (max 1MB, images only).</p>
  <form method="POST" action="/upload" enctype="multipart/form-data" style="border:1px solid #30363d;padding:20px;margin:20px 0">
    <input type="file" name="file" style="margin-bottom:10px" /><br>
    <button style="padding:8px 20px;background:#238636;color:#fff;border:none;cursor:pointer;font-family:monospace">Upload</button>
  </form>
  {message}
  <h3 style="color:#ff7b72">Uploaded Files:</h3>
  <div>{files}</div>
  <div style="margin-top:30px;border-top:1px solid #30363d;padding-top:15px">
    <p style="color:#f0883e;font-size:12px">&#9888; HINT: The upload filter only checks the Content-Type header, not the actual file contents.</p>
    <p style="color:#666;font-size:11px">What if you upload a .py file but set Content-Type to image/png?</p>
    <p style="color:#666;font-size:11px">Uploaded files are accessible at /uploads/filename</p>
    <p style="color:#666;font-size:11px">The flag is at /root/flag.txt — try path traversal: ../../../root/flag.txt</p>
  </div>
</body>
</html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            files_html = ""
            if os.path.exists(UPLOAD_DIR):
                for f in os.listdir(UPLOAD_DIR):
                    files_html += f'<div style="padding:5px 0;border-bottom:1px solid #21262d"><a href="/uploads/{f}" style="color:#58a6ff">{html.escape(f)}</a></div>'
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(PAGE.format(message="", files=files_html or "<p style='color:#666'>No files uploaded</p>").encode())
        elif self.path.startswith("/uploads/"):
            # VULNERABLE: path traversal — no sanitization
            filename = self.path[len("/uploads/"):]
            filepath = os.path.join(UPLOAD_DIR, filename)
            try:
                with open(filepath, "rb") as f:
                    data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.end_headers()
                self.wfile.write(data)
            except:
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b"File not found")
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == "/upload":
            length = int(self.headers.get("Content-Length", 0))
            if length > 1024 * 1024:
                self.send_response(413)
                self.end_headers()
                self.wfile.write(b"File too large (max 1MB)")
                return
            upload_name, upload_type, data = parse_upload(self.headers, self.rfile.read(length))

            if upload_name and not upload_type.startswith("image/"):
                msg = "<p style='color:#f00'>Only images are allowed</p>"
            elif upload_name:
                # VULNERABLE: only checks Content-Type, saves with original filename
                filename = os.path.basename(upload_name)
                filepath = os.path.join(UPLOAD_DIR, filename)
                with open(filepath, "wb") as f:
                    f.write(data)
                msg = f"<p style='color:#3fb950'>&#10004; Uploaded: {html.escape(filename)}</p>"
            else:
                msg = "<p style='color:#f00'>No file selected</p>"

            files_html = ""
            for f in os.listdir(UPLOAD_DIR):
                files_html += f'<div style="padding:5px 0;border-bottom:1px solid #21262d"><a href="/uploads/{f}" style="color:#58a6ff">{html.escape(f)}</a></div>'

            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(PAGE.format(message=msg, files=files_html or "<p style='color:#666'>No files</p>").encode())
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format, *args):
        pass

if __name__ == "__main__":
    server = HTTPServer(("0.0.0.0", 80), Handler)
    print("[*] FileVault running on :80")
    server.serve_forever()
