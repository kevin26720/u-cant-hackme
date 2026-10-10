from http.server import BaseHTTPRequestHandler, HTTPServer
import mimetypes

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            self.path = "/document.pdf"
        if self.path == "/document.pdf":
            self.send_response(200)
            self.send_header('Content-type', 'application/pdf')
            self.end_headers()
            with open('document.pdf', 'rb') as file:
                self.wfile.write(file.read())
        else:
            self.send_response(404)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            self.wfile.write(b'Not Found')

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()