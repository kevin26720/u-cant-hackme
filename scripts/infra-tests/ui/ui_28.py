"""UI check of Phase 28 (/documentation). Anonymous visitor: opens the guide at each size and checks the title, the
nine sections, that nothing overflows horizontally and that every image loaded; clicks each index entry and checks the
section lands in view; reaches the guide from the landing nav. Signed in as PLAYER: reaches it from Ajustes and goes
back with "Volver". Takes a full-page screenshot per size."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
IDS = ["ciberseguridad", "laboratorios", "categorias", "mapa", "gamificacion", "eventos", "vpn", "foro", "soporte"]
errors = []


def watch(page):
    page.on("pageerror", lambda e: errors.append(str(e)))


with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        page = ctx.new_page()
        watch(page)
        page.goto(BASE + "/documentation", wait_until="networkidle")
        title = page.locator("h1").inner_text().strip()
        found = [i for i in IDS if page.locator(f"section#{i}").count() == 1]
        overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        broken = page.evaluate("[...document.images].filter(i => i.complete && i.naturalWidth === 0).map(i => i.src)")
        ok = title == "DOCUMENTACIÓN Y AYUDA" and found == IDS and not overflow and not broken
        print(f"doc {size}: ok={ok} title={title!r} sections={len(found)} overflow={overflow} broken={broken}")
        page.screenshot(path=f"/out/{TAG}-{size}-top.png")
        # every index entry scrolls its section into view
        bad = []
        for i in IDS:
            page.click(f'nav[aria-label="Índice de la documentación"] a[href="#{i}"]')
            page.wait_for_timeout(250)
            top = page.evaluate(f"document.getElementById('{i}').getBoundingClientRect().top")
            cur = page.locator(f'nav[aria-label="Índice de la documentación"] a[aria-current="location"]').count()
            if not (-5 <= top <= h * 0.8) or cur != 1:
                bad.append((i, round(top), cur))
        print(f"anchors {size}: ok={not bad} bad={bad}")
        page.evaluate("window.scrollTo(0, 0)")
        # full page, one shot per size (the sticky header repeats; fine for review)
        page.screenshot(path=f"/out/{TAG}-{size}-full.png", full_page=True)
        ctx.close()

    # landing -> guide
    ctx = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    page = ctx.new_page()
    watch(page)
    page.goto(BASE + "/", wait_until="networkidle")
    page.click('nav >> text=Documentación')
    page.wait_for_url("**/documentation")
    print(f"landing: ok={page.locator('h1').inner_text().strip() == 'DOCUMENTACIÓN Y AYUDA'}")
    ctx.close()

    # Ajustes -> guide -> Volver
    ctx = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
    page = ctx.new_page()
    watch(page)
    page.goto(BASE + "/ajustes", wait_until="networkidle")
    page.screenshot(path=f"/out/{TAG}-ajustes.png")
    page.click('[data-testid="ajustes-documentation-link"]')
    page.wait_for_url("**/documentation")
    at_doc = page.locator("h1").inner_text().strip() == "DOCUMENTACIÓN Y AYUDA"
    page.click("text=Volver")
    page.wait_for_url("**/ajustes")
    print(f"ajustes: ok={at_doc}")
    ctx.close()
    b.close()

print(f"errors {len(errors)}", errors[:3])
