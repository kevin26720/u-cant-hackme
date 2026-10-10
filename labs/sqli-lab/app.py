from http.server import BaseHTTPRequestHandler, HTTPServer
import sqlite3
import hashlib

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'text/html')
        self.end_headers()
        with open('index.html', 'rb') as file:
            self.wfile.write(file.read())

    def do_POST(self):
        content_length = int(self.headers['Content-Length'])
        body = self.rfile.read(content_length)
        username, password = body.decode('utf-8').split('&')
        username = username.split('=')[1]
        password = password.split('=')[1]
        conn = sqlite3.connect('users.db')
        c = conn.cursor()
        c.execute('SELECT password FROM users WHERE username=?', (username,))
        stored_password = c.fetchone()
        if stored_password and stored_password[0] == hashlib.sha256(password.encode()).hexdigest():
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            self.wfile.write(b'Login successful!')
        else:
            self.send_response(401)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            self.wfile.write(b'Invalid credentials')
        conn.close()

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()