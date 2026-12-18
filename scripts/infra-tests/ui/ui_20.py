"""UI check of Phase 20 (the main title of every module is the one of /mapa). Read-only.

For each size it opens /mapa (the reference), /eventos, /ranking, /foro, /recompensas and /ajustes signed in as PLAYER
and reads the main title: on-screen font size (computed size times every CSS zoom up the tree), colour, letter
spacing in px, and whether the page or <main> overflows horizontally. ok = every title within 1.5 px of /mapa's size,
the same colour, and no overflow.
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1536x864": (1536, 864), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440), "3440x1440": (3440, 1440), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
ROUTES = ["/mapa", "/eventos", "/ranking", "/foro", "/recompensas", "/ajustes"]
errors = []

MEASURE = """() => {
  const h = document.querySelector('main h1');
  const main = document.querySelector('main');
  if (!h) return null;
  let z = 1; for (let n = h; n; n = n.parentElement) { const v = parseFloat(getComputedStyle(n).zoom || '1'); if (v) z *= v; }
  const cs = getComputedStyle(h);
  const b = h.getBoundingClientRect();
  return {text: h.innerText.split('\\n')[0], font: Math.round(parseFloat(cs.fontSize) * z * 10) / 10, color: cs.color, spacing: Math.round(parseFloat(cs.letterSpacing) * z * 100) / 100,
          left: Math.round(b.left), top: Math.round(b.top),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 || main.scrollWidth > main.clientWidth + 1};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        res = {}
        for r in ROUTES:
            page.goto(BASE + r, wait_until="networkidle")
            page.wait_for_timeout(6000 if r == "/mapa" else 2500)
            page.screenshot(path=f"/out/{TAG}-{size}-{r.strip('/')}.png")
            res[r] = page.evaluate(MEASURE)
        ref = res["/mapa"]
        ok = bool(ref) and all(v and abs(v["font"] - ref["font"]) <= 1.5 and v["color"] == ref["color"] and not v["overflow"] for v in res.values())
        print(f"titles {size}: ok={ok}")
        for r, v in res.items():
            print(f"   {r}: {v}")
        ctx.close()
    print("errors", len(errors))
    b.close()
