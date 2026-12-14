"""UI check of Phase 12E: the report / support points and the ticket form."""
import json
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print(f"login {r.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # Retos: open the first challenge of the map
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.wait_for_timeout(1500)
    page.locator('main button[title="Reconocimiento"], main button[title="Reconocimiento — bloqueado"]').first.dispatch_event("click")
    page.wait_for_timeout(800)
    page.get_by_role("button", name=re.compile(r"^(Intentar|Continuar)$")).first.click()
    page.wait_for_timeout(1000)
    link = page.get_by_role("main").get_by_role("button", name="reportar")
    print("retos link=%d" % link.count())
    page.screenshot(path=f"{OUT}/{TAG}-retos.png")
    link.first.click()
    dialog = page.get_by_role("dialog", name="Reportar un problema")
    origin = dialog.get_by_text("Origen:").inner_text()
    dialog.get_by_role("button", name="Enviar reporte").click()
    print("retos form origin=%s empty-errors=%d" % ("yes" if "Retos ·" in origin else "no", dialog.get_by_role("alert").count()))
    page.screenshot(path=f"{OUT}/{TAG}-retos-formulario.png")
    page.keyboard.press("Escape")

    counts = {}
    for name, path in [("eventos", "/eventos"), ("ranking", "/ranking"), ("recompensas", "/recompensas")]:
        page.goto(BASE + path, wait_until="networkidle")
        page.wait_for_timeout(1200)
        counts[name] = page.get_by_role("main").get_by_role("button", name="reportar").count()
        page.screenshot(path=f"{OUT}/{TAG}-{name}.png")
    print("links " + " ".join(f"{k}={v}" for k, v in counts.items()))

    # Ranking: send a valid report, check the stored ticket and the modal size (not shrunk by the zoom)
    page.goto(BASE + "/ranking", wait_until="networkidle")
    page.wait_for_timeout(1000)
    page.get_by_role("main").get_by_role("button", name="reportar").click()
    dialog = page.get_by_role("dialog", name="Reportar un problema")
    box = dialog.bounding_box()
    print("modal-size %s" % ("ok" if box and box["width"] >= 400 else f"FAIL {box}"))
    dialog.get_by_label("Asunto").fill("Mis puntos no coinciden")
    dialog.get_by_label("Descripción").fill("Resolví un reto ayer y el ranking sigue mostrando el mismo puntaje de antes.")
    page.screenshot(path=f"{OUT}/{TAG}-ranking-formulario.png")
    dialog.get_by_role("button", name="Enviar reporte").click()
    done = page.get_by_role("dialog", name="Reporte enviado")
    done.wait_for(timeout=10000)
    code = re.search(r"#\d+", done.inner_text()) is not None
    # since Phase 12F the ticket lives on the server, not in localStorage
    stored = page.context.request.get(BASE + "/api/tickets/mine").json()[0]
    print("sent code=%s stored status=%s module=%s" % ("yes" if code else "no", stored["status"], stored["module"]))
    page.screenshot(path=f"{OUT}/{TAG}-ranking-enviado.png")
    page.keyboard.press("Escape")

    page.goto(BASE + "/ajustes", wait_until="networkidle")
    page.wait_for_timeout(1000)
    print(
        "ajustes section=%d button=%d"
        % (page.get_by_role("heading", name="soporte").count(), page.get_by_role("main").get_by_role("button", name="reportar un problema").count())
    )
    page.screenshot(path=f"{OUT}/{TAG}-ajustes.png")
    print(f"errors {len(errors)}")
    browser.close()
