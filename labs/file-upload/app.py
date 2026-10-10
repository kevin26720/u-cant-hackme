"""Vulnerable file upload — unrestricted upload + path traversal challenge."""
from http.server import HTTPServer, BaseHTTPRequestHandler
import cgi, os, html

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
            content_type = self.headers.get("Content-Type", "")
            form = cgi.FieldStorage(fp=self.rfile, headers=self.headers,
                environ={"REQUEST_METHOD": "POST", "CONTENT_TYPE": content_type})
            file_item = form["file"] if "file" in form else None

            if file_item and file_item.filename:
                # VULNERABLE: only checks Content-Type, saves with original filename
                filename = os.path.basename(file_item.filename)
                filepath = os.path.join(UPLOAD_DIR, filename)
                with open(filepath, "wb") as f:
                    f.write(file_item.file.read())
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
