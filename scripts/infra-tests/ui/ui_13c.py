"""UI check of Phase 13C: three roles (user / moderador / admin) and who may see the login reports."""
import os
import re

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
        st = ctx.request.post(BASE + "/api/auth/login", data={"identifier": user, "password": PW}).status
        assert st == 200, (user, st)
        return ctx, page

    def redirected(page):
        page.goto(BASE + "/admin/accesos")
        try:
            page.wait_for_url(re.compile(r"/mapa"), timeout=15000)
            return True
        except Exception:
            return False

    # player: no admin entry, no module, API 403
    ctx, page = session("e2e_ui15u")
    page.goto(BASE + "/mapa", wait_until="networkidle")
    entry = page.get_by_role("button", name="admin", exact=True).count()
    red = redirected(page)
    api = ctx.request.get(BASE + "/api/admin/access-reports").status
    api_users = ctx.request.get(BASE + "/api/admin/users").status
    print("player entry=%d redirected=%s reports-api=%s users-api=%s" % (entry, yn(red), api, api_users))
    ctx.close()

    # moderador: admin module yes, "reportes de acceso" no
    ctx, page = session("e2e_ui15m")
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    page.get_by_role("tab").first.wait_for(timeout=15000) if page.get_by_role("tab").count() else page.wait_for_timeout(2000)
    link = page.get_by_test_id("admin-access-link").count()
    page.screenshot(path=f"{OUT}/{TAG}-moderador-admin.png")
    api_users = ctx.request.get(BASE + "/api/admin/users").status
    api_aud = ctx.request.get(BASE + "/api/admin/audit?role=staff").status
    red = redirected(page)
    api = ctx.request.get(BASE + "/api/admin/access-reports").status
    api_patch = ctx.request.patch(BASE + "/api/admin/access-reports/00000000-0000-0000-0000-000000000000", data={"status": "resolved"}).status
    print("moderador module=yes link=%d users-api=%s audit-api=%s | reports redirected=%s api=%s patch=%s" % (link, api_users, api_aud, yn(red), api, api_patch))
    ctx.close()

    # admin: same module, plus the reports
    ctx, page = session("e2e_ui15a")
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    l = page.get_by_test_id("admin-access-link")
    l.wait_for(timeout=15000)
    page.screenshot(path=f"{OUT}/{TAG}-admin-admin.png")
    l.click()
    page.wait_for_url(re.compile(r"/admin/accesos"), timeout=15000)
    page.get_by_text("reportes de acceso", exact=False).first.wait_for(timeout=15000)
    page.screenshot(path=f"{OUT}/{TAG}-admin-reportes.png")
    api = ctx.request.get(BASE + "/api/admin/access-reports").status
    api_users = ctx.request.get(BASE + "/api/admin/users").status
    print("admin link=yes module=yes reports-api=%s users-api=%s" % (api, api_users))
    ctx.close()

    print("errors %d" % len(errors))
    browser.close()
