"""UI check of Phase 18 (/foro: full width and a title like the other modules). Read-only.

For each size it opens /eventos and /mapa (the references) and /foro signed in as PLAYER and prints:
  - the rendered (on screen: computed size times every CSS zoom up the tree) font size and the left / top of the
    main title of each module,
  - for /foro: the gap between <main>'s content area and the two columns (left and right, in px) and the share of
    the width each column takes, and the on-screen font size of the right panel's texts.
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1536x864": (1536, 864), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440), "3440x1440": (3440, 1440), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
errors = []

TITLE = """() => {
  const h1 = document.querySelector('main h1');
  if (!h1) return null;
  let z = 1; for (let n = h1; n; n = n.parentElement) { const v = parseFloat(getComputedStyle(n).zoom || '1'); if (v) z *= v; }
  const b = h1.getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect();
  return {font: Math.round(parseFloat(getComputedStyle(h1).fontSize) * z * 10) / 10, left: Math.round(b.left), top: Math.round(b.top), mainLeft: Math.round(m.left), mainRight: Math.round(m.right), text: h1.innerText};
}"""
FORO = """() => {
  const vis = (e) => { if (!e) return null; let z = 1; for (let n = e; n; n = n.parentElement) { const v = parseFloat(getComputedStyle(n).zoom || '1'); if (v) z *= v; } return Math.round(parseFloat(getComputedStyle(e).fontSize) * z * 10) / 10; };
  const main = document.querySelector('main');
  const grid = main.querySelector('.grid');
  const cols = grid ? [...grid.children] : [];
  const r = (e) => { const b = e.getBoundingClientRect(); return {l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width)}; };
  const side = cols[1];
  const heads = side ? [...side.querySelectorAll('h2')] : [];
  const notes = side ? [...side.querySelectorAll('p')] : [];
  return {main: r(main), cols: cols.map(r), sideH2: heads.map(vis), sideP: notes.map(vis), li: side ? [...side.querySelectorAll('li span')].slice(0, 2).map(vis) : []};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        t = {}
        for route in ("/eventos", "/mapa", "/foro"):
            page.goto(BASE + route, wait_until="networkidle")
            page.wait_for_timeout(2500 if route != "/mapa" else 6000)
            page.screenshot(path=f"/out/{TAG}-{size}-{route.strip('/')}.png")
            t[route] = page.evaluate(TITLE)
        f = page.evaluate(FORO)
        ev, fo = t["/eventos"], t["/foro"]
        same = bool(ev and fo and abs(ev["font"] - fo["font"]) <= 1.5 and abs(ev["left"] - fo["left"]) <= 3 and abs(ev["top"] - fo["top"]) <= 6)
        cols = f["cols"]
        m = f["main"]
        gapL = cols[0]["l"] - m["l"] if cols else None
        gapR = m["r"] - cols[-1]["r"] if cols else None
        fills = bool(cols and gapL <= 60 and gapR <= 60)
        share = [round(c["w"] / (m["w"]), 2) for c in cols]
        print(f"foro {size}: fills={fills} title={'same' if same else 'DIFFERENT'} gapL={gapL} gapR={gapR} share={share}")
        print(f"   titles eventos={ev and (ev['font'], ev['left'], ev['top'])} mapa={t['/mapa'] and (t['/mapa']['font'], t['/mapa']['left'], t['/mapa']['top'])} foro={fo and (fo['font'], fo['left'], fo['top'], fo['text'])}")
        print(f"   foro sidebar fonts h2={f['sideH2']} p={f['sideP']} rows={f['li']}")
        ctx.close()
    print("errors", len(errors))
    b.close()
