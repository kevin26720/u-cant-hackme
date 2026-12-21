"""UI check of Phase 29 (/register quick access). Anonymous. At each desktop size it opens /register and checks that
the "ó" separator sits between the form and the providers, that Google and GitHub are on one row with the same width
and a gap, that the row stays inside the form column (no clipping) and that the page does not overflow horizontally;
and that /login still stacks its two buttons. Takes a screenshot of both."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
errors = []

MEASURE = """() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
  const g = document.querySelector('[data-testid="social-google"]'), h = document.querySelector('[data-testid="social-github"]');
  if (!g || !h) return null;
  const form = document.querySelector('form');
  const sep = [...document.querySelectorAll('span')].find(s => s.textContent.trim() === 'ó');
  const textFits = (el) => el.scrollWidth <= el.clientWidth + 1;
  return {g: r(g), h: r(h), form: r(form), sep: sep ? r(sep) : null, textFits: textFits(g) && textFits(h),
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          inkOut: [g, h].some(e => e.scrollWidth > e.clientWidth + 1)};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/register", wait_until="networkidle")
        page.wait_for_timeout(800)
        m = page.evaluate(MEASURE)
        page.screenshot(path=f"/out/{TAG}-{size}-register.png", full_page=True)
        ok = False
        if m:
            gw, hw = m["g"][2] - m["g"][0], m["h"][2] - m["h"][0]
            same_row = abs(m["g"][1] - m["h"][1]) < 1
            gap = m["h"][0] - m["g"][2]
            # the form (inputs) defines the column: the row must not be wider than it
            inside = m["g"][0] >= m["form"][0] - 1 and m["h"][2] <= m["form"][2] + 1
            below_form = m["g"][1] >= m["form"][3] - 1 and (m["sep"] is not None and m["form"][3] <= m["sep"][1] <= m["g"][1])
            ok = same_row and abs(gw - hw) <= 1 and gap > 8 and inside and below_form and not m["docOverflow"] and not m["inkOut"]
            print(f"register {size}: ok={ok} widths=({gw:.0f},{hw:.0f}) gap={gap:.0f} same_row={same_row} inside={inside} below_form={below_form} overflow={m['docOverflow']} clipped={m['inkOut']}")
        else:
            print(f"register {size}: ok=False (buttons not found)")
        # login: still two stacked buttons
        page.goto(BASE + "/login", wait_until="networkidle")
        page.wait_for_timeout(800)
        l = page.evaluate(MEASURE)
        page.screenshot(path=f"/out/{TAG}-{size}-login.png", full_page=True)
        lok = bool(l) and l["h"][1] > l["g"][3] - 1 and abs(l["g"][0] - l["h"][0]) < 1 and not l["docOverflow"]
        print(f"login {size}: ok={lok}")
        ctx.close()
    b.close()
print(f"errors {len(errors)}", errors[:3])
