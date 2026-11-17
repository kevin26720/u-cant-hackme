"""Digital Footprint: a leaked PDF whose metadata gives the leaker away.

The PDF is generated in memory at start, with this instance's flag in its metadata.
"""
from http.server import BaseHTTPRequestHandler, HTTPServer

FLAG_PATH = "/run/ctf/flag"  # written by ctf-init.sh at start (per-instance flag)


def build_pdf(flag):
    """A minimal, valid one-page PDF 1.4. The flag is the document's Subject, written as a PDF hex
    string, so `strings` alone does not show it; any metadata tool (exiftool, pdfinfo) does."""
    text = [
        "CONFIDENTIAL - INTERNAL USE ONLY",
        "Project Nightingale: acquisition timeline, Q3",
        "Do not distribute outside the board.",
    ]
    lines = ["BT /F1 14 Tf 72 720 Td 18 TL"]
    for t in text:
        lines.append("(" + t + ") Tj T*")
    lines.append("ET")
    stream = "\n".join(lines).encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Title (Confidential Document) /Author (John Doe) /Creator (Microsoft Word) "
        b"/Producer (Acme PDF Library 2.1) /CreationDate (D:20240314093000+01'00') "
        b"/Subject <" + flag.encode().hex().encode() + b"> >>",
    ]
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += (f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R /Info 6 0 R >>\n"
            f"startxref\n{xref}\n%%EOF\n").encode()
    return bytes(out)


with open(FLAG_PATH) as f:
    PDF = build_pdf(f.read().strip())

INDEX = b"""<!DOCTYPE html><html><head><title>Leak report</title></head>
<body style="font-family:sans-serif;padding:40px">
<h1>Incident #4471: leaked document</h1>
<p>This PDF was found on a public file-sharing site. Find out who produced it.</p>
<p><a href="/document.pdf">document.pdf</a></p>
</body></html>"""


class RequestHandler(BaseHTTPRequestHandler):
    def _send(self, code, ctype, body):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/":
            self._send(200, "text/html", INDEX)
        elif self.path == "/document.pdf":
            self._send(200, "application/pdf", PDF)
        else:
            self._send(404, "text/html", b"Not Found")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    print("Leak report on :80", flush=True)
    HTTPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    HTTPServer(("0.0.0.0", 80), RequestHandler).serve_forever()
