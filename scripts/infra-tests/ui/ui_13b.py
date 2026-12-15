"""UI check of Phase 13B: recovery without e-mail, Settings security, login-problem reports, user deletion."""
import json
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]
NEW_PW = PW + "-nueva"
EMAIL = "e2e_ui14r@ops.range"
errors = []
yn = lambda b: "yes" if b else "no"


with sync_playwright() as p:
    browser = p.chromium.launch()

    def new(viewport=(1920, 1080)):
        ctx = browser.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale="es-ES")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        return ctx, page

    def login_api(ctx, user, pw):
        return ctx.request.post(BASE + "/api/auth/login", data={"identifier": user, "password": pw}).status

    # ---- 1. register through the UI: the recovery code comes first ------------------------------------------------
    ctx, page = new()
    page.goto(BASE + "/register", wait_until="networkidle")
    page.locator("#email").fill(EMAIL)
    page.locator("#nickname").fill("e2e_ui14r")
    page.locator("#password").fill(PW)
    page.locator("#confirmPassword").fill(PW)
    page.get_by_role("button", name="Ingresar").click()
    page.get_by_test_id("recovery-code").wait_for(timeout=20000)
    code1 = page.get_by_test_id("recovery-code").inner_text().strip()
    has_code = bool(re.fullmatch(r"[A-Z2-9]{4}(-[A-Z2-9]{4}){3}", code1))
    go = page.get_by_role("button", name="Continuar")
    gated = go.is_disabled() and "/register" in page.url
    page.screenshot(path=f"{OUT}/{TAG}-registro-codigo.png")
    page.get_by_role("checkbox").check()
    go.click()
    page.wait_for_url(re.compile(r"/mapa"), timeout=20000)
    print("register code=%s gated=%s continued=%s" % (yn(has_code), yn(gated), yn("/mapa" in page.url)))
    ctx.close()

    # ---- 2. forgot password ------------------------------------------------------------------------------------
    ctx, page = new()

    def forgot(email, code, pw):
        page.goto(BASE + "/forgot-password", wait_until="networkidle")
        page.locator("#email").fill(email)
        page.locator("#code").fill(code)
        page.locator("#new-password").fill(pw)
        page.locator("#confirm-password").fill(pw)
        page.get_by_role("button", name="Restablecer contraseña").click()

    forgot(EMAIL, "AAAA-BBBB-CCCC-DDDD", NEW_PW)
    page.get_by_test_id("reset-error").wait_for(timeout=15000)
    m1 = page.get_by_test_id("reset-error").inner_text()
    page.screenshot(path=f"{OUT}/{TAG}-olvide-error.png")
    forgot("nadie-e2e@ops.range", "AAAA-BBBB-CCCC-DDDD", NEW_PW)
    page.get_by_test_id("reset-error").wait_for(timeout=15000)
    m2 = page.get_by_test_id("reset-error").inner_text()
    print("forgot failures same=%s" % yn(m1 == m2 and "no son correctos" in m1))

    # the real code, typed the way a person would (lower case, spaces)
    forgot(EMAIL, code1.lower().replace("-", " "), NEW_PW)
    page.get_by_test_id("recovery-code").wait_for(timeout=20000)
    code2 = page.get_by_test_id("recovery-code").inner_text().strip()
    page.screenshot(path=f"{OUT}/{TAG}-olvide-codigo-nuevo.png")
    page.get_by_role("checkbox").check()
    page.get_by_role("button", name="Ir a iniciar sesión").click()
    page.wait_for_url(re.compile(r"/login"), timeout=15000)
    # sign-in checks in their own context: a session would make /forgot-password bounce to the map
    lctx = browser.new_context()
    new_ok = login_api(lctx, EMAIL, NEW_PW)
    old_bad = login_api(browser.new_context(), EMAIL, PW)
    lctx.close()
    print("reset new-code=%s login-new=%s login-old=%s" % (yn(code2 != code1 and bool(re.fullmatch(r"[A-Z2-9]{4}(-[A-Z2-9]{4}){3}", code2))), new_ok, old_bad))
    forgot(EMAIL, code1, "Otra-Clave-1234")
    page.get_by_test_id("reset-error").wait_for(timeout=15000)
    print("old code refused=%s" % yn("no son correctos" in page.get_by_test_id("reset-error").inner_text()))
    ctx.close()

    # ---- 3. Settings: change password, regenerate the code, link providers ----------------------------------------
    ctx, page = new()
    assert login_api(ctx, EMAIL, NEW_PW) == 200
    page.goto(BASE + "/ajustes", wait_until="networkidle")
    page.get_by_role("heading", name="cambiar contraseña").wait_for(timeout=15000)
    page.locator("#pw-current").fill("clave-equivocada-1")
    page.locator("#pw-new").fill("Tercera-Clave-9")
    page.locator("#pw-again").fill("Tercera-Clave-9")
    page.get_by_role("button", name="cambiar contraseña").click()
    page.get_by_text("La contraseña actual no es correcta").wait_for(timeout=15000)
    wrong_current = True
    page.locator("#pw-current").fill(NEW_PW)
    page.get_by_role("button", name="cambiar contraseña").click()
    page.get_by_text("contraseña actualizada").wait_for(timeout=20000)
    changed = ctx.request.get(BASE + "/api/auth/me").status == 200  # this browser stays signed in
    page.screenshot(path=f"{OUT}/{TAG}-ajustes-seguridad.png", full_page=True)
    page.locator("#code-password").fill("Tercera-Clave-9")
    page.get_by_role("button", name="generar un código nuevo").click()
    page.get_by_test_id("recovery-code").wait_for(timeout=20000)
    code3 = page.get_by_test_id("recovery-code").inner_text().strip()
    page.get_by_role("checkbox").check()
    page.get_by_role("button", name="Listo").click()
    print("settings change=%s wrong-current=%s regenerate=%s" % (yn(changed), yn(wrong_current), yn(code3 not in (code1, code2))))
    google = page.get_by_test_id("linked-google")
    link_mode = (google.get_by_role("link", name="vincular").get_attribute("href") == "/api/auth/google/start?link=1") if google.get_by_role("link").count() else google.inner_text().find("no disponible") >= 0
    print("settings link-mode=%s" % yn(link_mode))
    ctx.close()

    # ---- 4. "an account with your e-mail already exists" → support modal ------------------------------------------
    actx, apage = new()
    apage.goto(BASE + "/login?error=social_account_exists&provider=google&email=victima-e2e%40ops.range", wait_until="networkidle")
    notice = apage.get_by_test_id("account-exists-notice")
    notice.wait_for(timeout=15000)
    apage.screenshot(path=f"{OUT}/{TAG}-login-aviso.png")
    apage.get_by_test_id("account-exists-support").click()
    dlg = apage.get_by_role("dialog")
    dlg.wait_for(timeout=10000)
    modal = "¿No creaste tú una cuenta con este correo?" in dlg.inner_text() and apage.get_by_label("Correo de la cuenta").input_value() == "victima-e2e@ops.range"
    apage.get_by_label("Cuéntanos qué pasó").fill("Yo no creé esa cuenta; alguien más usó mi correo.")
    apage.get_by_label("Correo de contacto").fill("contacto-e2e@ops.range")
    apage.get_by_label("Teléfono de contacto").fill("+593 99 123 4567")
    apage.screenshot(path=f"{OUT}/{TAG}-modal-reporte.png")
    apage.get_by_role("button", name="Enviar a soporte").click()
    apage.get_by_text("Recibimos tu reporte").wait_for(timeout=15000)
    print("notice=%s modal=%s sent=yes" % (yn(notice.is_visible() and "victima-e2e@ops.range" in notice.inner_text()), yn(modal)))
    actx.close()

    # ---- 5. the private module ------------------------------------------------------------------------------------
    pctx, ppage = new()
    assert login_api(pctx, EMAIL, "Tercera-Clave-9") == 200
    ppage.goto(BASE + "/admin/accesos")
    try:
        ppage.wait_for_url(re.compile(r"/mapa"), timeout=15000)
        redirected = True
    except Exception:
        redirected = False
    api403 = pctx.request.get(BASE + "/api/admin/access-reports").status
    print("player redirected=%s api=%s" % (yn(redirected), api403))
    pctx.close()

    dctx, admin = new()
    assert login_api(dctx, "e2e_ui14a", PW) == 200
    admin.goto(BASE + "/mapa", wait_until="networkidle")
    admin.get_by_role("button", name="admin", exact=True).click()
    link = admin.get_by_test_id("admin-access-link")
    link.wait_for(timeout=15000)
    link.click()
    admin.wait_for_url(re.compile(r"/admin/accesos"), timeout=15000)
    card = admin.get_by_test_id("access-report").filter(has_text="victima-e2e@ops.range").first
    card.wait_for(timeout=15000)
    txt = card.inner_text()
    data_ok = all(s in txt for s in ["contacto-e2e@ops.range", "+593 99 123 4567", "Yo no creé esa cuenta", "google", "Pendiente"])
    admin.screenshot(path=f"{OUT}/{TAG}-admin-reportes.png")
    card.get_by_label("nota interna").fill("Contacté a la persona.")
    card.get_by_role("button", name="marcar resuelto").click()
    admin.wait_for_function(
        "![...document.querySelectorAll('[data-testid=access-report]')].some(e => e.innerText.includes('victima-e2e@ops.range'))",
        timeout=15000,
    )  # leaves the "pendiente" filter
    admin.get_by_role("tab", name="Resuelto").click()
    done = admin.get_by_test_id("access-report").filter(has_text="victima-e2e@ops.range").first
    done.wait_for(timeout=15000)
    resolved = "Resuelto" in done.inner_text() and "Contacté a la persona." in done.get_by_label("nota interna").input_value()
    admin.screenshot(path=f"{OUT}/{TAG}-admin-reportes-resuelto.png")
    print("admin link=yes report=yes data=%s resolved=%s" % (yn(data_ok), yn(resolved)))

    # ---- 6. delete a user from the users tab ----------------------------------------------------------------------
    admin.goto(BASE + "/mapa", wait_until="networkidle")
    admin.get_by_role("button", name="admin", exact=True).click()
    admin.get_by_role("button", name="usuarios").click()
    row_btn = admin.get_by_role("button", name="eliminar e2e_ui14v")
    row_btn.wait_for(timeout=15000)
    admin.screenshot(path=f"{OUT}/{TAG}-admin-usuarios.png")
    admin.once("dialog", lambda d: d.accept())
    row_btn.click()
    admin.wait_for_function(
        "![...document.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === 'eliminar e2e_ui14v')", timeout=15000
    )
    print("delete row-gone=yes")
    dctx.close()

    print("errors %d" % len(errors))
    for e in errors[:5]:
        print("  ERR", e[:200])
    browser.close()
