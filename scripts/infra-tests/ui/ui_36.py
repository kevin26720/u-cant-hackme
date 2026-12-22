"""UI check of Phase 36 (/ajustes in two columns). Signed in as a throw-away player. At 1366, 1920 and 2560 px it checks that the six cards
sit in two columns in pairs (same top and same height inside each row), that the columns have the same width and no empty area is left
(the right column ends where the grid ends), that nothing overflows horizontally, that every card title starts with a capital letter,
and that the type is bigger than before (title >= 1.1 x the old 36 px, body >= old 28 px, counted after the page zoom)."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440)}
errors = []
JS = """() => {
  const cards = [...document.querySelectorAll('main section[aria-labelledby^="ajustes-"]')];
  const zoom = parseFloat(getComputedStyle(document.querySelector('main')).zoom) || 1;
  const rect = (e) => { const r = e.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; };
  const titles = cards.map(c => c.querySelector('h2').textContent);
  const h2 = parseFloat(getComputedStyle(cards[0].querySelector('h2')).fontSize);
  const body = parseFloat(getComputedStyle(cards[1].querySelector('p')).fontSize);
  return {cards: cards.map(rect), titles, h2, body, zoom, grid: rect(cards[0].parentElement),
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          lower: cards.map(c => getComputedStyle(c.querySelector('h2')).textTransform)};
}"""
with sync_playwright() as p:
    b = p.chromium.launch()
    for size, (w, h) in SIZES.items():
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/ajustes", wait_until="networkidle")
        page.wait_for_timeout(1200)
        if page.locator('[data-testid="tutorial-modal"]').count():
            page.click("text=no mostrar de nuevo")
            page.wait_for_timeout(400)
        m = page.evaluate(JS)
        page.screenshot(path=f"/out/ajustes-{size}.png", full_page=False)
        c = m["cards"]
        pairs = [(c[i], c[i + 1]) for i in range(0, len(c) - 1, 2)]
        paired = all(abs(a["y"] - b_["y"]) < 1.5 and abs(a["h"] - b_["h"]) < 1.5 and b_["x"] > a["x"] + a["w"] - 1 for a, b_ in pairs)
        same_w = all(abs(a["w"] - b_["w"]) < 1.5 for a, b_ in pairs)
        fills = all(abs((b_["x"] + b_["w"]) - (m["grid"]["x"] + m["grid"]["w"])) < 1.5 and abs(a["x"] - m["grid"]["x"]) < 1.5 for a, b_ in pairs)
        capital = all(t[:1] == t[:1].upper() and t[:1].isalpha() for t in m["titles"]) and all(t == "none" for t in m["lower"])
        # the fonts are in px of the zoomed document: compare against the old sizes at the same zoom
        bigger = m["h2"] >= 40 - 0.5 and m["body"] >= 30 - 0.5
        ok = len(c) == 6 and paired and same_w and fills and capital and bigger and not m["overflow"]
        print(f"ajustes {size}: ok={ok} cards={len(c)} paired={paired} same_w={same_w} fills={fills} capital={capital} title={m['h2']:.0f}px body={m['body']:.0f}px zoom={m['zoom']} overflow={m['overflow']} titles={m['titles']}")
print(f"errors {len(errors)}")
