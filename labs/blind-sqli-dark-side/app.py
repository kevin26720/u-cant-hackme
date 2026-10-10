from http.server import BaseHTTPRequestHandler, HTTPServer
import sqlite3
import urllib.parse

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
        data = urllib.parse.parse_qs(body.decode('utf-8'))
        username = data.get('username', [''])[0]
        password = data.get('password', [''])[0]
        conn = sqlite3.connect('database.db')
        cursor = conn.cursor()
        cursor.execute('SELECT * FROM users WHERE username = '' + username + '' AND password = '' + password + ''')
        if cursor.fetchone():
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            with open('login_success.html', 'rb') as file:
                self.wfile.write(file.read())
        else:
            self.send_response(200)
            self.send_header('Content-type', 'text/html')
            self.end_headers()
            with open('login_failure.html', 'rb') as file:
                self.wfile.write(file.read())
        conn.close()

httpd = HTTPServer(('0.0.0.0', 80), RequestHandler)
httpd.serve_forever()