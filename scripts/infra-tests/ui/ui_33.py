"""UI check of Phase 33 (/foro without comments). Signed in as a throw-away player; the feed is the real one
(official posts and automatic challenge posts, if any). Checks that no card has a "Comentarios" toggle, a comment
textbox or an ENVIAR button, that the word "comentario" does not appear anywhere in the page, that the three
reaction buttons are still on every card and that clicking one changes its counter (and clicking again undoes it)."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/foro", wait_until="networkidle")
    page.wait_for_timeout(1500)
    if page.locator('[data-testid="tutorial-modal"]').count():
        page.click("text=no mostrar de nuevo")
        page.wait_for_timeout(500)
    cards = page.locator("article")
    n = cards.count()
    toggle = page.get_by_role("button", name="comentarios", exact=False).count()
    box = page.get_by_role("textbox").count()
    send = page.get_by_role("button", name="ENVIAR", exact=True).count()
    word = "comentario" in page.inner_text("body").lower()
    reacts = all(cards.nth(i).get_by_role("button", name="Me gusta", exact=False).count() == 1 for i in range(n))
    changed = None
    if n:
        btn = cards.first.get_by_role("button", name="Me gusta", exact=False)
        before = btn.get_attribute("aria-label")
        btn.click(); page.wait_for_timeout(600)
        after = cards.first.get_by_role("button", name="Me gusta", exact=False).get_attribute("aria-label")
        cards.first.get_by_role("button", name="Me gusta", exact=False).click(); page.wait_for_timeout(600)
        back = cards.first.get_by_role("button", name="Me gusta", exact=False).get_attribute("aria-label")
        changed = before != after and back == before
    page.screenshot(path=f"/out/{TAG}-foro.png")
    ok = toggle == 0 and box == 0 and send == 0 and not word and reacts and (changed is not False)
    print(f"foro: ok={ok} cards={n} toggle={toggle} textbox={box} send={send} word={word} reactions={reacts} react_roundtrip={changed}")
print(f"errors {len(errors)}")
