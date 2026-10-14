#!/usr/bin/env python3
import html
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from lxml import etree

PAGE = """
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Importador XML - NovaFactura S.L.</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f4f6f9; color: #333; margin: 0; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
    .container { background: #fff; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.1); padding: 2rem; width: 90%; max-width: 800px; }
    h1 { color: #1e3c72; margin-top: 0; }
    p { font-size: 0.95rem; }
    textarea { width: 100%; box-sizing: border-box; padding: 1rem; font-family: 'Courier New', monospace; border: 1px solid #ccc; border-radius: 4px; resize: vertical; }
    button { background: #1e3c72; color: #fff; padding: 0.8rem 1.2rem; border: none; border-radius: 4px; cursor: pointer; margin-top: 1rem; font-size: 1rem; }
    button:hover { background: #29558f; }
    #resultado { margin-top: 1.5rem; white-space: pre-wrap; background: #f9f9f9; padding: 1rem; border: 1px solid #ddd; border-radius: 4px; min-height: 60px; }
    .badge { background: #dbeafe; color: #1e40af; border-radius: 12px; padding: 0.2rem 0.6rem; font-size: 0.8rem; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Importador XML de NovaFactura S.L.</h1>
    <p><span class="badge">API interna</span> Convierte facturas electrónicas a formato normalizado. Pegue el XML en el área de texto y pulse importar.</p>
    <textarea id="xml" rows="14" placeholder="Escriba aquí el documento XML...">
<?xml version="1.0" encoding="UTF-8"?>
<factura>
  <cliente>Cliente Ejemplo</cliente>
  <importe>100.00</importe>
</factura>
    </textarea>
    <br>
    <button onclick="importar()">Importar XML</button>
    <div id="resultado"></div>
  </div>
  <script>
    async function importar() {
      const xml = document.getElementById('xml').value;
      const resultado = document.getElementById('resultado');
      try {
        const response = await fetch('/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/xml' },
          body: xml
        });
        const texto = await response.text();
        resultado.textContent = texto;
      } catch (error) {
        resultado.textContent = 'Error: ' + error;
      }
    }
  </script>
</body>
</html>
"""


class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(PAGE.encode("utf-8"))
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path == "/import":
            content_length = int(self.headers.get("Content-Length", 0))
            xml_data = self.rfile.read(content_length)
            try:
                # Configuración VULNERABLE a XXE a propósito para el reto.
                parser = etree.XMLParser(
                    resolve_entities=True,
                    no_network=False,
                    load_dtd=True,
                )
                root = etree.fromstring(xml_data, parser)

                # Recolecta todos los textos del árbol. Si hay una entidad externa
                # resuelta, su contenido aparecerá aquí.
                texts = []
                for elem in root.iter():
                    if elem.text and elem.text.strip():
                        texts.append(elem.text.strip())

                result = "Documento XML procesado correctamente.\n\n" + "\n".join(texts)

                self.send_response(200)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.end_headers()
                self.wfile.write(result.encode("utf-8"))
            except Exception as exc:
                error_msg = "Error al procesar XML: " + html.escape(str(exc))
                self.send_response(400)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.end_headers()
                self.wfile.write(error_msg.encode("utf-8"))
        else:
            self.send_error(404)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", 80), RequestHandler)
    print("Servidor vulnerable de importación XML escuchando en el puerto 80...")
    server.serve_forever()
