"""UI check of Phase 8H (frontend) in a real browser (Playwright, headless Chromium), signed in as a player.

Read-only. On /mapa: every node's status is the player's real one (the open nodes are printed: for a new
player, the three roots); no hand-written counters; one card per branch (no "Injection" card) with a
full-width progress bar; a locked node explains how to open it; the selector and the search bar keep
their position between "oficiales" and "comunidad"; the community filter has category and difficulty;
the user menu is clickable on /mapa (it was covered by the main panel). Prints "key value" lines.
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
COVER = """(sel) => { const b = document.querySelector(sel); if (!b) return 'no-el';
  const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
  return b.contains(e) ? 'ok' : 'covered'; }"""
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1600, "height": 950})
    r = ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]})
    print("login", r.status)
    # What the backend says for this player (the map must show exactly this): open and solved tree nodes,
    # and solved/total per branch, from GET /labs/templates/unlocks and the tree (skilltree.json).
    import json
    tree = json.load(open("/tree.json"))["branches"]
    branch_of = {n["key"]: b for b, ns in tree.items() for n in ns}
    unl = {t["key"]: t for t in ctx.request.get(f"{BASE}/api/labs/templates/unlocks").json() if t["key"] in branch_of}
    print("api-open", sum(1 for t in unl.values() if t["unlocked"]))
    print("api-branches", " ".join(f"progreso en {b}={round(100 * sum(1 for n in ns if unl.get(n['key'], {}).get('solved')) / len(ns))}" for b, ns in [(b, tree[b]) for b in ("forense", "web", "cripto")]))
    page = ctx.new_page(); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(BASE + "/mapa"); page.wait_for_timeout(7000)
    page.screenshot(path="/out/1-mapa.png")
    st = page.evaluate("""() => { const bs = [...document.querySelectorAll('main button[title].absolute')];
      return { total: bs.length, locked: bs.filter(b => b.title.endsWith('— bloqueado')).length,
               open: bs.filter(b => !b.title.endsWith('— bloqueado')).map(b => b.title) }; }""")
    print("nodes", st["total"], "locked", st["locked"], "open", len(st["open"]), st["open"])
    print("progress-chips", page.evaluate(r"() => [...document.querySelectorAll('main span')].filter(s => /^\d+\/\d+$/.test(s.textContent.trim())).length"))
    print("branch-cards", page.evaluate("() => [...document.querySelectorAll('[role=progressbar]')].map(e => e.getAttribute('aria-label') + '=' + e.getAttribute('aria-valuenow')).join(' ')"))
    # header positions on both tabs
    pos = lambda: page.evaluate("""() => { const t = document.querySelector('[role=tablist]').getBoundingClientRect();
        const s = document.querySelector('main input[type=text]').getBoundingClientRect(); return [Math.round(t.x), Math.round(t.y), Math.round(s.x), Math.round(s.y)]; }""")
    a = pos()
    page.click("text=Metadatos de un documento"); page.wait_for_timeout(1500)
    page.screenshot(path="/out/2-panel-bloqueado.png")
    print("locked-panel-text", page.locator("text=o abre un cofre").first.inner_text() if page.locator("text=o abre un cofre").count() else "none")
    page.click("button[role=tab]:has-text('comunidad')"); page.wait_for_timeout(3000)
    c = pos()
    print("header-pos oficiales", a, "comunidad", c, "same" if a == c else "MOVED")
    page.screenshot(path="/out/3-comunidad.png")
    page.click("button:has-text('filtrar')"); page.wait_for_timeout(400)
    print("community-filter-groups", page.evaluate("() => [...document.querySelectorAll('main p')].filter(p => ['categoría','dificultad','estado'].includes(p.textContent.trim())).map(p => p.textContent.trim())"))
    page.screenshot(path="/out/4-comunidad-filtros.png")
    page.keyboard.press("Escape"); page.mouse.click(5, 900)
    page.click('button[aria-label="Menú de usuario"]'); page.wait_for_timeout(400)
    print("avatar-menu-on-mapa", page.evaluate(COVER, '[role="menu"] button'))
    page.screenshot(path="/out/5-menu.png")
    print("errors", len(errs), errs[:2])
