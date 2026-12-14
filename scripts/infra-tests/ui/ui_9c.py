"""UI check of Phase 9C (the scale of the screens outside "retos") in a real browser (Playwright,
headless Chromium). Read-only.

For each size it opens /mapa (the reference, unchanged), /ranking, /eventos, /comunidad, /recompensas
and /ajustes signed in as PLAYER, and /login and /register signed out; it saves a screenshot and prints
one line per page: horizontal overflow of the page and of <main> (scrollWidth > clientWidth), the
rendered font size of the page title, and the height and width of the header and the sidebar (they must
not change between screens).

Sizes: "1920" = 1920×1080, "1366" = 1366×768, and the reference the owner approved: the same screens at
50 % browser zoom, which is a viewport twice as large drawn at device scale factor 0.5
("z50-1920" = 3840×2160 @0.5, "z50-1366" = 2732×1536 @0.5). SIZES picks which ones (comma list).
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {
    "1920": ({"width": 1920, "height": 1080}, 1),
    "1366": ({"width": 1366, "height": 768}, 1),
    "1600": ({"width": 1600, "height": 900}, 1),
    "2560": ({"width": 2560, "height": 1440}, 1),
    "3840": ({"width": 3840, "height": 2160}, 1),
    "z50-1920": ({"width": 3840, "height": 2160}, 0.5),
    "z50-1366": ({"width": 2732, "height": 1536}, 0.5),
}
PICK = os.environ.get("SIZES", "1920,1366,z50-1920,z50-1366").split(",")
SIGNED_IN = ["/mapa", "/ranking", "/eventos", "/comunidad", "/recompensas", "/ajustes"]
SIGNED_OUT = ["/login", "/register"]

MEASURE = """() => {
  const de = document.documentElement, m = document.querySelector('main');
  const h1 = document.querySelector('main h1, h1');
  const hdr = document.querySelector('header'), side = document.querySelector('aside');
  const px = (e) => e ? Math.round(e.getBoundingClientRect().height) + 'x' + Math.round(e.getBoundingClientRect().width) : '-';
  // Rendered size: the computed font size times every CSS zoom up the tree.
  let z = 1; for (let e = h1; e; e = e.parentElement) { const v = parseFloat(getComputedStyle(e).zoom || '1'); if (v) z *= v; }
  return {
    pageOverflow: de.scrollWidth > de.clientWidth + 1,
    mainOverflow: m ? m.scrollWidth > m.clientWidth + 1 : null,
    h1: h1 ? Math.round(parseFloat(getComputedStyle(h1).fontSize) * z) : null,
    header: px(hdr), sidebar: px(side),
  };
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        vp, dsf = SIZES[size]
        signed = b.new_context(viewport=vp, device_scale_factor=dsf)
        r = signed.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]})
        print("login", size, r.status)
        anon = b.new_context(viewport=vp, device_scale_factor=dsf)
        for ctx, routes in ((signed, SIGNED_IN), (anon, SIGNED_OUT)):
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            for route in routes:
                page.goto(BASE + route)
                page.wait_for_timeout(7000 if route == "/mapa" else 3000)
                name = route.strip("/")
                page.screenshot(path=f"/out/{TAG}-{size}-{name}.png")
                print("page", size, name, page.evaluate(MEASURE), "errors", len(errs))
            page.close()
        signed.close()
        anon.close()
