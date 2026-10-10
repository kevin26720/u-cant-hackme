from http.server import BaseHTTPRequestHandler, HTTPServer
import urllib.parse

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/plain')
        self.end_headers()
        query = urllib.parse.urlparse(self.path).query
        if query == 'flag=CTF{hidden_in_logs}':
            self.wfile.write(b'Flag found!\n')
        else:
            self.wfile.write(b'Log entry: ' + self.path.encode() + b'\n')

    def log_message(self, format, *args):
        pass

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()