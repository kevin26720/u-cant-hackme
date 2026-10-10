from http.server import BaseHTTPRequestHandler, HTTPServer
import urllib.request

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/log.txt":
            self.send_response(200)
            self.send_header('Content-type', 'text/plain')
            self.end_headers()
            with open('log.txt', 'rb') as file:
                self.wfile.write(file.read())
        else:
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            self.wfile.write(b'<html><body><a href="/log.txt">Download log file</a></body></html>')

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()