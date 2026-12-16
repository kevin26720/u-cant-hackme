"""UI check of Phase 13D: moderador restrictions and the reserved @uchm.com domain."""
import os

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]
errors = []
yn = lambda b: "yes" if b else "no"

with sync_playwright() as p:
    browser = p.chromium.launch()

    def session(user):
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        assert ctx.request.post(BASE + "/api/auth/login", data={"identifier": user, "password": PW}).status == 200
        return ctx, page

    def settings(page):
        page.goto(BASE + "/ajustes", wait_until="networkidle")
        page.get_by_text("código de recuperación").first.wait_for(timeout=15000)
        page.wait_for_timeout(1500)
        notices = page.get_by_test_id("password-managed").count() + page.get_by_test_id("linked-disabled").count() == 2
        form = page.get_by_role("button", name="cambiar contraseña").count()
        links = page.get_by_role("link", name="vincular").count()
        return notices, form, links

    # public registration with the reserved domain
    anon = browser.new_context()
    codes = []
    for em in ("falso-e2e@uchm.com", "FALSO-E2E@UCHM.COM"):
        codes.append(anon.request.post(BASE + "/api/auth/register", data={"email": em, "password": "E2e-Falso-Pass-1!", "nickname": "falso_e2e"}).status)
    anon.close()
    print("register uchm=%s UCHM=%s" % (codes[0], codes[1]))

    ctx, page = session("e2e_ui16m")
    notices, form, links = settings(page)
    page.screenshot(path=f"{OUT}/{TAG}-moderador-ajustes.png", full_page=True)
    pa = ctx.request.post(BASE + "/api/auth/password", data={"current_password": PW, "new_password": "Otra-Clave-9999!"}).status
    la = ctx.request.post(BASE + "/api/auth/social/link/start", data={"provider": "github"})
    print("moderador notices=%s form=%d links=%d password-api=%s link-api=%s" % (yn(notices), form, links, pa, la.status))
    ctx.close()

    for user, label in (("e2e_ui16a", "admin"), ("e2e_ui16u", "player")):
        ctx, page = session(user)
        notices, form, links = settings(page)
        page.screenshot(path=f"{OUT}/{TAG}-{label}-ajustes.png", full_page=True)
        print("%s notices=%s form=%d links=%d" % (label, yn(notices), form, links))
        ctx.close()

    print("errors %d" % len(errors))
    browser.close()
