"""UI check of Phase 8G (hints and writeup) in a real browser (Playwright, headless Chromium).

Signed in as a throw-away player (created and deleted by ui-8g.sh). On /mapa it opens one download
challenge and checks, on screen:
  - "Pistas (0/N)", the button with the cost of the first hint, the writeup locked;
  - the confirmation states the points that would be left; after confirming, "Pistas (1/N)", the
    hint text visible and not cut off, and the reward card with the penalised points;
  - submitting the right flag credits the penalised points and unlocks the writeup, rendered as
    Markdown; nothing overflows the challenge view horizontally.
Expected numbers come from the API (GET /hints), not from this file. The flag comes from the
environment and is never printed. Prints one "key value" line per check; exits 1 on a page error.
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
OUT = "/out"
TITLE = os.environ["NODE_TITLE"]
KEY = os.environ["NODE_KEY"]
FLAG = os.environ["FLAG"]
log = []

# The challenge view scrolls vertically; it must never need a horizontal scroll, and every
# hint/writeup element must fit its box (innerText would ignore a CSS cut, so measure).
OVERFLOW_JS = """() => {
  const view = [...document.querySelectorAll('main div.overflow-y-auto')].find((d) => d.querySelector('section[aria-label="pistas"]'));
  if (!view) return { view: false };
  const cut = [...view.querySelectorAll('section li span, section p, [data-testid="markdown-view"] > *')]
    .filter((el) => !el.closest('pre'))
    .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > view.getBoundingClientRect().right + 1)
    .map((el) => el.textContent.slice(0, 40));
  return { view: true, scroll: view.scrollWidth, client: view.clientWidth, cut };
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 950})
    r = ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PLAYER_PASSWORD"]})
    log.append(f"login {r.status}")
    tpl = next(t for t in ctx.request.get(f"{BASE}/api/labs/templates").json() if t["key"] == KEY)
    tid = tpl["id"]
    log.append(f"public-template-has-hints {int('hints' in tpl or 'solution_md' in tpl)}")
    s0 = ctx.request.get(f"{BASE}/api/labs/templates/{tid}/hints").json()
    n, pts, after1 = s0["total"], s0["points"], s0["points_next"]
    log.append(f"hints-total {n}")

    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{BASE}/mapa")
    page.wait_for_timeout(6000)
    page.locator(f'main button[title="{TITLE}"], main button[title="{TITLE} — bloqueado"]').first.dispatch_event("click")
    page.wait_for_timeout(2500)
    m = re.search(r"Recompensa:\s*(\d+) ptos", page.locator("main").inner_text())
    log.append(f"panel-reward {m[1] if m else '?'} want {pts}")
    page.get_by_role("button", name=re.compile(r"^(Intentar|Continuar)$")).first.click()
    page.wait_for_timeout(3000)

    hints = page.locator('section[aria-label="pistas"]')
    log.append(f"hints-heading {int(hints.get_by_text(f'Pistas (0/{n})').is_visible())}")
    first = page.get_by_role("button", name=f"Ver pista 1 (−{pts - after1} pts)")
    log.append(f"first-button {int(first.is_visible())}")
    log.append(f"solution-locked {int(page.get_by_text('Resuelve el reto para ver la guía').is_visible())}")
    page.screenshot(path=f"{OUT}/8g-1-pistas-bloqueadas.png", full_page=True)

    first.click()
    dialog = page.get_by_role("alertdialog", name="confirmar pista")
    text = dialog.inner_text() if dialog.is_visible() else ""
    log.append(f"confirm-says-points {int(f'{after1} pts' in text and f'{pts} pts' in text)}")
    page.screenshot(path=f"{OUT}/8g-2-confirmacion.png", full_page=True)
    dialog.get_by_role("button", name="ver pista 1").click()
    page.wait_for_timeout(2000)
    log.append(f"hints-heading-after {int(hints.get_by_text(f'Pistas (1/{n})').is_visible())}")
    shown = hints.locator("li span.min-w-0").first
    log.append(f"hint-visible {int(shown.is_visible() and len(shown.inner_text().strip()) > 0)}")
    cards = page.locator("main").inner_text()
    m = re.search(r"recompensa\s*(\d+) pts", cards, re.I)
    log.append(f"reward-card {m[1] if m else '?'} want {after1}")
    ov = page.evaluate(OVERFLOW_JS)
    log.append(f"overflow-after-hint {json.dumps(ov)}")
    page.screenshot(path=f"{OUT}/8g-3-pista-revelada.png", full_page=True)

    page.get_by_placeholder("CTF{...}").fill(FLAG)
    page.get_by_role("button", name="verificar").click()
    page.wait_for_timeout(3000)
    m = re.search(r"\(\+(\d+) pts\)", page.locator("main").inner_text())
    log.append(f"credited {m[1] if m else '?'} want {after1}")
    page.get_by_role("button", name="ver guía").click()
    page.wait_for_timeout(2500)
    md = page.get_by_test_id("markdown-view")
    log.append(f"solution-shown {int(md.is_visible() and md.locator('[role=heading]').count() > 0)}")
    log.append(f"solution-raw-html {md.locator('img, script, a, iframe').count()}")
    ov = page.evaluate(OVERFLOW_JS)
    log.append(f"overflow-after-solution {json.dumps(ov)}")
    page.screenshot(path=f"{OUT}/8g-4-guia.png", full_page=True)
    md.screenshot(path=f"{OUT}/8g-5-guia-detalle.png")

    log.append(f"page-errors {len(errors)}")
    for e in errors:
        log.append(f"page-error {e}")
    b.close()

out = "\n".join(log)
print(out.replace(FLAG, "<flag>") if FLAG else out)
sys.exit(1 if errors else 0)
