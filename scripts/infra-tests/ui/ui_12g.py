"""UI check of Phase 12G: the ticket history in /ajustes and the red "!" badges of the sidebar."""
import base64
import json
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]
NOTE = "Nota interna e2e: no debe verla el usuario."
ANSWER = "Revisamos tu caso, adjuntamos una captura."
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
with open("/tmp/pixel.png", "wb") as f:
    f.write(PNG)

CHESTS = {"common": 0, "special": 0}


def crate_status(route):
    # points are high on purpose: they must never light RECOMPENSAS
    route.fulfill(
        status=200,
        content_type="application/json",
        body=json.dumps({**CHESTS, "opened": 0, "lockedLabs": 0, "points": 900, "costs": {"common": 300, "special": 500}}),
    )


with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []

    def session(user):
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
        r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": user, "password": PW})
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        return ctx, page, r.status

    pctx, player, st_p = session("e2e_ui12k")
    actx, admin, st_a = session("e2e_ui12l")
    print(f"login player={st_p} admin={st_a}")
    player.route("**/api/labs/crates/status", crate_status)

    def badges(page):
        side = page.locator("aside")
        return (
            side.get_by_role("button", name=re.compile(r"ajustes")).get_by_role("img", name=re.compile("respuestas nuevas")).count(),
            side.get_by_role("button", name=re.compile(r"recompensas")).get_by_role("img", name=re.compile("cofres por abrir")).count(),
        )

    # 1. nothing pending: no badge at all (900 points do not count)
    player.goto(BASE + "/ajustes", wait_until="networkidle")
    player.wait_for_timeout(1200)
    a, r = badges(player)
    print("badges start ajustes=%d recompensas=%d" % (a, r))

    # 2. the history button sits at the bottom-right corner of the soporte card
    card = player.locator("section[aria-labelledby='ajustes-soporte']")
    btn = card.get_by_role("button", name=re.compile("Historial de Tickets"))
    cb, bb = card.bounding_box(), btn.bounding_box()
    corner = bb["x"] + bb["width"] > cb["x"] + cb["width"] * 0.7 and bb["y"] > cb["y"] + cb["height"] * 0.5
    print("history button=%s corner=%s" % ("yes" if btn.count() == 1 else "no", "yes" if corner else "no"))
    player.screenshot(path=f"{OUT}/{TAG}-ajustes.png")

    # 3. empty history
    btn.click()
    dlg = player.get_by_role("dialog", name="Historial de tickets")
    dlg.get_by_text("todavía no has enviado ningún ticket.").wait_for(timeout=10000)
    print("empty=yes")
    player.keyboard.press("Escape")

    # 4. the player files a ticket; the admin answers (with a picture) and leaves an internal note
    player.goto(BASE + "/ranking", wait_until="networkidle")
    player.wait_for_timeout(800)
    player.get_by_role("main").get_by_role("button", name="reportar").click()
    d = player.get_by_role("dialog", name="Reportar un problema")
    d.get_by_label("Asunto").fill("Mis puntos no coinciden")
    d.get_by_label("Descripción").fill("Resolví un reto ayer y el ranking sigue mostrando el mismo puntaje de antes.")
    d.get_by_role("button", name="Enviar reporte").click()
    player.get_by_role("dialog", name="Reporte enviado").wait_for(timeout=10000)
    tid = pctx.request.get(BASE + "/api/tickets/mine").json()[0]["id"]
    admin_id = actx.request.get(BASE + "/api/auth/me").json()["id"]
    note = actx.request.post(f"{BASE}/api/admin/tickets/{tid}/notes", data=json.dumps({"body": NOTE}), headers={"Content-Type": "application/json"})
    reply = actx.request.post(
        f"{BASE}/api/admin/tickets/{tid}/messages",
        multipart={"body": ANSWER, "image": {"name": "captura.png", "mimeType": "image/png", "buffer": PNG}},
    )
    assert note.status == 201 and reply.status == 201, (note.status, reply.status)

    # 5. the badge appears on AJUSTES (a navigation recounts)
    player.goto(BASE + "/ajustes", wait_until="networkidle")
    player.wait_for_timeout(1500)
    a, _ = badges(player)
    player.screenshot(path=f"{OUT}/{TAG}-ajustes-aviso.png")
    player.locator("section[aria-labelledby='ajustes-soporte']").get_by_role("button", name=re.compile("Historial de Tickets")).click()
    dlg = player.get_by_role("dialog", name="Historial de tickets")
    row = dlg.get_by_role("button", name=re.compile("Abrir ticket"))
    row.wait_for(timeout=10000)
    marker = dlg.get_by_text("nueva", exact=True).count()
    print("badge after reply ajustes=%d new-marker=%s" % (a, "yes" if marker else "no"))
    player.screenshot(path=f"{OUT}/{TAG}-historial.png")

    # 6. open it: the answer, the picture, no internal note
    row.click()
    dlg.get_by_text(ANSWER).wait_for(timeout=10000)
    img = dlg.get_by_alt_text("Imagen adjunta por el administrador")
    img.wait_for(timeout=10000)
    player.wait_for_timeout(500)
    loaded = img.evaluate("e => e.complete && e.naturalWidth > 0")
    leak = NOTE in player.content() or NOTE in pctx.request.get(f"{BASE}/api/tickets/mine/{tid}").text()
    print("answer=yes image=%s note-leak=%s" % ("yes" if loaded else "no", "yes" if leak else "no"))
    player.screenshot(path=f"{OUT}/{TAG}-historial-ticket.png")

    # 7. reading cleared the badge, also after a reload
    player.wait_for_timeout(800)
    cleared = badges(player)[0] == 0
    player.keyboard.press("Escape")
    player.keyboard.press("Escape")
    player.reload(wait_until="networkidle")
    player.wait_for_timeout(1500)
    print("badge cleared=%s reload=%d" % ("yes" if cleared else "no", badges(player)[0]))

    # 8. RECOMPENSAS: lit only with a chest to open
    CHESTS["common"] = 1
    player.goto(BASE + "/ranking", wait_until="networkidle")
    player.wait_for_timeout(1500)
    on = badges(player)[1]
    player.screenshot(path=f"{OUT}/{TAG}-recompensas-cofre.png")
    CHESTS["common"] = 0
    player.goto(BASE + "/ranking", wait_until="networkidle")
    player.wait_for_timeout(1500)
    print("chest badge on=%d off=%d" % (on, badges(player)[1]))

    print("errors %d" % len(errors))
    for e in errors:
        print("  pageerror:", e[:200])
    browser.close()
