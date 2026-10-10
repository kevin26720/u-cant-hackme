from http.server import BaseHTTPRequestHandler, HTTPServer
from Crypto.Cipher import AES
from Crypto.Random import get_random_bytes
import base64
import os

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        encrypted_data = base64.b64encode(AES.new(get_random_bytes(16), AES.MODE_ECB).encrypt(b'The flag is CTF{ECB_MODE_IS_INSECURE}'))
        self.wfile.write(b'<html><body><h1>Encrypted Data:</h1><p>' + encrypted_data + b'</p></body></html>')

    def do_POST(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/plain')
        self.end_headers()
        content_length = int(self.headers['Content-Length'])
        post_body = self.rfile.read(content_length)
        try:
            decrypted_data = AES.new(get_random_bytes(16), AES.MODE_ECB).decrypt(base64.b64decode(post_body))
            self.wfile.write(b'Decrypted data: ' + decrypted_data)
        except ValueError:
            self.wfile.write(b'Invalid encrypted data')

server_address = ('', 80)
httpd = HTTPServer(server_address, RequestHandler)
httpd.serve_forever()