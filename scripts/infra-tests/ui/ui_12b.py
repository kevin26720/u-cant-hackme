"""UI check of Phase 12B: the admin panel of /mapa has the instancias and auditoría tabs before usuarios,
and the legacy /users, /instances and /audit pages are gone."""
import os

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
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    page.wait_for_timeout(1500)
    names = ["instancias", "auditoría", "usuarios", "eventos", "retos", "subir reto"]
    present = [n for n in names if page.get_by_role("main").get_by_role("button", name=n, exact=True).count()]
    print("tabs " + ",".join(present))

    page.get_by_text("[ui-12b] reto").wait_for(timeout=10000)
    row = page.get_by_text("[ui-12b] reto").locator("xpath=ancestor::div[contains(@class,'border')][1]")
    txt = row.inner_text()
    print("instances row=%d ip=%s" % (page.get_by_text("[ui-12b] reto").count(), "yes" if "172.20.99.9" in txt and "e2e_ui12c@ops.range" in txt else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-admin-instancias.png")

    page.get_by_role("button", name="auditoría", exact=True).click()
    page.get_by_text("ui12b.test").wait_for(timeout=10000)
    print("audit row=%d meta=%s" % (page.get_by_text("ui12b.test").count(), "yes" if page.get_by_text("fila de prueba", exact=False).count() else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-admin-auditoria.png")

    ok = True
    for tab, marker in [("usuarios", "e2e_ui12c@ops.range"), ("eventos", None), ("retos", None)]:
        page.get_by_role("main").get_by_role("button", name=tab, exact=True).click()
        page.wait_for_timeout(1200)
        if marker and not page.get_by_text(marker).count():
            ok = False
    print("other-tabs " + ("ok" if ok else "FAIL"))

    codes = [ctx.request.get(BASE + path).status for path in ["/users", "/instances", "/audit"]]
    print("legacy " + " ".join(str(c) for c in codes))
    print(f"errors {len(errors)}")
    browser.close()
