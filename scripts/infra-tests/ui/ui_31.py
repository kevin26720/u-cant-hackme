"""UI check of Phase 31 (challenge descriptions). Signed in as PLAYER it opens /mapa, clicks the root challenge of each
branch and checks that the side terminal types ONLY the short description (one paragraph), then opens the challenge
("Intentar") and checks that the briefing shows the long introduction: three paragraphs (context, objective, where to
start) separated by a blank line and longer than the short one. Prints both texts and takes a screenshot of each."""
import os
import re
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
errors = []
CASES = {
    "forense": ("Cadena de custodia", "Verifica el registro de custodia"),
    "cripto": ("Fundamentos de cifrado", "Descifra un mensaje protegido"),
    "web": ("Reconocimiento", "El primer contacto con una aplicación web"),
}


def settled(page, selector, tries=40):
    """Text of the element once the typewriter has stopped (same text twice, 400 ms apart)."""
    last = None
    for _ in range(tries):
        page.wait_for_timeout(400)
        cur = page.locator(selector).first.inner_text()
        if cur == last and len(cur) > 20:
            return cur
        last = cur
    return last or ""


with sync_playwright() as p:
    b = p.chromium.launch()
    for branch, (title, short_start) in CASES.items():
        ctx = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/mapa", wait_until="networkidle")
        page.wait_for_timeout(5000)
        if page.locator('[data-testid="tutorial-modal"]').count():
            page.click("text=no mostrar de nuevo")
        page.locator(f'main button[title^="{title}"]').first.dispatch_event("click")
        terminal = settled(page, '[data-testid="node-terminal"]')
        page.screenshot(path=f"/out/{TAG}-{branch}-terminal.png")
        page.get_by_role("button", name=re.compile("Intentar|Volver a jugar")).first.click()
        intro = settled(page, '[data-testid="node-intro"]')
        page.screenshot(path=f"/out/{TAG}-{branch}-intro.png")
        # the Typewriter keeps a hidden full copy of the text for screen readers after the animated one: keep the first
        parts = [x.split("\n")[0].strip() for x in intro.split("\n\n") if x.strip()]
        paragraphs = parts[:3]
        short_only = short_start in terminal and "Tu meta" not in terminal and "Descarga los archivos" not in terminal and "Inicia el laboratorio" not in terminal
        ok = short_only and len(parts) == 3 and "Tu meta" in paragraphs[1] and len(" ".join(paragraphs)) > 3 * len(short_start)
        print(f"{branch}: ok={ok} terminal_short_only={short_only} paragraphs={len(paragraphs)}")
        print(f"  [{branch}] corta: {terminal.splitlines()[-1][:260]}")
        print(f"  [{branch}] larga: {' / '.join(paragraphs)}")
        ctx.close()
    b.close()
print(f"errors {len(errors)}", errors[:3])
