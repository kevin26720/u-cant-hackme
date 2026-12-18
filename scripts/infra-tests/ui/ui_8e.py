"""UI check of Phase 8E in a real browser (Playwright, headless Chromium), signed in as the admin.

Screenshots of /mapa (official tree, the "comunidad" tab, a community challenge's detail panel and
briefing card, the upload form) and of the admin "retos" tab; then, on the THROW-AWAY template whose
name is in $TMP_NAME (created by ui-8e.sh), it clicks "deshabilitar", "habilitar" and "eliminar"
(accepting the confirmation) and prints what the page showed. ui-8e.sh checks the database.
Prints one "key value" line per check; exits 1 on a page error.
"""
import os
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
OUT = "/out"
TMP_NAME = os.environ["TMP_NAME"]
log = []

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1600, "height": 950})
    r = ctx.request.post(f"{BASE}/api/auth/login",
                         data={"identifier": os.environ.get("ADMIN_EMAIL", "adminErick@uchm.com"), "password": os.environ["ADMIN_PASSWORD"]})
    log.append(f"login {r.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    page.goto(f"{BASE}/mapa")
    page.wait_for_timeout(5000)
    page.screenshot(path=f"{OUT}/8e-1-oficiales.png")

    page.get_by_role("tab", name="comunidad").click()
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/8e-2-comunidad.png")
    cards = page.locator("main button:has-text('por ')")
    log.append(f"community-cards {cards.count()}")
    log.append(f"community-email-shown {page.locator('main').inner_text().count('@')}")

    if cards.count():
        cards.first.click()
        page.wait_for_timeout(2500)
        page.screenshot(path=f"{OUT}/8e-3-detalle.png")
        log.append("detail-author " + ("ok" if page.get_by_text("reto de la comunidad · por").count() else "MISSING"))
        page.get_by_role("button", name="Intentar").first.click()
        page.wait_for_timeout(2500)
        page.screenshot(path=f"{OUT}/8e-4-briefing.png")
        log.append("briefing-real-lab " + ("ok" if page.get_by_text("laboratorio real").count() else "MISSING"))
        page.get_by_text("volver a la comunidad").click()
        page.wait_for_timeout(800)

    page.get_by_role("tab", name="comunidad").click()
    page.get_by_role("button", name="subir reto").click()
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/8e-5-subir.png", full_page=True)
    log.append("upload-form " + ("ok" if page.get_by_text("puedes subir retos").count() else "NO-ELIGIBLE-TEXT"))

    # Admin panel, "retos" tab.
    page.get_by_role("tab", name="oficiales").click()
    page.wait_for_timeout(1000)
    page.get_by_role("complementary").get_by_role("button", name="admin").click()
    page.wait_for_timeout(1500)
    page.get_by_role("main").get_by_role("button", name="retos").click()
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/8e-6-admin-retos.png")
    log.append(f"admin-delete-buttons {page.get_by_role('button', name='eliminar').count()}")

    # "+ flag" only on templates without a flag (one flag per template).
    log.append(f"add-flag-buttons {page.get_by_role('button', name='+ flag').count()}")
    row = page.locator("main div.border").filter(has_text=TMP_NAME).first
    log.append("tmp-has-add-flag " + ("ok" if row.get_by_role("button", name="+ flag").count() == 1 else "MISSING"))
    # Shared / dedicated toggle (moved from the old /templates page).
    page.get_by_role("button", name=f"compartir {TMP_NAME}").click()
    page.wait_for_timeout(2000)
    log.append("ui-share " + ("ok" if row.get_by_role("button", name=f"hacer dedicado {TMP_NAME}").count() else "MISSING"))
    page.get_by_role("button", name=f"hacer dedicado {TMP_NAME}").click()
    page.wait_for_timeout(2000)
    log.append("ui-unshare " + ("ok" if row.get_by_role("button", name=f"compartir {TMP_NAME}").count() else "MISSING"))
    page.get_by_role("button", name=f"deshabilitar {TMP_NAME}").click()
    page.wait_for_timeout(2000)
    log.append("ui-disable " + ("ok" if row.get_by_text("deshabilitado").count() else "MISSING"))
    page.screenshot(path=f"{OUT}/8e-7-deshabilitado.png")
    page.get_by_role("button", name=f"habilitar {TMP_NAME}").click()
    page.wait_for_timeout(2000)
    log.append("ui-enable " + ("ok" if not row.get_by_text("deshabilitado").count() else "STILL-DISABLED"))

    dialogs = []

    def accept(d):
        dialogs.append(d.message)
        d.accept()

    page.on("dialog", accept)
    page.get_by_role("button", name=f"eliminar {TMP_NAME}").click()
    page.wait_for_timeout(3000)
    log.append("ui-delete-confirm " + ("ok" if dialogs and "No se puede deshacer" in dialogs[0] else f"BAD {dialogs}"))
    log.append("ui-delete-row-gone " + ("ok" if page.get_by_text(TMP_NAME, exact=True).count() == 0 else "STILL-LISTED"))
    log.append("ui-delete-notice " + ("ok" if page.get_by_text("eliminado").count() else "MISSING"))

    log.append(f"page-errors {len(errors)} {errors[:2]}")
    b.close()

print("\n".join(log))
sys.exit(1 if errors else 0)
