"""UI check of Phase 11A (chest opening animations in /recompensas) in a real browser against the live stack.

A throw-away player with 3 common and 2 special chests opens them from the real screen:
  - ABRIR on a common chest: the dialog "abriendo caja" (charge) then the reveal, no rays; counter -1;
  - ABRIR on a special chest: the longer charge with rings, then the reveal with the crown of rays;
  - a click during the charge skips to the reveal;
  - ABRIR TODOS plays the queue of the remaining common chests ("caja 1 de 2");
  - with "reduce motion" on (browser preference) the dialog opens straight on the reward, nothing animates.
Prints one line per fact; ui-11a.sh turns them into checks. When the platform has no locked extra challenge
left to give, the chest answers with a message and no animation: the lines then say so.
"""
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"


def shot(page, name):
    page.screenshot(path=f"{OUT}/{TAG}-{name}.png")


def counts(page):
    """The two chest counters, read from their aria-label ("N cajas acumuladas"): common first."""
    labels = page.locator('[aria-label$="cajas acumuladas"]')
    vals = [re.match(r"(\d+)", labels.nth(i).get_attribute("aria-label")).group(1) for i in range(labels.count())]
    return {"common": vals[0], "special": vals[1]}


def counts_line(page):
    c = counts(page)
    return f"common={c['common']} special={c['special']}"


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    login = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print(f"login {login.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    page.goto(BASE + "/recompensas", wait_until="networkidle")
    page.wait_for_timeout(1500)
    print("counts0", counts_line(page))
    shot(page, "recompensas-antes")

    abrir = page.get_by_role("button", name="ABRIR", exact=True)

    # ── common chest
    abrir.nth(0).click()
    page.wait_for_selector('[role="dialog"]')
    page.wait_for_timeout(1100)
    dlg = page.get_by_role("dialog")
    print("common-charge dialog=" + (dlg.get_attribute("aria-label") or ""), "line=" + str(page.get_by_text("descifrando caja").count()))
    shot(page, "comun-carga")
    page.wait_for_selector('[role="dialog"][aria-label^="nuevo reto extra"]', timeout=6000)
    page.wait_for_timeout(900)
    print("common-reveal yes", "rays=" + str(page.locator(".co-rays").count()))
    shot(page, "comun-revelado")
    page.get_by_role("button", name="genial").click()
    page.wait_for_timeout(500)
    print("common-closed counts", counts_line(page), "dialogs=" + str(page.get_by_role("dialog").count()))

    # ── special chest
    abrir.nth(1).click()
    page.wait_for_selector('[role="dialog"]')
    page.wait_for_timeout(1500)
    print("special-charge dialog=" + (page.get_by_role("dialog").get_attribute("aria-label") or ""), "rings=" + str(page.locator(".co-ring").count()))
    shot(page, "especial-carga")
    page.wait_for_selector('[role="dialog"][aria-label^="nuevo reto extra"]', timeout=8000)
    page.wait_for_timeout(1000)
    print("special-reveal yes", "rays=" + str(page.locator(".co-rays").count()))
    shot(page, "especial-revelado")
    page.get_by_role("button", name="genial").click()
    page.wait_for_timeout(500)
    print("special-closed counts", counts_line(page), "dialogs=" + str(page.get_by_role("dialog").count()))

    # ── a click skips the charge
    abrir.nth(1).click()
    page.wait_for_selector('[role="dialog"]')
    page.wait_for_timeout(400)
    page.get_by_role("dialog").click(position={"x": 30, "y": 30})
    page.wait_for_timeout(300)
    print("skip-click revealed=" + ("yes" if page.get_by_role("button", name="genial").count() else "no"))
    page.get_by_role("button", name="genial").click()
    page.wait_for_timeout(400)

    # ── open all: the queue is what is left (1 common chest after the skip test + ... see counts)
    left = int(counts(page)["common"])
    print("common-left", left)
    page.get_by_role("button", name="ABRIR TODOS").nth(0).click()
    page.wait_for_selector('[role="dialog"]')
    page.wait_for_timeout(300)
    first = page.get_by_text(re.compile(r"caja 1 de \d+")).first.inner_text() if page.get_by_text(re.compile(r"caja 1 de \d+")).count() else "none"
    print(f"open-all queue={left} first={first}")
    shot(page, "abrir-todos")
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    print("open-all-closed common=" + counts(page)["common"])

    # ── reduced motion: new context with the browser preference on
    ctx2 = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES", reduced_motion="reduce")
    ctx2.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    p2 = ctx2.new_page()
    p2.goto(BASE + "/recompensas", wait_until="networkidle")
    p2.wait_for_timeout(1200)
    p2.get_by_role("button", name="ABRIR", exact=True).nth(1).click()
    p2.wait_for_selector('[role="dialog"]')
    p2.wait_for_timeout(500)
    revealed = p2.get_by_role("button", name="genial").count() > 0
    charge = p2.get_by_text("rompiendo el cifrado").count()
    anims = p2.evaluate("""() => [...document.querySelectorAll('[role="dialog"] *')].filter(e => {
        const c = getComputedStyle(e); return c.display !== 'none' && c.animationName && c.animationName !== 'none'; }).length""")
    print(f"reduced dialog-revealed={'yes' if revealed else 'no'} charge={charge} animations={anims}")
    p2.screenshot(path=f"{OUT}/{TAG}-reducido.png")

    print("errors", len(errors))
    browser.close()
