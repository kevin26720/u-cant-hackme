"""UI check of Phase 12C: the audit trail records what users and admins do and the admin tab shows it."""
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"


def login(browser, who):
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": who, "password": os.environ["PW"]})
    return ctx, r.status


with sync_playwright() as p:
    browser = p.chromium.launch()
    uctx, us = login(browser, "e2e_ui12d")
    actx, as_ = login(browser, "e2e_ui12e")
    print(f"login {us} {as_}")

    # what the player does
    post = uctx.request.post(BASE + "/api/community/posts", data={"content": "Publicación de la prueba de auditoría"})
    pid = post.json()["id"]
    uctx.request.post(f"{BASE}/api/community/posts/{pid}/like")
    uctx.request.patch(BASE + "/api/auth/me/settings", data={"reduce_motion": True})
    uctx.request.post(BASE + "/api/flags/submit", data={"templateId": "00000000-0000-0000-0000-000000000000", "flag": "ui12c-flag-secret"})
    denied = uctx.request.delete(BASE + "/api/admin/instances/00000000-0000-0000-0000-000000000000")
    print(f"user denied status {denied.status}")

    # what the admin does
    ev = actx.request.post(BASE + "/api/events", data={"title": "[ui-12c] evento", "starts_at": "2030-01-01T00:00:00.000Z"})
    actx.request.delete(f"{BASE}/api/events/{ev.json()['id']}")

    page = actx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    main = page.get_by_role("main")
    main.get_by_role("button", name="auditoría", exact=True).click()
    page.get_by_text("publicó en la comunidad").first.wait_for(timeout=10000)
    page.wait_for_timeout(800)

    def rows(nick):
        return main.locator("div.border").filter(has_text=nick)

    u = rows("e2e_ui12d")

    def has(text):
        return 1 if u.filter(has_text=text).count() >= 1 else 0

    print("user rows retos=%d comunidad=%d ajustes=%d" % (has("envió una flag"), has("publicó en la comunidad") + has("dio me gusta"), has("cambió sus ajustes")))
    flagged = main.locator('[data-admin="true"]').filter(has_text="e2e_ui12e")
    print("admin rows=%d badge=%s" % (flagged.count(), "yes" if flagged.first.get_by_text("admin", exact=True).count() else "no"))
    print("denied=%d" % main.get_by_text("denegado").count())
    page.screenshot(path=f"{OUT}/{TAG}-auditoria.png")

    main.get_by_role("button", name="solo admins").click()
    page.wait_for_timeout(1200)
    admin_rows = main.locator('[data-admin="true"]').count()
    nonadmin = main.get_by_text("e2e_ui12d").count()
    print("only-admins all-admin=%s" % ("yes" if admin_rows >= 2 and nonadmin == 0 else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-auditoria-solo-admins.png")
    main.get_by_role("button", name="solo admins").click()
    main.get_by_role("button", name="comunidad", exact=True).click()
    page.wait_for_timeout(1200)
    mods = main.locator("div.border").filter(has_text=re.compile("e2e_ui12")).all_inner_texts()
    print("module-filter only-comunidad=%s" % ("yes" if mods and all(("publicó" in m or "me gusta" in m) for m in mods) else "no"))
    print(f"errors {len(errors)}")
    browser.close()
