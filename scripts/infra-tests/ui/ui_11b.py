"""UI check of Phase 11B: inventory without burned-in cosmetics, unequip on second click, neon-green outline
for the equipped one, and the default avatar (green circle with the initial) in Ranking and Comunidad.
Prints one line per fact; ui-11b.sh turns them into checks."""
import os

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"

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
    sec = lambda t: page.locator(f'section[aria-label="{t}"]')
    print("inventory banners=%d badges=%d avatars=%d" % (
        sec("ESTANDARTES").get_by_role("button").count(), sec("INSIGNIAS").get_by_role("button").count(), sec("AVATAR").get_by_role("button").count()))
    nicks = sec("APODOS").get_by_role("button")
    print("nicknames [" + ", ".join(nicks.nth(i).inner_text().strip() for i in range(nicks.count())) + "]")
    print("equipped-start", page.locator(".inv-equipped").count())
    page.screenshot(path=f"{OUT}/{TAG}-inventario-inicial.png", full_page=False)

    nick = nicks.first
    nick.scroll_into_view_if_needed()
    nick.click()
    page.wait_for_timeout(400)
    print("nick-equipped pressed=%s outline=%d checks=%d" % (nick.get_attribute("aria-pressed"), page.locator(".inv-equipped").count(), page.get_by_alt_text("Seleccionado").count()))
    print("outline-css", page.evaluate("getComputedStyle(document.querySelector('.inv-equipped')).boxShadow").split(")")[0] + ")")
    page.screenshot(path=f"{OUT}/{TAG}-apodo-equipado.png")
    nick.click()
    page.wait_for_timeout(300)
    print("nick-unequipped pressed=%s outline=%d" % (nick.get_attribute("aria-pressed"), page.locator(".inv-equipped").count()))

    page.goto(BASE + "/ranking", wait_until="networkidle")
    page.wait_for_timeout(1200)
    av = page.get_by_role("img", name="Avatar de KREIGHNER").first
    print("ranking-avatar", av.inner_text().strip(), "bg", page.evaluate("(e) => getComputedStyle(e).backgroundColor", av.element_handle()))
    page.screenshot(path=f"{OUT}/{TAG}-ranking.png")

    page.goto(BASE + "/comunidad", wait_until="networkidle")
    page.wait_for_timeout(1200)
    avs = page.get_by_role("img", name=__import__("re").compile("^Avatar de"))
    n = avs.count()
    bad = [i for i in range(n) if not avs.nth(i).inner_text().strip()]
    print("community-avatars", "all-initial" if n and not bad else f"bad {bad} of {n}", n)
    page.screenshot(path=f"{OUT}/{TAG}-comunidad.png")
    print("errors", len(errors))
    browser.close()
