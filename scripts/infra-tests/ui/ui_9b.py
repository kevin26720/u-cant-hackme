"""UI check of Phase 9B in a real browser (Playwright, headless Chromium), as a throw-away player.

The player (made by ui-9b.sh) has 5 community challenges of their own (one disabled by an admin), one
rejected and one failed review, and has solved the forensics root (so the map has lit branches).
Checks "mis retos" (button to the right of "subir reto", quota, states, the disabled notice, deleting
one), the upload form at 5/5, /ajustes and what "menos animaciones" changes on /mapa. Prints
"key value" lines; screenshots go to /out.
"""
import os
import time
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
MAP_WAIT = 7000  # splash (2.5 s floor) + images


def open_community(page):
    page.goto(BASE + "/mapa")
    page.wait_for_timeout(MAP_WAIT)
    page.click("button[role=tab]:has-text('comunidad')")
    page.wait_for_timeout(2500)


def motion_state(page):
    """Light pulses on the branches, visible blinking cursors, the branch card label typed or whole."""
    return page.evaluate("""() => ({
      lights: document.querySelectorAll('animateMotion').length,
      cursors: [...document.querySelectorAll('.term-cursor, .term-cursor-h')].filter(e => getComputedStyle(e).display !== 'none').length,
      attr: document.documentElement.hasAttribute('data-reduce-motion'),
    })""")


def running_animations(page):
    """Names of the CSS animations running now (spinners are functional and left out)."""
    return page.evaluate("""() => [...new Set(document.getAnimations()
      .filter(a => a.playState === 'running' && a.animationName && a.animationName !== 'spin')
      .map(a => a.animationName))].sort().join(',') || 'none'""")


def open_map_timed(page):
    """Loads /mapa and returns the seconds until the map mounts (the splash has a 2.5 s floor)."""
    t0 = time.time()
    page.goto(BASE + "/mapa")
    page.wait_for_selector("main button[title]", state="attached", timeout=30000)
    took = round(time.time() - t0, 1)
    page.wait_for_timeout(2500)
    return took


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1600, "height": 950})
    r = ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]})
    print("login", r.status)
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))

    # 1. "mis retos" next to "subir reto"
    open_community(page)
    up = page.locator("main button:has-text('subir reto')").bounding_box()
    mine = page.locator("main button:has-text('mis retos')").bounding_box()
    right = up and mine and mine["x"] > up["x"] + up["width"] - 1 and abs(mine["y"] - up["y"]) < 4
    print("mine-button-right-of-upload", "ok" if right else f"bad {up} {mine}")
    page.screenshot(path="/out/1-comunidad-botones.png")

    page.click("main button:has-text('mis retos')")
    page.wait_for_timeout(2500)
    print("quota", page.locator("[data-testid=my-challenges-quota]").inner_text())
    states = page.evaluate("() => [...document.querySelectorAll('[data-testid=my-challenge]')].map(e => e.dataset.state).sort().join(',')")
    print("states", states)
    print("disabled-notice", page.locator("[data-state=deshabilitado] >> text=reto deshabilitado por un admin").count())
    print("delete-buttons", page.locator("main button[aria-label^='borrar ']").count())
    page.screenshot(path="/out/2-mis-retos.png")

    # 2. upload form at 5/5: reason and the link to "mis retos"
    page.click("main button:has-text('subir reto')")
    page.wait_for_timeout(2000)
    print("upload-5of5-reason", page.locator("text=Tienes 5/5 retos subidos").count())
    print("upload-fields-disabled", page.locator("input[placeholder='nombre del reto']").is_disabled())
    page.screenshot(path="/out/3-subir-5de5.png")
    page.click("button:has-text('ver mis retos')")
    page.wait_for_timeout(2000)
    print("link-opens-mine", page.locator("[data-testid=my-challenges-quota]").count())

    # 3. delete the disabled one
    page.click("[data-state=deshabilitado] button[aria-label^='borrar ']")
    page.click("button:has-text('sí, borrar')")
    page.wait_for_timeout(2500)
    print("after-delete-quota", page.locator("[data-testid=my-challenges-quota]").inner_text())
    print("after-delete-rows", page.locator("[data-testid=my-challenge]").count())
    page.screenshot(path="/out/4-tras-borrar.png")

    # 4. motion on /mapa with the setting off (default)
    print("splash-off", open_map_timed(page))
    print("animations-off", running_animations(page))
    page.click("main button[title^='Cadena de custodia']")  # the solved root: its detail panel types
    page.wait_for_timeout(300)
    print("motion-off", motion_state(page))
    print("crate-goals", page.evaluate("() => [...document.querySelectorAll('[data-testid^=crate-goal-]')].map(e => e.textContent).join(' | ')"))
    page.screenshot(path="/out/5-mapa-normal.png")

    # 5. /ajustes from the sidebar, switch on
    page.click("aside button:has-text('ajustes')")
    page.wait_for_url("**/ajustes")
    page.wait_for_timeout(1500)
    sw = page.locator("[role=switch]")
    print("ajustes-switch-before", sw.get_attribute("aria-checked"))
    page.screenshot(path="/out/6-ajustes-apagado.png")
    sw.click()
    page.wait_for_timeout(1500)
    print("ajustes-switch-after", sw.get_attribute("aria-checked"))
    print("ajustes-attr", page.evaluate("() => document.documentElement.hasAttribute('data-reduce-motion')"))
    print("api-me-reduce-motion", ctx.request.get(f"{BASE}/api/auth/me").json().get("reduce_motion"))
    page.screenshot(path="/out/7-ajustes-encendido.png")

    # 6. /mapa with the setting on (a fresh load: the account value applies again)
    print("splash-on", open_map_timed(page))
    print("animations-on", running_animations(page))
    page.click("main button[title^='Cadena de custodia']")
    page.wait_for_timeout(300)
    print("motion-on", motion_state(page))
    page.screenshot(path="/out/8-mapa-menos-animaciones.png")

    # 7. back off, as the account was
    page.goto(BASE + "/ajustes")
    page.wait_for_timeout(1500)
    page.locator("[role=switch]").click()
    page.wait_for_timeout(1500)
    print("api-me-reduce-motion-reset", ctx.request.get(f"{BASE}/api/auth/me").json().get("reduce_motion"))
    print("errors", len(errs), errs[:2])
