from http.server import BaseHTTPRequestHandler, HTTPServer
import mimetypes
from urllib.parse import urlparse
import os

PORT = 80

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        url_parts = urlparse(self.path)
        if url_parts.path == "/log":
            self.send_response(200)
            self.send_header('Content-type', 'text/plain')
            self.end_headers()
            with open('log.txt', 'r') as file:
                self.wfile.write(file.read().encode())
        else:
            self.send_response(404)
            self.send_header('Content-type', 'text/plain')
            self.end_headers()
            self.wfile.write(b'Not Found')

    def do_POST(self):
        content_length = int(self.headers['Content-Length'])
        body = self.rfile.read(content_length)
        print(body.decode())
        self.send_response(200)
        self.send_header('Content-type', 'text/plain')
        self.end_headers()
        self.wfile.write(b'Received')

httpd = HTTPServer(('', PORT), RequestHandler)
httpd.serve_forever()