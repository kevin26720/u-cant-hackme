"""UI check of Phase 11C: the cosmetics a player wears are saved by the backend (GET /cosmetics/me,
PUT /cosmetics/me/equipped). It equips an apodo, an avatar and an estandarte on /recompensas, reloads,
opens a fresh browser session, unequips one with a second click and checks the refusals of the API."""
import os

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"


def server(ctx):
    d = ctx.request.get(BASE + "/api/cosmetics/me").json()
    return d, ",".join(sorted(d["equipped"]))


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    login = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print(f"login {login.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    d, eq = server(ctx)
    print("start owned=" + ",".join(d["owned"]) + " equipped=" + ("{}" if not d["equipped"] else eq))

    def open_rewards(pg):
        pg.goto(BASE + "/recompensas", wait_until="networkidle")
        pg.wait_for_timeout(1500)

    open_rewards(page)
    sec = lambda t: page.locator(f'section[aria-label="{t}"]')
    print("inventory banners=%d avatars=%d" % (sec("ESTANDARTES").get_by_role("button").count(), sec("AVATAR").get_by_role("button").count()))

    items = [sec("APODOS").get_by_role("button").first, sec("AVATAR").get_by_role("button").first, sec("ESTANDARTES").get_by_role("button").first]
    for it in items:
        it.scroll_into_view_if_needed()
        it.click()
        page.wait_for_timeout(500)
    page.wait_for_timeout(500)
    _, eq = server(ctx)
    print("equipped-ui", page.locator(".inv-equipped").count(), "server=" + eq)
    page.screenshot(path=f"{OUT}/{TAG}-equipado.png", full_page=True)

    open_rewards(page)
    pressed = page.locator('[aria-pressed="true"]')
    print("after-reload pressed=%d outline=%d" % (pressed.count(), page.locator(".inv-equipped").count()))

    ctx2 = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    ctx2.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print("new-session server=" + server(ctx2)[1])

    avatar = page.locator('section[aria-label="AVATAR"]').get_by_role("button").first
    avatar.scroll_into_view_if_needed()
    avatar.click()
    page.wait_for_timeout(700)
    print("unequip-avatar ui=%d server=%s" % (page.locator(".inv-equipped").count(), server(ctx)[1]))
    open_rewards(page)
    print("after-reload2 pressed=%d" % page.locator('[aria-pressed="true"]').count())

    put = lambda body: ctx.request.put(BASE + "/api/cosmetics/me/equipped", data=body).status
    print("not-owned", put({"category": "badge", "id": "bd-1"}))
    print("bad-id", put({"category": "avatar", "id": "av-999"}), "bad-category", put({"category": "hat", "id": None}))
    print("errors", len(errors))
    browser.close()
