#!/usr/bin/env python3
import http.server
import socketserver
import urllib.parse
import json

PORT = 80

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/":
            self.serve_home()
        elif path == "/robots.txt":
            self.serve_robots()
        elif path == "/sitemap.xml":
            self.serve_sitemap()
        elif path == "/servicios":
            self.serve_servicios()
        elif path == "/contacto":
            self.serve_contacto()
        elif path == "/dev/backup":
            self.serve_dev_backup()
        elif path == "/api/v1/internal":
            self.serve_api_internal()
        elif path == "/api/v1/internal/debug":
            self.serve_api_debug()
        else:
            self.serve_404()

    def send_headers(self, content_type, status=200, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()

    def serve_home(self):
        html = """<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>InnovaTech Solutions</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 0; padding: 0; background: #f4f4f4; }
        header { background: #2c3e50; color: white; padding: 15px 0; }
        .container { width: 80%; margin: auto; overflow: hidden; }
        header h1 { float: left; margin: 0; }
        header nav { float: right; margin-top: 10px; }
        header nav a { color: white; text-decoration: none; padding: 10px 15px; }
        header nav a:hover { background: #34495e; }
        .main { padding: 20px 0; }
        .hero { background: #ecf0f1; padding: 30px; border-radius: 5px; }
        .hero h2 { margin-top: 0; }
        .features { display: flex; flex-wrap: wrap; gap: 20px; margin-top: 20px; }
        .feature { background: white; padding: 20px; border-radius: 5px; flex: 1 1 200px; }
        footer { background: #2c3e50; color: white; text-align: center; padding: 10px 0; margin-top: 20px; }
        /* /dev/backup contiene copias de seguridad internas */
    </style>
</head>
<body>
    <header>
        <div class="container">
            <h1>InnovaTech Solutions</h1>
            <nav>
                <a href="/">Inicio</a>
                <a href="/servicios">Servicios</a>
                <a href="/contacto">Contacto</a>
            </nav>
        </div>
    </header>
    <div class="main container">
        <div class="hero">
            <h2>Innovación y tecnología para tu empresa</h2>
            <p>Somos líderes en soluciones digitales personalizadas. Descubre cómo podemos impulsar tu negocio.</p>
        </div>
        <div class="features">
            <div class="feature">
                <h3>Desarrollo Web</h3>
                <p>Creación de sitios y aplicaciones modernas.</p>
            </div>
            <div class="feature">
                <h3>Consultoría TI</h3>
                <p>Asesoramiento experto para optimizar tus procesos.</p>
            </div>
            <div class="feature">
                <h3>Soporte 24/7</h3>
                <p>Atención continua para tu tranquilidad.</p>
            </div>
        </div>
    </div>
    <footer>
        <p>© 2024 InnovaTech Solutions. Todos los derechos reservados.</p>
    </footer>
    <!-- Enlace interno: /dev/backup -->
</body>
</html>
"""
        self.send_headers("text/html; charset=utf-8")
        self.wfile.write(html.encode("utf-8"))

    def serve_robots(self):
        robots = """User-agent: *
Disallow: /dev/
Disallow: /backup/
Disallow: /api/
Allow: /
"""
        self.send_headers("text/plain; charset=utf-8")
        self.wfile.write(robots.encode("utf-8"))

    def serve_sitemap(self):
        sitemap = """<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url>
        <loc>http://innova-tech.local/</loc>
        <priority>1.0</priority>
    </url>
    <url>
        <loc>http://innova-tech.local/servicios</loc>
        <priority>0.8</priority>
    </url>
    <url>
        <loc>http://innova-tech.local/contacto</loc>
        <priority>0.7</priority>
    </url>
    <!-- Endpoint interno: /api/v1/internal -->
    <url>
        <loc>http://innova-tech.local/api/v1/internal</loc>
        <priority>0.1</priority>
    </url>
</urlset>
"""
        self.send_headers("application/xml; charset=utf-8")
        self.wfile.write(sitemap.encode("utf-8"))

    def serve_servicios(self):
        html = """<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Servicios - InnovaTech</title></head>
<body>
    <h1>Nuestros Servicios</h1>
    <ul>
        <li>Desarrollo a medida</li>
        <li>Integración de sistemas</li>
        <li>Auditoría de seguridad</li>
    </ul>
    <a href="/">Volver al inicio</a>
</body>
</html>
"""
        self.send_headers("text/html; charset=utf-8")
        self.wfile.write(html.encode("utf-8"))

    def serve_contacto(self):
        html = """<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Contacto - InnovaTech</title></head>
<body>
    <h1>Contacto</h1>
    <p>Email: contacto@innova-tech.local</p>
    <a href="/">Volver al inicio</a>
</body>
</html>
"""
        self.send_headers("text/html; charset=utf-8")
        self.wfile.write(html.encode("utf-8"))

    def serve_dev_backup(self):
        html = """<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Panel de Copias de Seguridad</title></head>
<body>
    <h1>Panel de Copias de Seguridad (Acceso Restringido)</h1>
    <p>Directorio de backups diarios.</p>
    <ul>
        <li><a href="/api/v1/internal">Gestión API interna</a></li>
        <li>backup_2024-01-01.tar.gz</li>
        <li>backup_2024-01-02.tar.gz</li>
    </ul>
    <!-- Nota: La API interna se encuentra en /api/v1/internal -->
</body>
</html>
"""
        self.send_headers("text/html; charset=utf-8")
        self.wfile.write(html.encode("utf-8"))

    def serve_api_internal(self):
        data = {
            "status": "ok",
            "message": "API interna v1. Disponibles endpoints:",
            "endpoints": [
                "/debug",
                "/status",
                "/config"
            ],
            "note": "Usa /debug para diagnóstico completo."
        }
        response = json.dumps(data, indent=2)
        self.send_headers("application/json; charset=utf-8")
        self.wfile.write(response.encode("utf-8"))

    def serve_api_debug(self):
        try:
            with open("/flag.txt", "r") as f:
                flag = f.read().strip()
        except Exception as e:
            flag = f"Error reading flag: {e}"
        data = {
            "status": "debug",
            "flag": flag,
            "environment": "production",
            "debug_mode": "true"
        }
        response = json.dumps(data, indent=2)
        self.send_headers("application/json; charset=utf-8")
        self.wfile.write(response.encode("utf-8"))

    def serve_404(self):
        html = """<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>404 - No encontrado</title></head>
<body><h1>404 - Página no encontrada</h1><a href="/">Inicio</a></body>
</html>
"""
        self.send_headers("text/html; charset=utf-8", status=404)
        self.wfile.write(html.encode("utf-8"))

    def log_message(self, format, *args):
        import sys
        sys.stderr.write("%s - - [%s] %s\n" %
                         (self.address_string(),
                          self.log_date_time_string(),
                          format%args))

def main():
    socketserver.TCPServer.request_queue_size = 128  # listen backlog (default 5): many players of a shared lab connect at once
    with socketserver.TCPServer(("0.0.0.0", PORT), Handler) as httpd:
        print(f"Servidor escuchando en el puerto {PORT}")
        httpd.serve_forever()

if __name__ == "__main__":
    main()
