#!/usr/bin/env python3
"""Portal de documentación interna de "Aurelia Logística" (reto CTF didáctico).

Aplicación VULNERABLE A PROPÓSITO para practicar Path Traversal (CWE-22) en un
laboratorio aislado. Solo usa la librería estándar de Python y no realiza
conexiones salientes: el único objetivo es leer /flag.txt dentro del contenedor.

La debilidad está en sanitizar_ruta(): intenta "protegerse" eliminando UNA sola
vez la secuencia "../", lo que se puede esquivar (ver SOLUTION.md).
"""
import html
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PUERTO = 80
DIRECTORIO_DOCS = "/app/docs"
MAX_BYTES = 64 * 1024

# Catálogo público mostrado en la portada: (archivo, título, área).
CATALOGO = [
    ("manual-calidad.txt", "Manual de calidad en bodega", "Operaciones"),
    ("politica-vacaciones.txt", "Política de vacaciones 2026", "Recursos Humanos"),
    ("protocolo-recepcion.txt", "Protocolo de recepción de mercancía", "Operaciones"),
    ("guia-soporte-ti.txt", "Guía rápida de soporte TI", "Tecnología"),
]

ESTILOS = """
body{font-family:system-ui,sans-serif;margin:0;background:#f3f5f8;color:#1c2733}
header{background:#12304d;color:#fff;padding:18px 32px}
header h1{margin:0;font-size:1.3rem}
header span{opacity:.7;font-size:.85rem}
main{max-width:760px;margin:28px auto;padding:0 20px}
.tarjeta{background:#fff;border-radius:8px;padding:18px 22px;margin-bottom:14px;
box-shadow:0 1px 3px rgba(0,0,0,.12)}
.tarjeta a{color:#0b5cad;font-weight:600;text-decoration:none}
.area{float:right;font-size:.8rem;color:#5b6b7b}
pre{background:#0f1720;color:#d6e2ee;padding:16px;border-radius:6px;overflow:auto;
white-space:pre-wrap}
.error{border-left:4px solid #c0392b}
footer{text-align:center;color:#7a8896;font-size:.8rem;margin:30px 0}
"""


def sanitizar_ruta(nombre):
    """'Protección' ingenua contra Path Traversal (INTENCIONALMENTE DÉBIL).

    Elimina la secuencia "../" una sola vez en lugar de validar la ruta final:
    "....//" se convierte en "../" tras el reemplazo.
    """
    return nombre.replace("../", "")


def leer_documento(nombre):
    """Devuelve (contenido | None, nombre_saneado)."""
    limpio = sanitizar_ruta(nombre)
    # Concatenación directa (no os.path.join): una ruta absoluta como
    # "/flag.txt" no escapa del directorio base; solo el recorrido relativo.
    ruta = DIRECTORIO_DOCS + "/" + limpio
    if not os.path.isfile(ruta):
        return None, limpio
    with open(ruta, "r", encoding="utf-8", errors="replace") as fh:
        return fh.read(MAX_BYTES), limpio


def pagina(titulo, cuerpo):
    return f"""<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(titulo)} · Aurelia Logística</title>
<link rel="stylesheet" href="/estilos.css"></head>
<body>
<header><h1>Aurelia Logística</h1><span>Portal de documentación interna</span></header>
<main>{cuerpo}</main>
<footer>© 2026 Aurelia Logística · Uso interno</footer>
</body></html>"""


def portada():
    filas = "".join(
        f'<div class="tarjeta"><span class="area">{html.escape(area)}</span>'
        f'<a href="/ver?doc={html.escape(archivo)}">{html.escape(titulo)}</a></div>'
        for archivo, titulo, area in CATALOGO
    )
    return pagina(
        "Documentos",
        "<h2>Documentos disponibles</h2>"
        "<p>Consulta aquí los documentos internos publicados por cada área.</p>" + filas,
    )


def visor(nombre):
    contenido, limpio = leer_documento(nombre)
    if contenido is None:
        # Se muestra el nombre ya saneado (escapado): ayuda a entender el filtro.
        return 404, pagina(
            "No encontrado",
            '<div class="tarjeta error"><h2>Documento no encontrado</h2>'
            f"<p>No existe el documento «{html.escape(limpio)}».</p>"
            '<p><a href="/">Volver al listado</a></p></div>',
        )
    return 200, pagina(
        limpio,
        f"<h2>{html.escape(limpio)}</h2><pre>{html.escape(contenido)}</pre>"
        '<p><a href="/">← Volver al listado</a></p>',
    )


class Manejador(BaseHTTPRequestHandler):
    server_version = "AureliaDocs/1.0"

    def _responder(self, codigo, cuerpo, tipo="text/html; charset=utf-8"):
        datos = cuerpo.encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(datos)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'self'")
        self.end_headers()
        self.wfile.write(datos)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/":
            self._responder(200, portada())
        elif url.path == "/ver":
            nombre = parse_qs(url.query).get("doc", [""])[0]
            codigo, cuerpo = visor(nombre)
            self._responder(codigo, cuerpo)
        elif url.path == "/estilos.css":
            self._responder(200, ESTILOS, "text/css; charset=utf-8")
        elif url.path == "/salud":
            self._responder(200, "ok", "text/plain; charset=utf-8")
        else:
            self._responder(404, pagina("No encontrado", "<h2>Página no encontrada</h2>"))

    def log_message(self, formato, *args):
        print("%s - %s" % (self.address_string(), formato % args), flush=True)


if __name__ == "__main__":
    print(f"Portal de documentos escuchando en el puerto {PUERTO}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PUERTO), Manejador).serve_forever()
