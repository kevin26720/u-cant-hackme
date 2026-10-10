from http.server import BaseHTTPRequestHandler, HTTPServer
import urllib.parse

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        self.wfile.write(b"<!DOCTYPE html><html><head><title>Crypto Starter</title></head><body><h1>Crypto Starter</h1><p>Encrypted message: GUR PENML XRL VF ZL FRPERG CBFG</p><form action='/encrypt' method='post'><input type='text' name='message'><input type='submit' value='Encrypt'></form></body></html>")
    def do_POST(self):
        content_length = int(self.headers['Content-Length'])
        post_body = self.rfile.read(content_length)
        post_dict = urllib.parse.parse_qs(post_body.decode('utf-8'))
        message = post_dict['message'][0]
        shift = 3
        encrypted_message ="
        for char in message:
            if char.isalpha():
                ascii_offset = 97 if char.islower() else 65
                encrypted_char = chr((ord(char) - ascii_offset + shift) % 26 + ascii_offset)
                encrypted_message += encrypted_char
            else:
                encrypted_message += char
        self.send_response(200)
        self.send_header('Content-type', 'text/plain')
        self.end_headers()
        self.wfile.write(encrypted_message.encode('utf-8'))

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()