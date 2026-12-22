"""UI check of Phase 37 (left rail scrolls on short windows). Throw-away player on /ajustes.
short: 1366x420 window: the rail's list has more content than room (scrollHeight > clientHeight), scrolls vertically, never sideways,
       every entry keeps its height, and after scrolling to the bottom the last entry (AJUSTES) is fully inside the rail's visible area.
tall:  1920x1080: no scrollbar needed (scrollHeight == clientHeight), the active entry is still marked and AJUSTES stays at the bottom."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
errors = []
JS = """() => {
  const nav = document.querySelector('nav[aria-label="Principal"]'); const aside = nav.closest('aside');
  const items = [...nav.querySelectorAll('button')]; const last = items[items.length - 1];
  const nr = nav.getBoundingClientRect(), lr = last.getBoundingClientRect();
  return {sh: nav.scrollHeight, ch: nav.clientHeight, sw: nav.scrollWidth, cw: nav.clientWidth, ox: getComputedStyle(nav).overflowX, oy: getComputedStyle(nav).overflowY,
          heights: items.map(b => Math.round(b.getBoundingClientRect().height)), lastInside: lr.top >= nr.top - 1 && lr.bottom <= nr.bottom + 1,
          lastText: last.textContent.trim(), n: items.length, active: nav.querySelector('[aria-current="page"]')?.textContent.trim(),
          asideH: aside.getBoundingClientRect().height, vh: window.innerHeight};
}"""
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, (w, h) in (("short", (1366, 420)), ("tall", (1920, 1080))):
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/ajustes", wait_until="networkidle")
        page.wait_for_timeout(1000)
        if page.locator('[data-testid="tutorial-modal"]').count():
            page.click("text=no mostrar de nuevo")
            page.wait_for_timeout(400)
        top = page.evaluate(JS)
        page.screenshot(path=f"/out/rail-{name}-top.png")
        page.evaluate("document.querySelector('nav[aria-label=\"Principal\"]').scrollTop = 99999")
        page.wait_for_timeout(200)
        bottom = page.evaluate(JS)
        page.screenshot(path=f"/out/rail-{name}-bottom.png")
        if name == "short":
            ok = (top["sh"] > top["ch"] and top["oy"] == "auto" and top["ox"] == "hidden" and top["sw"] <= top["cw"] + 1 and bottom["lastInside"]
                  and not top["lastInside"] and bottom["lastText"].lower() == "ajustes" and len(set(top["heights"])) == 1 and top["heights"][0] >= 55 and top["asideH"] <= top["vh"])
            print(f"rail short: ok={ok} scrollH={top['sh']} clientH={top['ch']} item_h={top['heights'][0]} last_before_scroll_visible={top['lastInside']} last_after={bottom['lastInside']} ({bottom['lastText']}) no_x_scroll={top['sw'] <= top['cw'] + 1}")
        else:
            ok = top["sh"] <= top["ch"] + 1 and top["lastInside"] and top["active"].lower() == "ajustes" and top["lastText"].lower() == "ajustes"
            print(f"rail tall: ok={ok} scrollH={top['sh']} clientH={top['ch']} active={top['active']} last={top['lastText']}")
print(f"errors {len(errors)}")
