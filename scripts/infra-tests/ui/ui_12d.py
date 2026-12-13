"""UI check of Phase 12D: the admin users tab (nickname, own row, switch, errors)."""
import os

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
MYID = os.environ["MYID"]

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": "e2e_ui12f", "password": os.environ["PW"]})
    print(f"login {r.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    main = page.get_by_role("main")
    main.get_by_role("button", name="usuarios", exact=True).click()
    page.get_by_text("e2e_ui12g@ops.range").wait_for(timeout=10000)
    print(
        "nickname-row=%s self-marker=%s"
        % ("yes" if main.get_by_text("e2e_ui12g", exact=True).count() else "no", "yes" if main.get_by_text("(tú)").count() else "no")
    )
    print("self-switch=%d" % main.get_by_role("button", name="desactivar e2e_ui12f").count())
    page.screenshot(path=f"{OUT}/{TAG}-usuarios.png")

    main.get_by_role("button", name="desactivar e2e_ui12g").click()
    main.get_by_role("button", name="activar e2e_ui12g", exact=True).wait_for(timeout=10000)
    print("toggled off=%s" % ("yes" if main.get_by_text("desactivado").count() else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-usuarios-desactivado.png")
    main.get_by_role("button", name="activar e2e_ui12g", exact=True).click()
    main.get_by_role("button", name="desactivar e2e_ui12g").wait_for(timeout=10000)
    print("toggled on=%s" % ("yes" if main.get_by_role("button", name="desactivar e2e_ui12g").count() else "no"))

    # the server refuses a self switch-off, whatever the interface does
    res = ctx.request.patch(f"{BASE}/api/admin/users/{MYID}/toggle-active")
    page.reload(wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    main = page.get_by_role("main")
    main.get_by_role("button", name="usuarios", exact=True).click()
    page.get_by_text("e2e_ui12g@ops.range").wait_for(timeout=10000)
    print("self api=%d active=%s" % (res.status, "yes" if main.get_by_text("(tú)").count() and not main.get_by_text("desactivado").count() else "no"))

    # load failure: the list request is cut, the error shows, and the retry brings the list back
    state = {"fail": True}
    def handler(route):
        if state["fail"]:
            route.fulfill(status=500, content_type="application/json", body='{"message":"Internal server error"}')
        else:
            route.continue_()
    page.route("**/api/admin/users", handler)
    main.get_by_role("button", name="actualizar").click()
    main.get_by_role("alert").wait_for(timeout=10000)
    shown = "internal server error" in main.get_by_role("alert").inner_text().lower()
    state["fail"] = False
    main.get_by_role("button", name="actualizar").click()
    page.get_by_text("e2e_ui12g@ops.range").wait_for(timeout=10000)
    print("load-error=%s retry=%s" % ("yes" if shown else "no", "yes" if main.get_by_role("alert").count() == 0 else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-usuarios-final.png")
    print(f"errors {len(errors)}")
    browser.close()
