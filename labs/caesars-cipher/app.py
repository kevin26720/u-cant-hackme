from http.server import BaseHTTPRequestHandler, HTTPServer
import urllib.parse
import string
class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        message = 'Encrypted flag: WKHUH LV D VHFUHW'
        self.wfile.write(message.encode())
        self.wfile.write(b'<br><form action="/" method="post">')
        self.wfile.write(b'<input type="text" name="message" placeholder="Message">')
        self.wfile.write(b'<input type="submit" value="Encrypt">')
        self.wfile.write(b'</form>')
    def do_POST(self):
        content_length = int(self.headers['Content-Length'])
        post_body = self.rfile.read(content_length)
        post_data = urllib.parse.parse_qs(post_body.decode())
        message = post_data['message'][0]
        encrypted_message = ''
        shift = 3
        for char in message:
            if char.isalpha():
                ascii_offset = 97 if char.islower() else 65
                encrypted_char = chr((ord(char) - ascii_offset + shift) % 26 + ascii_offset)
                encrypted_message += encrypted_char
            else:
                encrypted_message += char
        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        self.wfile.write(f'Encrypted message: {encrypted_message}'.encode())
def run_server(server_class=HTTPServer, handler_class=RequestHandler, port=80):
    server_address = ('', port)
    httpd = server_class(server_address, handler_class)
    print('Starting httpd...')
    httpd.serve_forever()
run_server()