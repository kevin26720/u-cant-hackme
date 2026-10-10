from http.server import BaseHTTPRequestHandler, HTTPServer
import sqlite3
import urllib.parse

class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            with open('index.html', 'rb') as file:
                self.wfile.write(file.read())
        elif self.path == "/login":
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            with open('index.html', 'rb') as file:
                self.wfile.write(file.read())
    def do_POST(self):
        if self.path == "/login":
            content_length = int(self.headers['Content-Length'])
            post_body = self.rfile.read(content_length)
            username, password = post_body.decode('utf-8').split('&')
            username = username.split('=')[1]
            password = password.split('=')[1]
            conn = sqlite3.connect('database.db')
            cursor = conn.cursor()
            cursor.execute('SELECT * FROM users WHERE username = '' + username + '' AND password = '' + password + ''')
            if cursor.fetchone():
                self.send_response(302)
                self.send_header('Location', '/admin')
                self.end_headers()
            else:
                self.send_response(401)
                self.send_header('Content-type', 'text/html')
                self.end_headers()
                self.wfile.write(b'Invalid credentials')
            conn.close()
    def do_GET(self):
        if self.path == "/admin":
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            self.wfile.write(b'CTF{SQL_injection_is_so_ez}')

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()