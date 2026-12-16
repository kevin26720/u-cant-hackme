"""UI check of Phase 14: post-challenge survey (never together with the animations) and the admin Satisfacción tab."""
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]
TITLE = os.environ["NODE_TITLE"]
FLAG = os.environ["FLAG"]
KEY = os.environ["NODE_KEY"]
errors = []
yn = lambda b: "yes" if b else "no"

with sync_playwright() as p:
    browser = p.chromium.launch()

    def session(user, w=1440, h=950):
        ctx = browser.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        assert ctx.request.post(BASE + "/api/auth/login", data={"identifier": user, "password": PW}).status == 200
        return ctx, page

    def solve(page):
        """Opens the challenge and sends the flag. Returns True when the 'reto completado' dialog appeared."""
        page.goto(BASE + "/mapa")
        page.wait_for_timeout(6000)
        page.locator(f'main button[title="{TITLE}"], main button[title="{TITLE} — bloqueado"]').first.dispatch_event("click")
        page.wait_for_timeout(2500)
        page.get_by_role("button", name=re.compile(r"^(Intentar|Continuar)$")).first.click()
        page.wait_for_timeout(3000)
        page.get_by_placeholder("CTF{...}").fill(FLAG)
        page.get_by_role("button", name="verificar").click()
        dlg = page.get_by_role("dialog", name=re.compile("reto completado|cofre"))
        dlg.wait_for(timeout=15000)
        return True

    def close_celebration(page):
        """Walks the celebration (terminal -> chest) to its end, checking the survey never shows meanwhile."""
        overlapped = False
        for _ in range(6):
            dlg = page.get_by_role("dialog", name=re.compile("reto completado|cofre"))
            if not dlg.count():
                break
            overlapped = overlapped or page.get_by_test_id("survey-modal").count() > 0
            btn = dlg.get_by_role("button", name=re.compile("^(cerrar|continuar|genial)$"))
            btn.first.wait_for(timeout=15000)
            btn.first.click()
            page.wait_for_timeout(500)
        return overlapped

    # ---- intro banner -------------------------------------------------------------------------------------------
    ctx, page = session("e2e_ui17p")
    page.goto(BASE + "/mapa", wait_until="networkidle")
    banner = page.get_by_test_id("survey-intro")
    banner.wait_for(timeout=15000)
    page.screenshot(path=f"{OUT}/{TAG}-banner.png")
    shown = banner.is_visible()
    page.get_by_role("button", name="cerrar aviso").click()
    closed = banner.count() == 0
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(2500)
    print("banner shown=%s closed=%s after-reload=%s" % (yn(shown), yn(closed), yn(page.get_by_test_id("survey-intro").count() > 0)))

    # ---- the player who answers ---------------------------------------------------------------------------------
    celebration = solve(page)
    page.wait_for_timeout(1200)
    page.screenshot(path=f"{OUT}/{TAG}-celebracion.png")
    during = page.get_by_test_id("survey-modal").count() > 0
    overlapped = close_celebration(page)
    print("celebration=%s survey-during=%s" % (yn(celebration), yn(during or overlapped)))
    modal = page.get_by_test_id("survey-modal")
    modal.wait_for(timeout=15000)
    page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/{TAG}-encuesta.png")
    questions = all(modal.get_by_text(t, exact=False).count() for t in ("qué tanto te gustó", "comparado con su dificultad", "usaste pistas", "tiempo estimado", "sugerencia"))
    skip = modal.get_by_role("button", name="omitir encuesta").is_visible()
    print("survey after=yes questions=%s skip=%s" % (yn(questions), yn(skip)))
    send = modal.get_by_role("button", name="enviar")
    disabled = send.is_disabled()
    modal.get_by_role("radio", name=re.compile("4 de 5")).click()
    modal.get_by_role("radio", name="más difícil de lo indicado").click()
    modal.get_by_role("radio", name="algo útiles").click()
    modal.get_by_role("radio", name="más tiempo del estimado").click()
    modal.get_by_label(re.compile("sugerencia")).fill("Muy buen reto, la pista 2 fue clave.")
    page.screenshot(path=f"{OUT}/{TAG}-encuesta-llena.png")
    send.click()
    page.get_by_text("gracias por tu opinión").wait_for(timeout=10000)
    page.wait_for_timeout(2200)
    print("send-disabled=%s sent=%s" % (yn(disabled), yn(page.get_by_test_id("survey-modal").count() == 0)))
    tid = ctx.request.get(BASE + "/api/labs/templates").json()
    tid = next(t for t in tid if t["key"] == KEY)["id"]
    pend = ctx.request.get(BASE + f"/api/surveys/pending?template_id={tid}").json()
    print("api pending-after=%s" % str(pend["eligible"]).lower())
    ctx.close()

    # ---- the player who skips -----------------------------------------------------------------------------------
    ctx, page = session("e2e_ui17s")
    solve(page)
    close_celebration(page)
    modal = page.get_by_test_id("survey-modal")
    modal.wait_for(timeout=15000)
    modal.get_by_role("button", name="omitir encuesta").click()
    page.wait_for_timeout(1200)
    gone = page.get_by_test_id("survey-modal").count() == 0
    pend = ctx.request.get(BASE + f"/api/surveys/pending?template_id={tid}").json()
    print("skip stored=%s pending-after=%s" % (yn(gone), str(pend["eligible"]).lower()))
    ctx.close()

    # ---- moderador: no tab, API 403 -----------------------------------------------------------------------------
    ctx, page = session("e2e_ui17m")
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    page.get_by_role("button", name=re.compile("auditoría")).wait_for(timeout=15000)
    tab = page.get_by_role("button", name=re.compile("satisfacción")).count()
    api = ctx.request.get(BASE + "/api/admin/surveys").status
    page.screenshot(path=f"{OUT}/{TAG}-moderador-admin.png")
    print("moderador tab=%s api=%s" % (yn(tab), api))
    ctx.close()

    # ---- admin: the tab -----------------------------------------------------------------------------------------
    ctx, page = session("e2e_ui17a", 1600, 1100)
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.get_by_role("button", name="admin", exact=True).click()
    page.get_by_role("button", name=re.compile("satisfacción")).click()
    page.get_by_test_id("surveys-tab").wait_for(timeout=15000)
    page.get_by_test_id("kpi-answered").wait_for(timeout=15000)
    page.wait_for_timeout(800)
    kpis = all(page.get_by_test_id(t).count() for t in ("kpi-answered", "kpi-participation", "kpi-avg", "kpi-best", "kpi-worst"))
    charts = all(page.get_by_test_id(t).count() for t in ("chart-satisfaction", "chart-hints", "chart-difficulty", "chart-time", "surveys-comments"))
    answered = int(re.search(r"\d+", page.get_by_test_id("kpi-answered").inner_text())[0])
    page.screenshot(path=f"{OUT}/{TAG}-admin-satisfaccion.png", full_page=True)
    print("admin tab=yes kpis=%s charts=%s answered-ok=%s" % (yn(kpis), yn(charts), yn(answered >= 1)))
    page.get_by_label("reto oficial").select_option(tid)
    page.wait_for_timeout(1200)
    one = page.get_by_test_id("kpi-answered").inner_text()
    ok = re.search(r"\d+", one) is not None and page.get_by_test_id("surveys-comments").inner_text().find("Muy buen reto") >= 0
    page.screenshot(path=f"{OUT}/{TAG}-admin-satisfaccion-reto.png", full_page=True)
    print("admin filter=%s" % yn(ok))
    ctx.close()

    print("errors %d" % len(errors))
    browser.close()
