"""Phase 35 check: the landing's "Resumen de amenazas" shows the inaugural post: phrase + link to /documentation on the left and
a wide canvas stage (camera flying down a curved tunnel through five nodes into the panther's mouth) on the right.
card: tall card narrower than the section (side margins >= 40 px), stage inside it, no horizontal overflow, "VER TODO" there.
walk: starts black, plays (pixels lit), the five nodes are passed in order (data-passed 1..5), a flash near the impact, and the
      canvas is pure black at the end and 4 s later. reduced: with prefers-reduced-motion the scene is drawn once (never black)."""
import os
import time
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
errors = []
LIT = """() => { const c = document.querySelector('[data-testid="panther-canvas"]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let sum = 0, max = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i+1] + d[i+2]; sum += v; if (v > max) max = v; } return {sum, max, w: c.width, h: c.height}; }"""
ST = """() => { const c = document.querySelector('[data-testid="panther-canvas"]'); return {phase: c.dataset.phase, passed: Number(c.dataset.passed)}; }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/", wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="panther-canvas"]')
    sec = page.locator("#threat-intel")
    sec.scroll_into_view_if_needed()
    card, stage = page.locator('[data-testid="inaugural-post"]'), page.locator('[data-testid="inaugural-stage"]')
    box, sbox, zone = card.bounding_box(), sec.bounding_box(), stage.bounding_box()
    over = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
    margin = min(box["x"] - sbox["x"], sbox["x"] + sbox["width"] - (box["x"] + box["width"]))
    ok = bool(box["height"] > 300 and margin >= 40 and not over and zone["x"] >= box["x"] and zone["x"] + zone["width"] <= box["x"] + box["width"]
              and zone["y"] >= box["y"] and zone["y"] + zone["height"] <= box["y"] + box["height"] and zone["width"] >= 600
              and page.get_by_role("link", name="VER TODO").count() == 1
              and page.get_by_role("link", name="Conocer la plataforma").get_attribute("href") == "/documentation"
              and "da inicio" in card.inner_text())
    print(f"card: ok={ok} card={round(box['width'])}x{round(box['height'])} stage={round(zone['width'])}x{round(zone['height'])} side_margin={round(margin)}")
    clip = {"x": box["x"] - 20, "y": box["y"] - 20, "width": box["width"] + 40, "height": box["height"] + 40}
    seq, started, mid_lit, shots, flash_max, t = [], None, 0, set(), 0, 0
    first = page.evaluate(LIT)
    for i in range(0, 200):  # up to 20 s, every 100 ms
        s = page.evaluate(ST)
        if s["phase"] == "play" and started is None:
            started = time.monotonic()
        if not seq or seq[-1] != s["passed"]:
            seq.append(s["passed"])
        if started is not None and s["phase"] == "play":
            el = time.monotonic() - started
            for name, at in (("1-start", 1.0), ("2-nodes", 3.2), ("3-mid", 5.0), ("4-approach", 6.4), ("5-mouth", 6.9), ("6-flash", 7.15)):
                if el >= at and name not in shots:
                    shots.add(name)
                    page.screenshot(path=f"/out/stage-{name}.png", clip=clip)
            if el >= 5.0:
                mid_lit = max(mid_lit, page.evaluate(LIT)["max"])
        if started is not None and s["phase"] == "rest":
            break
        page.wait_for_timeout(100)
    end = page.evaluate(LIT)
    page.wait_for_timeout(4000)
    later = page.evaluate(LIT)
    page.screenshot(path="/out/stage-7-black.png", clip=clip)
    ok = first["sum"] == 0 and mid_lit > 300 and seq[:6] == [0, 1, 2, 3, 4, 5] and end["sum"] == 0 and later["sum"] == 0 and len(shots) == 6
    # the loop: the next play must start 20 s (±1.5 s) after the first one
    second = None
    while second is None and time.monotonic() - started < 26:
        if page.evaluate(ST)["phase"] == "play":
            second = time.monotonic() - started
        else:
            page.wait_for_timeout(100)
    period_ok = second is not None and 18.5 <= second <= 21.5
    print(f"loop: ok={period_ok} second_play_after={second and round(second, 1)}s")
    print(f"walk: ok={ok} start_black={first['sum'] == 0} passed_seq={seq} max_pixel={mid_lit} end_black={end['sum'] == 0} 4s_later_black={later['sum'] == 0} shots={len(shots)}")

    ctx2 = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES", reduced_motion="reduce")
    pg = ctx2.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(BASE + "/", wait_until="networkidle")
    pg.locator("#threat-intel").scroll_into_view_if_needed()
    pg.wait_for_timeout(1500)
    states = []
    for _ in range(6):
        states.append((pg.evaluate(ST)["phase"], pg.evaluate(LIT)["sum"] > 0))
        pg.wait_for_timeout(1000)
    pg.screenshot(path="/out/stage-reduced.png", clip=clip)
    ok = set(states) == {("still", True)}
    print(f"reduced: ok={ok} states={sorted(set(states))}")
print(f"errors {len(errors)}")
