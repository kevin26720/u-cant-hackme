"""UI check of Phase 12F: the report form reaches the server and the admin 'soporte' tab manages the ticket."""
import base64
import json
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]
NOTE = "Nota interna e2e: revisar la caché del ranking."
SUBJECT = "Mis puntos no coinciden"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
with open("/tmp/pixel.png", "wb") as f:
    f.write(PNG)

with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []

    def session(user):
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
        r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": user, "password": PW})
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        return ctx, page, r.status

    pctx, player, st_p = session("e2e_ui12i")
    actx, admin, st_a = session("e2e_ui12j")
    print(f"login player={st_p} admin={st_a}")

    # 1. the player files a ticket from the ranking
    player.goto(BASE + "/ranking", wait_until="networkidle")
    player.wait_for_timeout(1000)
    player.get_by_role("main").get_by_role("button", name="reportar").click()
    dialog = player.get_by_role("dialog", name="Reportar un problema")
    dialog.get_by_label("Asunto").fill(SUBJECT)
    dialog.get_by_label("Descripción").fill("Resolví un reto ayer y el ranking sigue mostrando el mismo puntaje de antes.")
    dialog.get_by_role("button", name="Enviar reporte").click()
    done = player.get_by_role("dialog", name="Reporte enviado")
    done.wait_for(timeout=10000)
    m = re.search(r"#(\d+)", done.inner_text())
    number = m.group(1) if m else ""
    mine = pctx.request.get(BASE + "/api/tickets/mine").json()
    print("player sent number=%s mine=%d" % ("yes" if number else "no", len(mine)))
    tid = mine[0]["id"]

    # 2. the admin sees it in the table
    admin.goto(BASE + "/mapa", wait_until="networkidle")
    admin.get_by_role("button", name="admin", exact=True).click()
    main = admin.get_by_role("main")
    main.get_by_role("button", name="soporte", exact=True).click()
    main.get_by_text(SUBJECT).first.wait_for(timeout=10000)
    manage = main.get_by_role("button", name=f"Gestionar ticket #{number}")
    print("table row=%s manage=%s" % ("yes" if main.get_by_text("e2e_ui12i", exact=True).count() else "no", "yes" if manage.count() == 1 else "no"))
    admin.screenshot(path=f"{OUT}/{TAG}-tabla.png")

    # 3. priority from the table
    main.get_by_label(f"Prioridad del ticket #{number}").select_option("alta")
    admin.wait_for_timeout(800)
    prio = actx.request.get(f"{BASE}/api/admin/tickets/{tid}").json()["priority"]
    print("priority api=%s" % prio)

    # 4. the management modal
    manage.click()
    modal = admin.get_by_role("dialog", name="Gestión del ticket")
    modal.get_by_text(f"Ticket #{number}").wait_for(timeout=10000)
    print(
        "modal header=%s subject=%s state=%s message=%s counter=%s"
        % (
            "yes",
            "yes" if modal.get_by_text(f"Asunto: {SUBJECT}").count() else "no",
            "Pendiente" if modal.get_by_role("status", name="Estado: Pendiente").count() else "?",
            "yes" if modal.get_by_text("el ranking sigue mostrando").count() else "no",
            "yes" if modal.get_by_text(re.compile(r"tickets del usuario: 1")).count() else "no",
        )
    )
    admin.screenshot(path=f"{OUT}/{TAG}-modal.png")

    # 5. assign to itself
    modal.get_by_role("button", name="Asignar a").click()
    admin.get_by_role("option", name="e2e_ui12j").click()
    modal.get_by_text("a cargo: e2e_ui12j").wait_for(timeout=10000)
    print("assigned=yes")

    # 6. internal note
    modal.get_by_role("button", name=re.compile(r"^Ver notas")).click()
    notes = admin.get_by_role("dialog", name="Notas internas")
    notes.get_by_label("Anotación").fill(NOTE)
    admin.screenshot(path=f"{OUT}/{TAG}-notas.png")
    notes.get_by_role("button", name="Agregar nota").click()
    notes.get_by_text(NOTE).wait_for(timeout=10000)
    notes.get_by_role("button", name="Cerrar", exact=True).click()
    dot = modal.get_by_role("button", name=re.compile(r"Hay 1 notas internas"))
    print("note saved=yes dot=%s" % ("yes" if dot.count() else "no"))

    # 7. answer with an image
    modal.get_by_label("Elegir imagen").set_input_files("/tmp/pixel.png")
    modal.get_by_label("Respuesta al usuario").fill("Revisamos tu caso, adjuntamos una captura.")
    modal.get_by_role("button", name="Enviar respuesta").click()
    img = modal.get_by_alt_text("Imagen adjunta a la respuesta")
    img.wait_for(timeout=10000)
    admin.wait_for_timeout(500)
    loaded = img.evaluate("e => e.complete && e.naturalWidth > 0")
    print("reply saved=yes image=%s" % ("yes" if loaded else "no"))
    admin.screenshot(path=f"{OUT}/{TAG}-modal-respuesta.png")

    # 8. close (replying is blocked) and reopen
    modal.get_by_role("button", name="Cerrar ticket").click()
    modal.get_by_role("button", name="Reabrir ticket").wait_for(timeout=10000)
    closed = modal.get_by_role("status", name="Estado: Cerrado").count() > 0
    disabled = modal.get_by_label("Respuesta al usuario").is_disabled()
    admin.screenshot(path=f"{OUT}/{TAG}-modal-cerrado.png")
    modal.get_by_role("button", name="Reabrir ticket").click()
    modal.get_by_role("button", name="Cerrar ticket").wait_for(timeout=10000)
    print("closed=%s reply-disabled=%s reopened=yes" % ("yes" if closed else "no", "yes" if disabled else "no"))

    # 9. what the player can and cannot see
    own = pctx.request.get(f"{BASE}/api/tickets/mine/{tid}")
    leak = NOTE in own.text()
    list403 = pctx.request.get(BASE + "/api/admin/tickets").status
    note403 = pctx.request.post(f"{BASE}/api/admin/tickets/{tid}/notes", data=json.dumps({"body": "hola"}), headers={"Content-Type": "application/json"}).status
    print(
        "player replies=%d notes-leak=%s admin-list=%d admin-note=%d"
        % (len(own.json()["replies"]), "yes" if leak else "no", list403, note403)
    )

    print("errors %d" % len(errors))
    for e in errors:
        print("  pageerror:", e[:200])
    browser.close()
