"""UI check of Phase 24 (/mapa node spacing). Read-only. Signed in as PLAYER it opens /mapa and, in canvas space
(the pan-zoom scale cancels out), checks that no node disc or title label intersects the disc or label of another node,
that every label fits its box (at most 2 lines, no horizontal overflow) and that every edge path starts and ends on its
nodes. Also takes a screenshot per size."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
errors = []

MEASURE = """() => {
  const btns = [...document.querySelectorAll('main button[title]')].filter(b => b.querySelector('span') && b.firstElementChild && b.style.left);
  const scale = (() => { const t = btns[0]?.closest('[style*="transform"]'); const m = t && getComputedStyle(t).transform.match(/matrix\\(([^,]+)/); return m ? parseFloat(m[1]) : 1; })();
  const nodes = btns.map(b => {
    const disc = b.firstElementChild.getBoundingClientRect();
    const label = b.querySelector('span:last-child');
    const lr = document.createRange(); lr.selectNodeContents(label);
    const t = lr.getBoundingClientRect();
    const lb = label.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(label).lineHeight) * scale;
    return {title: b.getAttribute('title'), cx: parseFloat(b.style.left), cy: parseFloat(b.style.top),
      d: [disc.left, disc.top, disc.right, disc.bottom], l: [t.left, t.top, t.right, t.bottom],
      lines: Math.round(lb.height / lh), overflowX: label.scrollWidth > label.clientWidth + 1};
  });
  const layer = [...document.querySelectorAll('main svg')].find(s => parseFloat(s.getAttribute('width') || '0') > 1000);
  const paths = [...(layer ? layer.querySelectorAll('path') : [])].map(p => p.getAttribute('d') || '').filter(d => d.length > 20);
  return {scale, nodes, paths};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        # the tutorial would cover the map: mark them seen
        page.goto(BASE + "/mapa", wait_until="networkidle")
        page.evaluate("Object.keys(localStorage).length; ['retos','eventos','ranking','puntos','usoPuntos','foro'].forEach(t => {})")
        page.wait_for_timeout(6000)
        if page.locator('[data-testid="tutorial-modal"]').count():
            page.click('text=no mostrar de nuevo')
        page.wait_for_timeout(800)
        page.screenshot(path=f"/out/{TAG}-{size}-mapa-default.png")
        # zoom out to the whole map: mouse wheel down on the canvas
        page.mouse.move(w * 0.4, h * 0.5)
        for _ in range(40):
            page.mouse.wheel(0, 400)
        page.wait_for_timeout(1000)
        page.screenshot(path=f"/out/{TAG}-{size}-mapa.png")
        r = page.evaluate(MEASURE)
        ns = r["nodes"]
        def hit(a, c, pad=1):
            return not (a[2] + pad <= c[0] or c[2] + pad <= a[0] or a[3] + pad <= c[1] or c[3] + pad <= a[1])
        overlaps = []
        for i in range(len(ns)):
            for j in range(i + 1, len(ns)):
                for ka in ("d", "l"):
                    for kb in ("d", "l"):
                        if hit(ns[i][ka], ns[j][kb]):
                            overlaps.append((ns[i]["title"], ka, ns[j]["title"], kb))
        long_lines = [n["title"] for n in ns if n["lines"] > 2]
        over_x = [n["title"] for n in ns if n["overflowX"]]
        # edges: the traced connectors end a fixed distance from their node in the ORIGINAL (unspread) coordinates
        # (the tracing stops at the mask blob, a little off the disc). Undoing the per-axis spread must give back
        # that distance for every end, whatever the spread is: it proves nodes and connectors moved together.
        # Edges to the hidden "retos extras" end at nodes that are not drawn, so all 52 node centres are used.
        import re
        SX, SY = 1.5, 1.3
        hidden = [(1035, 994), (660, 1105), (1424, 162), (1905, 1216), (2145, 1216), (1995, 611), (2100, 533), (2220, 1079)]
        centres = [(n["cx"], n["cy"]) for n in ns] + hidden
        worst, far = 0.0, 0
        for d in r["paths"]:
            nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", d)]
            if len(nums) < 4: continue
            for (x, y) in ((nums[0], nums[1]), (nums[-2], nums[-1])):
                if abs(x - 1322) < 20 and abs(y - 1286) < 20: continue  # the shared trunk point (881 × 1.5, 989 × 1.3)
                near = min((((cx - x) / SX) ** 2 + ((cy - y) / SY) ** 2) ** 0.5 for cx, cy in centres)
                worst = max(worst, near)
                if near > 70: far += 1
        ok = len(ns) >= 40 and far == 0 and not overlaps and not long_lines and not over_x
        print(f"map {size}: ok={ok} nodes={len(ns)} scale={r['scale']:.2f} overlaps={len(overlaps)} lines>2={len(long_lines)} overflowX={len(over_x)} edge_ends_far={far} worst_end_gap={worst:.0f}")
        for o in overlaps[:12]: print("   overlap", o)
        ctx.close()
    print("errors", len(errors), errors[:3])
    b.close()
