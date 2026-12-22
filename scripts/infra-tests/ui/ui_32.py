"""UI check of Phase 32 (/ranking podium, air around the 1st place). Signed in as PLAYER (the ranking needs a session). At each desktop size it measures, in CSS px
relative to the 1st-place column width, (a) the gap between the avatar and the white step, (b) the gap between the end of
the name line and the top of the medal, and checks that the three columns end on the same baseline, that the podium
stays inside the window (nothing clipped on the top or the sides) and that the page does not overflow horizontally.
OK needs (a) >= the 2nd place's (and 2.5 %), (b) >= 1.5 % of the column and >= 4 px between the medals and the list."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
errors = []

MEASURE = """() => {
  const ol = document.querySelector('ol[aria-label="Podio"]');
  if (!ol) return null;
  const cols = [...ol.children].map((li) => {
    const avatar = li.children[0], block = li.children[1];
    const name = block.querySelector('p'), medal = block.querySelector('img');
    const a = avatar.getBoundingClientRect(), b = block.getBoundingClientRect(), m = medal.getBoundingClientRect(), li_ = li.getBoundingClientRect();
    // the name's own text (not its 1.5-high line box): the glyph box of the text node
    const rg = document.createRange(); rg.selectNodeContents(name);
    const nameEnd = rg.getBoundingClientRect().bottom;
    const next = ol.nextElementSibling ? ol.nextElementSibling.getBoundingClientRect().top : null;
    return {w: li_.width, top: a.top, avatarGap: b.top - a.bottom, nameToMedal: m.top - nameEnd, medalBottom: m.bottom,
            blockBottom: b.bottom, left: li_.left, right: li_.right, blockH: b.height, medalToRows: next === null ? null : next - m.bottom};
  });
  const r = ol.getBoundingClientRect();
  return {cols, olTop: r.top, vw: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/ranking", wait_until="networkidle")
        page.wait_for_timeout(1500)
        if page.locator('[data-testid="tutorial-modal"]').count():
            page.click("text=no mostrar de nuevo")
            page.wait_for_timeout(500)
        m = page.evaluate(MEASURE)
        page.screenshot(path=f"/out/{TAG}-{size}-ranking.png")
        if not m:
            print(f"podium {size}: ok=False (no podium)")
            continue
        second, first, third = m["cols"]
        rel = lambda v, c: v / c["w"] * 100
        aligned = abs(first["blockBottom"] - second["blockBottom"]) < 1 and abs(first["blockBottom"] - third["blockBottom"]) < 1
        inside = first["top"] >= -1 and second["left"] >= -1 and third["right"] <= m["vw"] + 1
        air_a = rel(first["avatarGap"], first) >= max(2.5, rel(second["avatarGap"], second))
        air_n = rel(first["nameToMedal"], first) >= 1.5
        taller = first["blockH"] > second["blockH"] * 1.5
        rows_air = first["medalToRows"] is None or first["medalToRows"] >= 4
        ok = aligned and inside and air_a and air_n and taller and rows_air and not m["overflow"]
        print(f"podium {size}: ok={ok} avatar-step={rel(first['avatarGap'], first):.1f}% (2nd {rel(second['avatarGap'], second):.1f}%) "
              f"name-medal={rel(first['nameToMedal'], first):.1f}% medal-rows={first['medalToRows']:.0f}px aligned={aligned} inside={inside} top={first['top']:.0f} overflow={m['overflow']}")
        ctx.close()
    b.close()
print(f"errors {len(errors)}", errors[:3])
