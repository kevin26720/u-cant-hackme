"""Libro de visitas vulnerable: XSS almacenado + robo de la cookie de un bot administrador.

Cada jugador tiene su propio contenedor y, dentro de él, su propio bot: un Chromium sin ventana que
visita el libro de visitas con una cookie de sesión de administrador (sin HttpOnly) cuyo valor es la
flag de esta instancia. El laboratorio no tiene salida a internet, así que la cookie se roba
publicándola como un mensaje nuevo del propio libro de visitas.

La flag la escribe ctf-init.sh en /run/ctf/flag antes de arrancar esta aplicación, y CTF_FLAG ya no
está en el entorno: Chromium se lanza además con un entorno mínimo, así que nada de lo que ejecute
el navegador ve la flag salvo la cookie.
"""
import os
import secrets
import shutil
import signal
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

FLAG_FILE = os.environ.get("FLAG_FILE", "/run/ctf/flag")
CHROMIUM = os.environ.get("CHROMIUM", "/usr/bin/chromium")
VISIT_SECONDS = 10      # tiempo que el bot deja la página abierta
MAX_WAIT_SECONDS = 30   # como mucho, un mensaje nuevo espera esto a ser revisado
MAX_MESSAGES = 200      # tope de mensajes guardados (se muestran los 20 últimos)
SHOWN_MESSAGES = 20


def read_flag() -> str:
    with open(FLAG_FILE, encoding="utf-8") as fh:
        return fh.read().strip()


FLAG = read_flag()
os.environ.pop("CTF_FLAG", None)  # por si se arrancó sin ctf-init.sh

MESSAGES = []
LOCK = threading.Lock()
PENDING = threading.Event()  # hay mensajes de jugadores que el bot aún no ha visto
NONCE = {"value": None}      # valor de un solo uso de /__bot_login para la visita en curso

PAGE_TEMPLATE = """<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><title>GuestBook v2.0</title></head>
<body style="background:#0d1117;color:#c9d1d9;font-family:monospace;padding:30px;max-width:800px;margin:0 auto">
  <h1 style="color:#58a6ff">&#128221; GUESTBOOK v2.0</h1>
  <p style="color:#8b949e">Deja un mensaje para el administrador. Cuando llega un mensaje nuevo, el administrador
  abre el libro de visitas con su navegador (tarda unos segundos) y lo deja abierto un rato.</p>
  <div style="border:1px solid #30363d;padding:15px;margin:20px 0">
    <form method="POST" action="/post">
      <label style="color:#58a6ff" for="message">Tu mensaje:</label><br>
      <textarea id="message" name="message" rows="3" style="width:100%;background:#161b22;color:#c9d1d9;border:1px solid #30363d;padding:10px;font-family:monospace;box-sizing:border-box;margin:8px 0"></textarea><br>
      <button style="padding:8px 20px;background:#238636;color:#fff;border:none;cursor:pointer;font-family:monospace">Publicar mensaje</button>
    </form>
  </div>
  <h3 style="color:#58a6ff">Mensajes:</h3>
  <div id="messages">{messages}</div>
  <div style="margin-top:30px;padding:15px;border:1px solid #30363d;background:#161b22">
    <p style="color:#f0883e;font-size:12px">&#9888; Objetivo: el navegador del administrador lleva una cookie de sesión
    especial. Róbala. Este servidor no tiene salida a internet: lo que el navegador del administrador publique en este
    libro de visitas lo podrás leer tú.</p>
  </div>
</body>
</html>"""


class Handler(BaseHTTPRequestHandler):
    def _local(self) -> bool:
        return self.client_address[0] == "127.0.0.1"

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/":
            with LOCK:
                shown = list(MESSAGES[-SHOWN_MESSAGES:])
            msgs_html = ""
            for m in shown:
                # VULNERABLE: el mensaje se inserta sin escapar
                msgs_html += ('<div style="border-bottom:1px solid #21262d;padding:10px 0">'
                              f'<span style="color:#8b949e;font-size:11px">{m["time"]}</span><br>{m["content"]}</div>')
            self._send(200, "text/html; charset=utf-8", PAGE_TEMPLATE.format(messages=msgs_html).encode())
        elif url.path == "/__bot_login":
            # Solo el bot: desde la propia máquina y con el valor de un solo uso de la visita en curso.
            nonce = parse_qs(url.query).get("n", [""])[0]
            with LOCK:
                expected, NONCE["value"] = NONCE["value"], None
            if not self._local() or not expected or not secrets.compare_digest(nonce, expected):
                self._send(404, "text/plain", b"Not found\n")
                return
            self.send_response(302)
            # Cookie de sesión del administrador SIN HttpOnly: document.cookie la puede leer.
            self.send_header("Set-Cookie", f"session={FLAG}; Path=/; SameSite=Lax")
            self.send_header("Location", "/")
            self.end_headers()
        else:
            self._send(404, "text/plain", b"Not found\n")

    def do_POST(self):
        if urlsplit(self.path).path != "/post":
            self._send(404, "text/plain", b"Not found\n")
            return
        length = min(int(self.headers.get("Content-Length", 0) or 0), 64 * 1024)
        params = parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
        message = params.get("message", [""])[0]
        if message.strip():
            with LOCK:
                MESSAGES.append({"content": message,  # NO se sanea: vulnerabilidad XSS
                                 "time": time.strftime("%Y-%m-%d %H:%M:%S")})
                del MESSAGES[:-MAX_MESSAGES]
            # Lo que publica el propio navegador del bot (127.0.0.1) no vuelve a lanzar una visita:
            # si no, un payload que publica un mensaje haría que el bot se visitara a sí mismo sin fin.
            if not self._local():
                PENDING.set()
        self.send_response(302)
        self.send_header("Location", "/")
        self.end_headers()

    def _send(self, status, ctype, body):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def visit():
    """Una visita del administrador: abre el libro de visitas, espera y cierra el navegador."""
    nonce = secrets.token_urlsafe(24)
    with LOCK:
        NONCE["value"] = nonce
    profile = tempfile.mkdtemp(prefix="bot-")
    # Entorno mínimo: el navegador no hereda nada del de la aplicación.
    env = {"PATH": "/usr/bin:/bin", "HOME": profile, "LANG": "C.UTF-8"}
    cmd = [CHROMIUM, "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
           "--disable-background-networking", "--disable-extensions", "--disable-sync",
           "--disable-default-apps", "--disable-component-update", "--no-first-run",
           "--no-default-browser-check", "--mute-audio", "--metrics-recording-only",
           "--renderer-process-limit=2", "--js-flags=--max-old-space-size=96",
           f"--user-data-dir={profile}", f"http://127.0.0.1/__bot_login?n={nonce}"]
    proc = None
    try:
        proc = subprocess.Popen(cmd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            proc.wait(timeout=VISIT_SECONDS)
        except subprocess.TimeoutExpired:
            pass
    except OSError as e:
        print(f"[bot] no se pudo lanzar el navegador: {e}", flush=True)
    finally:
        if proc is not None:
            # Todo el grupo: Chromium deja procesos hijos (renderer, zygote...).
            for sig in (signal.SIGTERM, signal.SIGKILL):
                try:
                    os.killpg(proc.pid, sig)
                except ProcessLookupError:
                    break
                try:
                    proc.wait(timeout=3)
                    break
                except subprocess.TimeoutExpired:
                    continue
        with LOCK:
            NONCE["value"] = None
        shutil.rmtree(profile, ignore_errors=True)


def bot_loop():
    """Una sola visita a la vez; se lanza en cuanto llega un mensaje nuevo de un jugador."""
    while True:
        if not PENDING.wait(timeout=MAX_WAIT_SECONDS):
            continue
        time.sleep(1)  # agrupa los mensajes que llegan casi a la vez en una sola visita
        PENDING.clear()
        visit()


if __name__ == "__main__":
    threading.Thread(target=bot_loop, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", 80), Handler)
    server.daemon_threads = True
    print("[*] GuestBook en :80 (bot administrador activo)", flush=True)
    server.serve_forever()
