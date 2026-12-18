"""UI check of Phase 16 (scale of /mapa across desktop monitors and the terminal of the detail panel). Read-only.

For each size it opens /mapa signed in as PLAYER, takes a screenshot with nothing selected and another with the
first node selected, and prints one line per size:
  - slot / map / cards: height x width of the detail slot, the map box and the bottom summary cards,
  - gap: empty pixels between the end of the content of <main> and its bottom edge (map + cards must fill it),
  - terminal: the box of the command-line animation inside the detail panel and whether it is fully visible,
  - scroll: whether the detail panel can scroll when its content is taller than the slot.
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {
    "1280x720": (1280, 720), "1366x768": (1366, 768), "1440x900": (1440, 900), "1536x864": (1536, 864),
    "1600x900": (1600, 900), "1920x1080": (1920, 1080), "1920x1200": (1920, 1200), "2560x1440": (2560, 1440),
    "3440x1440": (3440, 1440), "3840x2160": (3840, 2160),
    "1366x600": (1366, 600), "1280x560": (1280, 560),
}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
errors = []

MEASURE = """() => {
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return {t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), h: Math.round(b.height), w: Math.round(b.width)}; };
  const slot = document.querySelector('[data-testid="node-detail-slot"]');
  const sc = document.querySelector('[data-testid="node-detail-scroll"]');
  const term = document.querySelector('[data-testid="node-terminal"]');
  const main = document.querySelector('main');
  const cards = [...document.querySelectorAll('main button[aria-pressed]')];
  const lastCard = cards.length ? cards[cards.length - 1] : null;
  const scr = sc ? {scrollH: sc.scrollHeight, clientH: sc.clientHeight, canScroll: getComputedStyle(sc).overflowY} : null;
  const frame = slot ? slot.previousElementSibling : null;
  const inner = frame ? frame.firstElementChild : null;
  const bg = (e) => e ? getComputedStyle(e).backgroundColor : null;
  return {frame: r(frame), inner: r(inner), frameBg: bg(frame), innerBg: bg(inner), innerClass: inner ? inner.className : null, mainBg: bg(main), vw: innerWidth, vh: innerHeight, slot: r(slot), term: r(term), scrollBox: r(sc), scroll: scr, main: r(main), card: r(lastCard),
          html: [document.documentElement.scrollWidth > innerWidth + 1, document.documentElement.scrollHeight > innerHeight + 1]};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/mapa", wait_until="networkidle")
        page.wait_for_timeout(6500)
        page.screenshot(path=f"/out/{TAG}-{size}-mapa.png")
        m0 = page.evaluate(MEASURE)
        node = page.locator('main button[title="Cadena de custodia"], main button[title^="Cadena de custodia"]').first
        node.dispatch_event("click")
        page.wait_for_timeout(3500)  # the typewriter of the terminal
        page.screenshot(path=f"/out/{TAG}-{size}-mapa-sel.png")
        m = page.evaluate(MEASURE)
        slot, term, sc = m["slot"], m["term"], m["scroll"]
        vis = None
        if term and slot:
            vis = term["t"] >= slot["t"] - 1 and term["b"] <= slot["b"] + 1
        gap = None
        if m["card"] and m0["main"]:
            gap = m0["main"]["b"] - m0["card"]["b"]
        ok = bool(term and sc and term["h"] >= 100 and (vis or sc["scrollH"] > sc["clientH"]))
        # the whole content of the panel must be reachable: the scroll box ends where the slot ends
        print(f"size {size}: terminal-reachable={ok} panel-fills-slot={abs(m['scrollBox']['h'] - slot['h']) <= 4 if m.get('scrollBox') else None} slot={slot and (slot['h'], slot['w'])} card-bottom-gap={gap} term={term and (term['h'], term['w'])} "
              f"term-visible={vis} scroll={sc} page-overflow={m['html']}")
        # The briefing of the challenge (the view that replaces the map when "Intentar" is pressed).
        page.get_by_role("button", name="Intentar").first.click()
        page.wait_for_timeout(2500)
        page.screenshot(path=f"/out/{TAG}-{size}-reto.png")
        br = page.evaluate("""() => {
          const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return {t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height), w: Math.round(b.width)}; };
          const h1 = document.querySelector('main h1');
          const root = [...document.querySelectorAll('main div')].find((d) => d.className && d.className.includes && d.className.includes('overflow-y-auto') && d.className.includes('pr-2'));
          const kids = root ? [...root.children] : [];
          const last = kids.length ? kids[kids.length - 1] : null;
          const prev = kids.length > 1 ? kids[kids.length - 2] : null;
          const title = root ? root.querySelector('h1') : null;
          const stats = [...document.querySelectorAll('main p')].find((p) => p.textContent.trim() === 'nivel');
          return {root: r(root), title: title ? parseFloat(getComputedStyle(title).fontSize) * (parseFloat(getComputedStyle(title).zoom || '1')) : null,
                  gapBeforeFooter: last && prev ? Math.round(last.getBoundingClientRect().top - prev.getBoundingClientRect().bottom) : null,
                  scroll: root ? [root.scrollHeight, root.clientHeight] : null, stats: r(stats ? stats.closest('div[class]') : null)};
        }""")
        row = page.get_by_test_id("challenge-help-row")
        if row.count():
            secs = row.first.locator("section").evaluate_all("els => els.map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width)]; })")
            br["help-row"] = {"sections": secs, "side-by-side": len(secs) == 2 and abs(secs[0][1] - secs[1][1]) <= 4 and secs[1][0] > secs[0][0]}
        print(f"reto {size}: {br}")
        ctx.close()
    print("errors", len(errors))
    b.close()
