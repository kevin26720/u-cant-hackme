"""UI check of Phase 19 (/recompensas: the points balance, the titles of the inventory sections and the names of the
cosmetics). Read-only. For each size it prints the rendered (on screen: computed size times every CSS zoom up the tree)
font size of those texts, whether a name is cut (scrollWidth > clientWidth with ellipsis) and horizontal overflow.
ok = points >= 18 px, section titles >= 16 px, names >= 12 px, no cut name, no overflow.
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1536x864": (1536, 864), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440), "3440x1440": (3440, 1440), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
errors = []

MEASURE = """() => {
  const vis = (e) => { if (!e) return null; let z = 1; for (let n = e; n; n = n.parentElement) { const v = parseFloat(getComputedStyle(n).zoom || '1'); if (v) z *= v; } return Math.round(parseFloat(getComputedStyle(e).fontSize) * z * 10) / 10; };
  const main = document.querySelector('main');
  const points = main.querySelector('p[role="status"]');
  const titles = [...main.querySelectorAll('section h3')];
  const extraNames = [...main.querySelectorAll('article p')].filter((p, i) => i % 2 === 0);
  const extraCats = [...main.querySelectorAll('article p')].filter((p, i) => i % 2 === 1);
  const roundNames = [...main.querySelectorAll('button[aria-pressed] span')].filter((s) => s.className.includes('text-center'));
  const nick = main.querySelector('button[aria-pressed] span[style*="text-shadow"]');
  const btn = main.querySelector('button.bg-\\\\[\\\\#9BE801\\\\]');
  const cut = [...extraNames, ...roundNames].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
  return {
    points: vis(points), pointsText: points ? points.innerText : null,
    titles: titles.map((t) => [t.innerText, vis(t)]),
    extraName: vis(extraNames[0]), extraCat: vis(extraCats[0]), extras: extraNames.length,
    roundName: vis(roundNames[0]), nick: vis(nick), lootBtn: vis(btn), cut,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 || main.scrollWidth > main.clientWidth + 1,
  };
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/recompensas", wait_until="networkidle")
        page.wait_for_timeout(3500)
        page.screenshot(path=f"/out/{TAG}-{size}-recompensas.png")
        page.locator("main").evaluate("m => m.scrollTo(0, m.scrollHeight)")
        page.wait_for_timeout(600)
        page.screenshot(path=f"/out/{TAG}-{size}-recompensas-inventario.png")
        page.locator("main").evaluate("m => m.scrollTo(0, 0)")
        m = page.evaluate(MEASURE)
        titles = [t[1] for t in m["titles"]]
        names = [x for x in (m["extraName"], m["roundName"]) if x is not None]
        ok = bool(m["points"] and m["points"] >= 18 and titles and min(titles) >= 16 and (not names or min(names) >= 12) and m["cut"] == 0 and not m["overflow"])
        print(f"recompensas {size}: ok={ok} points={m['points']} titles={m['titles']} extraName={m['extraName']} (x{m['extras']}) extraCat={m['extraCat']} "
              f"roundName={m['roundName']} nick={m['nick']} lootBtn={m['lootBtn']} cut={m['cut']} overflow={m['overflow']}")
        ctx.close()
    print("errors", len(errors))
    b.close()
