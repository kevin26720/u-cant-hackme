"""UI check of Phase 30 (Términos / Privacidad / Ayuda). Anonymous. From /login and from /register it clicks each of the
three links and checks that the browser lands on /documentation#<section>, that the section is in view (below the sticky
header, not scrolled past), that no toast appears, and that "Volver" returns to the form it came from. Also checks that
/documentation has the three sections in its index with real content. Screenshots at 1920x1080."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SECTIONS = ["terminos", "privacidad", "ayuda"]
LABEL = {"terminos": "Términos", "privacidad": "Privacidad", "ayuda": "Ayuda"}
errors = []

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    for pg in ["login", "register"]:
        for sec in SECTIONS:
            page.goto(f"{BASE}/{pg}", wait_until="networkidle")
            page.click(f'nav[aria-label="Información legal y ayuda"] >> text={LABEL[sec]}')
            page.wait_for_url(f"**/documentation#{sec}")
            page.wait_for_timeout(700)
            top = page.evaluate(f"document.getElementById('{sec}').getBoundingClientRect().top")
            toast = page.locator("[data-sonner-toast]").count()
            title = page.locator(f"#{sec}-title").inner_text().strip()
            ok = 0 <= top < 400 and toast == 0 and len(title) > 3
            print(f"{pg} {sec}: ok={ok} top={top:.0f} toasts={toast} title={title!r}")
            if pg == "login":
                page.screenshot(path=f"/out/{TAG}-{sec}.png")
        # back to the form
        page.click("text=Volver")
        page.wait_for_url(f"**/{pg}")
        print(f"{pg} back: ok={page.locator('form').count() == 1}")
    # the contents
    page.goto(BASE + "/documentation", wait_until="networkidle")
    idx = page.locator('nav[aria-label="Índice de la documentación"] a').all_inner_texts()
    words = [page.locator(f"section#{s}").inner_text().split() for s in SECTIONS]
    ok = all(any(t.strip().endswith(x) or x in t for t in idx) for x in ["Términos de uso", "Privacidad y datos", "Ayuda y soporte"]) and all(len(w) > 120 for w in words)
    print(f"docs: ok={ok} words={[len(w) for w in words]}")
    ctx.close()
    b.close()
print(f"errors {len(errors)}", errors[:3])
