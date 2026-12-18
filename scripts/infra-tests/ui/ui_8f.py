"""UI check of Phase 8F in a real browser (Playwright, headless Chromium), signed in as the admin.

/mapa, official tree: screenshots of the map and of the grid; the detail panel of a few nodes (level,
duration and points must be the lab's real ones); the discs of the map must not overlap; the grid must
show level and points on every card; the "experto" filter must keep only the insane labs.
Read-only: it changes nothing. Prints one "key value" line per check; exits 1 on a page error.
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
OUT = "/out"
# Node title on the map -> what its detail panel must show (from the lab's template).
PROBES = json.loads(os.environ["PROBES"])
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
    page.wait_for_timeout(6000)
    page.screenshot(path=f"{OUT}/8f-1-mapa.png")
    # Zoom out to the "whole tree" floor (the initial view is zoomed in) for a full screenshot.
    box = page.locator("main button[title].absolute").first.evaluate("(b) => b.closest('main').getBoundingClientRect().toJSON()")
    page.mouse.move(box["x"] + box["width"] * 0.4, box["y"] + box["height"] * 0.5)
    for _ in range(12):
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(150)
    page.wait_for_timeout(1500)
    page.screenshot(path=f"{OUT}/8f-1b-mapa-completo.png")

    # Map nodes: every <button title=...> placed absolutely on the canvas; the disc is its first <div>,
    # the title label its last <span>. Overlap is measured on screen (scale-invariant).
    nodes = page.evaluate("""() => [...document.querySelectorAll('main button[title]')]
        .filter((b) => b.classList.contains('absolute'))
        .map((b) => { const d = b.querySelector('div').getBoundingClientRect();
                      const l = b.querySelector(':scope > span:last-child').getBoundingClientRect();
                      return { t: b.title.replace(/ — bloqueado$/, ''),
                               disc: { x: d.x + d.width / 2, y: d.y + d.height / 2, r: d.width / 2 },
                               label: { x0: l.left, y0: l.top, x1: l.right, y1: l.bottom } }; })""")
    log.append(f"map-nodes {len(nodes)}")
    new_titles = set(json.loads(os.environ["NEW_TITLES"]))
    log.append(f"new-nodes-drawn {len(new_titles & {n['t'] for n in nodes})}")

    def boxes_overlap(a, c):
        return a["x0"] < c["x1"] and c["x0"] < a["x1"] and a["y0"] < c["y1"] and c["y0"] < a["y1"]

    def disc_box(d):
        return {"x0": d["x"] - d["r"], "y0": d["y"] - d["r"], "x1": d["x"] + d["r"], "y1": d["y"] + d["r"]}

    disc_overlaps, label_overlaps = [], []
    for i in range(len(nodes)):
        for j in range(i + 1, len(nodes)):
            a, c = nodes[i], nodes[j]
            da, dc = a["disc"], c["disc"]
            if ((da["x"] - dc["x"]) ** 2 + (da["y"] - dc["y"]) ** 2) ** 0.5 < da["r"] + dc["r"]:
                disc_overlaps.append((a["t"], c["t"]))
            if (boxes_overlap(a["label"], c["label"]) or boxes_overlap(a["label"], disc_box(dc))
                    or boxes_overlap(c["label"], disc_box(da))):
                label_overlaps.append((a["t"], c["t"]))
    involving_new = [o for o in label_overlaps if o[0] in new_titles or o[1] in new_titles]
    log.append(f"map-overlaps {len(disc_overlaps)}")
    for o in disc_overlaps:
        log.append(f"overlap {o[0]} / {o[1]}")
    log.append(f"label-overlaps-new {len(involving_new)}")
    log.append(f"label-overlaps-all {len(label_overlaps)}")
    for o in label_overlaps:
        log.append(f"label-overlap {'NEW ' if o in involving_new else ''}{o[0]} / {o[1]}")

    # MEASURE_ONLY=1: stop after the map measurements (to measure an older frontend for comparison).
    if os.environ.get("MEASURE_ONLY") == "1":
        print("\n".join(log))
        sys.exit(0)

    # Detail panel of the probed nodes: real level, duration and points.
    for title, want in PROBES.items():
        # With the panel open the canvas is narrower and some nodes fall outside the viewport: fire
        # the node's own click handler instead of a pointer click.
        page.locator(f'main button[title="{title}"], main button[title="{title} — bloqueado"]').first.dispatch_event("click")
        page.wait_for_timeout(2500)
        text = page.locator("main").inner_text()
        got = [
            (re.search(r"Dificultad:\s*(\S+)", text) or [None, "?"])[1],
            (re.search(r"Duración:\s*(\d+ min)", text) or [None, "?"])[1],
            (re.search(r"Recompensa:\s*(\d+) ptos", text) or [None, "?"])[1],
        ]
        ok = got == want
        log.append(f"panel {'ok' if ok else 'MISMATCH'} {title}: {' / '.join(got)}")
        if title == list(PROBES)[0]:
            page.screenshot(path=f"{OUT}/8f-2-panel.png")

    # Grid: every card shows "<level> · <points> pts".
    page.locator('button[title="vista de grilla"]').click()
    page.wait_for_timeout(2000)
    page.screenshot(path=f"{OUT}/8f-3-grilla.png", full_page=True)
    # The challenge grid only (the branch summary cards below it are a grid of buttons too).
    CARDS = "main div.grid.gap-2\\.5 > button"
    metas = page.evaluate("""(sel) => [...document.querySelectorAll(sel)]
        .map((b) => b.innerText)""", CARDS)
    with_data = [m for m in metas if re.search(r"(básico|intermedio|avanzado|experto)", m) and re.search(r"\d+ pts", m)]
    log.append(f"grid-cards {len(metas)}")
    log.append(f"grid-cards-with-level-and-points {len(with_data)}")
    # innerText ignores CSS ellipsis: check that the level (meta line) and the points are not cut off
    # on screen. The detail panel is open here (narrowest cards).
    cut = page.evaluate("""(sel) => [...document.querySelectorAll(sel)].flatMap((b) => {
        const meta = b.querySelector('span.min-w-0 > span:nth-child(2)');
        // The line that holds "<n> pts" (official cards: only that).
        const pts = [...b.querySelectorAll('span')].find((s) => / pts$/.test(s.textContent) && s.children.length === 0)?.parentElement;
        const clipped = (el) => !el || el.scrollWidth > el.clientWidth + 1
                                || el.getBoundingClientRect().right > b.getBoundingClientRect().right;
        return clipped(meta) || clipped(pts) ? [b.querySelector('span span').innerText] : [];
    })""", CARDS)
    log.append(f"grid-cards-cut {len(cut)} {cut[:5]}")

    # Filter "experto": only the insane labs stay un-dimmed (a dimmed card has opacity 0.3; locked 0.55).
    page.get_by_role("button", name="filtrar").click()
    page.wait_for_timeout(500)
    page.locator("label").filter(has_text=re.compile(r"^\s*experto\s*$")).click()
    page.wait_for_timeout(1000)
    page.keyboard.press("Escape")
    page.mouse.click(5, 5)
    page.wait_for_timeout(800)
    page.screenshot(path=f"{OUT}/8f-4-filtro-experto.png", full_page=True)
    lit = page.evaluate("""(sel) => [...document.querySelectorAll(sel)]
        .filter((b) => getComputedStyle(b).opacity !== '0.3')
        .map((b) => b.querySelector('span span').innerText)""", CARDS)
    log.append(f"filter-experto {len(lit)} {sorted(lit)}")

    log.append(f"page-errors {len(errors)}")
    for e in errors:
        log.append(f"page-error {e}")
    b.close()

print("\n".join(log))
sys.exit(1 if errors else 0)
