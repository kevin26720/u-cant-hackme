"""Phase 38 check: /register has the terms checkbox right before "Crear cuenta". register WxH: the box exists unticked, sits between the last field and the
button, its label reads "Acepto los términos y condiciones de la plataforma", the link opens /documentation#terminos in a new tab and does not tick the
box; submitting the filled form WITHOUT the box shows the error, focuses the box and sends no request to /api/auth/register; ticking it clears the error;
the page does not overflow. notice: both /register and /login say that continuing with Google or GitHub accepts the terms; the buttons keep their links."""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440)}
errors, requests = [], []
with sync_playwright() as p:
    b = p.chromium.launch()
    for size, (w, h) in SIZES.items():
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: requests.append(r.url) if "/api/auth/register" in r.url else None)
        page.goto(BASE + "/register", wait_until="networkidle")
        page.fill("#email", "terminos.prueba@correo.com")
        page.fill("#nickname", "terminos_prueba")
        page.fill("#password", "Passw0rd-ok-123")
        page.fill("#confirmPassword", "Passw0rd-ok-123")
        box = page.locator("#terms")
        link = page.get_by_role("link", name="Leer los términos")
        label = page.locator('label[for="terms"]').inner_text()
        before = requests.copy()
        order = page.evaluate("""() => { const t = document.getElementById('terms'), b = document.querySelector('button[type=submit]'), c = document.getElementById('confirmPassword');
          return !!(c.compareDocumentPosition(t) & 4) && !!(t.compareDocumentPosition(b) & 4); }""")
        unticked = not box.is_checked()
        href, target = link.get_attribute("href"), link.get_attribute("target")
        link.evaluate("e => e.addEventListener('click', ev => ev.preventDefault())")  # keep this tab
        link.click()
        still = not box.is_checked()
        page.get_by_role("button", name="Crear cuenta").scroll_into_view_if_needed()
        page.get_by_role("button", name="Crear cuenta").click()
        page.wait_for_timeout(500)
        err = page.locator('[data-testid="terms-error"]')
        blocked = err.count() == 1 and err.is_visible() and page.evaluate("document.activeElement.id") == "terms" and requests == before
        page.screenshot(path=f"/out/register-{size}-error.png")
        box.check()
        cleared = page.locator('[data-testid="terms-error"]').count() == 0
        page.screenshot(path=f"/out/register-{size}-checked.png")
        over = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        ok = order and unticked and label == "Acepto los términos y condiciones de la plataforma" and href == "/documentation#terminos" and target == "_blank" and still and blocked and cleared and not over
        print(f"register {size}: ok={ok} order={order} link={href} target={target} link_keeps_unticked={still} blocked_with_error={blocked} error_cleared={cleared} overflow={over}")
    # federated notice
    res = []
    for path in ("/register", "/login"):
        pg = b.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES").new_page()
        pg.goto(BASE + path, wait_until="networkidle")
        n = pg.locator('[data-testid="social-terms-notice"]')
        a = n.locator("a")
        res.append(n.count() == 1 and "Al continuar con Google o GitHub aceptas los términos y condiciones de la plataforma." in n.inner_text()
                   and a.get_attribute("href") == "/documentation#terminos" and a.get_attribute("target") == "_blank"
                   and pg.locator('[data-testid="social-google"]').count() == 1 and pg.locator('[data-testid="social-github"]').count() == 1)
        pg.screenshot(path=f"/out/notice{path.replace('/', '-')}.png")
    print(f"notice: ok={all(res)} register={res[0]} login={res[1]}")
print(f"errors {len(errors)}")
