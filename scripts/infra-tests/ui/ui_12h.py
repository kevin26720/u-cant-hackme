"""UI check of Phase 12H: the sidebar typography is the same on every route, plus a read-only typography audit
of the content (nothing is asserted about the content: it only prints what each screen uses)."""
import json
import os
import re
from collections import Counter, defaultdict

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]

JS = r"""
() => {
  const fam = (cs) => {
    const first = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    return first.replace(/^_+/, '').replace(/_[0-9a-f]{5,8}$/i, '').replace(/_/g, ' ');
  };
  const RAIL = 'aside.w-\\[120px\\]';
  const regionOf = (el) => el.closest(RAIL) ? 'sidebar' : el.closest('header') ? 'header' : el.closest('main') ? 'main' : el.closest('[role=dialog]') ? 'modal' : 'other';
  const out = { sidebar: [], tally: {}, headings: [], others: [] };
  document.querySelectorAll(RAIL + ' button').forEach((b) => {
    const cs = getComputedStyle(b);
    out.sidebar.push([b.innerText.trim(), fam(cs), cs.fontSize, cs.fontWeight, cs.letterSpacing, cs.textTransform].join('|'));
  });
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.textContent.trim();
    if (!t || !n.parentElement) continue;
    const el = n.parentElement;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const key = regionOf(el) + '|' + fam(cs);
    out.tally[key] = (out.tally[key] || 0) + t.length;
    const reg = regionOf(el);
    if ((reg === 'main' || reg === 'header') && fam(cs) !== 'JetBrains Mono') {
      const cls = (el.className && el.className.baseVal === undefined ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 3).join('.');
      out.others.push([reg, fam(cs), el.tagName.toLowerCase() + (cls ? '.' + cls : ''), t.slice(0, 30), cs.fontSize, cs.fontWeight].join('|'));
    }
  }
  document.querySelectorAll('main h1, main h2, main h3').forEach((h) => {
    const cs = getComputedStyle(h);
    out.headings.push([h.innerText.trim().slice(0, 28), fam(cs), cs.fontWeight, cs.fontSize].join('|'));
  });
  return out;
}
"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": "e2e_ui12m", "password": PW})
    print(f"login {r.status}")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))

    def measure(name):
        page.wait_for_timeout(1500)
        page.locator("aside.w-\\[120px\\]").wait_for(timeout=15000)
        return name, page.evaluate(JS)

    results = []
    for name, path in [("eventos", "/eventos"), ("ranking", "/ranking"), ("comunidad", "/comunidad"), ("recompensas", "/recompensas"), ("ajustes", "/ajustes")]:
        page.goto(BASE + path, wait_until="networkidle")
        results.append(measure(name))
        if name == "eventos":
            page.screenshot(path=f"{OUT}/{TAG}-eventos.png", clip={"x": 0, "y": 0, "width": 480, "height": 720})
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.wait_for_timeout(2500)
    results.append(measure("mapa"))
    page.screenshot(path=f"{OUT}/{TAG}-mapa.png", clip={"x": 0, "y": 0, "width": 480, "height": 720})
    page.get_by_role("button", name="admin", exact=True).click()
    for tab in ["instancias", "auditoría", "usuarios", "soporte", "eventos", "retos", "subir reto"]:
        page.get_by_role("main").get_by_role("button", name=tab, exact=True).click()
        results.append(measure("admin/" + tab))

    # the sidebar: the same label rendered the same way on every route
    by_label = defaultdict(set)
    for _, res in results:
        for row in res["sidebar"]:
            label, rest = row.split("|", 1)
            by_label[label.lower()].add(rest)
    distinct = sum(len(v) for v in by_label.values())
    families = {rest.split("|")[0] for v in by_label.values() for rest in v}
    print("sidebar labels=%d variants=%d family=%s" % (len(by_label), distinct - len(by_label), ",".join(sorted(families))))
    print("sidebar style=%s" % sorted({rest for v in by_label.values() for rest in v})[0])

    # audit (read-only): characters of text per region and font, by screen
    print("--- audit")
    for name, res in results:
        regs = defaultdict(Counter)
        for k, v in res["tally"].items():
            reg, fam = k.split("|", 1)
            regs[reg][fam] += v
        parts = []
        for reg in ("header", "sidebar", "main", "modal", "other"):
            if regs.get(reg):
                parts.append(reg + "=" + "/".join("%s:%d" % (f, c) for f, c in regs[reg].most_common()))
        print(name + " :: " + " ; ".join(parts))
        heads = sorted({h.split("|", 1)[1] + "|" + h.split("|", 1)[0] for h in res["headings"]})
        print("   headings " + " ; ".join(heads))
        seen = set()
        for o in res["others"]:
            reg, fam, sel, txt, size, wt = o.split("|")
            if (reg, fam, sel) in seen or len(seen) >= 6:
                continue
            seen.add((reg, fam, sel))
            print("   non-JetBrains in %s: %s %s %s/%s '%s'" % (reg, fam, sel, size, wt, txt))
    print("errors %d" % len(errors))
    browser.close()
