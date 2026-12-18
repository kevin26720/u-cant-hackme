"""UI check of Phase 13A: quick access (Google / GitHub) on /login and the mandatory nickname."""
import os
import re
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
PW = os.environ["PW"]
PHASE = os.environ.get("PHASE", "1")
errors = []


def cookie_names(ctx):
    return {c["name"] for c in ctx.cookies()}


with sync_playwright() as p:
    browser = p.chromium.launch()

    def new(viewport=(1920, 1080)):
        ctx = browser.new_context(viewport={"width": viewport[0], "height": viewport[1]}, locale="es-ES")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        return ctx, page

    def finish():
        print("errors %d" % len(errors))
        for e in errors[:5]:
            print("  ERR", e[:200])
        browser.close()

    if PHASE == "2":
        # phase 2: the account has no nickname any more but its session is still open (the case of an old
        # account that was signed in when nicknames became mandatory)
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES", storage_state=f"{OUT}/state.json")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/ajustes")
        try:
            page.wait_for_url(re.compile(r"/auth/nickname"), timeout=20000)
            redirected = True
        except Exception:
            redirected = False
        page.wait_for_selector("#nickname", timeout=10000)
        page.locator("#nickname").fill("e2e_ui13b_new")
        page.wait_for_function("document.querySelector('[data-testid=nickname-hint]').innerText.includes('Disponible')", timeout=8000)
        page.get_by_role("button", name="Continuar").click()
        page.wait_for_url(re.compile(r"/ajustes"), timeout=20000)  # back where it was heading
        print("open session: redirected=%s back=%s" % ("yes" if redirected else "no", "yes" if "/ajustes" in page.url else "no"))
        page.screenshot(path=f"{OUT}/{TAG}-forced.png")
        ctx.close()

        finish()
        raise SystemExit(0)

    # ---- 1. the buttons ---------------------------------------------------------------------------------------
    ctx, page = new()
    page.goto(BASE + "/login", wait_until="networkidle")
    page.wait_for_function("document.querySelector('[data-testid=social-google]')?.tagName === 'A'", timeout=10000)

    def kind(tid):
        el = page.get_by_test_id(tid)
        if el.evaluate("e => e.tagName") == "A":
            return "link"
        return "disabled" if el.is_disabled() else "button"

    print("buttons google=%s github=%s sso=%s" % (kind("social-google"), kind("social-github"), kind("social-sso")))
    page.screenshot(path=f"{OUT}/{TAG}-login.png")

    # ---- 2. clicking leaves for the provider (stubbed there) ------------------------------------------------------
    seen = {}

    # The start route answers 307 -> the provider. The 307 is read here (that is the URL the browser is sent to)
    # and replaced by a stub page: the test never contacts, nor signs in to, Google or GitHub.
    def hop(route):
        resp = route.fetch(max_redirects=0)
        m = re.search(r"/api/auth/(\w+)/start", route.request.url)
        seen[m.group(1)] = resp.headers.get("location", "")
        headers = {k: v for k, v in resp.headers.items() if k.lower() in ("set-cookie", "cache-control")}
        route.fulfill(status=200, headers=headers, content_type="text/html", body="<h1>provider stub</h1>")

    ctx.route(re.compile(r".*/api/auth/(google|github)/start.*"), hop)
    for name, host in (("google", "accounts.google.com"), ("github", "github.com")):
        page.goto(BASE + "/login", wait_until="networkidle")
        page.wait_for_function(f"document.querySelector('[data-testid=social-{name}]')?.tagName === 'A'", timeout=10000)
        page.get_by_test_id(f"social-{name}").click()
        page.wait_for_timeout(1200)
        u = urlparse(seen.get(name, ''))
        q = parse_qs(u.query)
        cb_ok = q.get("redirect_uri", [""])[0].endswith(f"/api/auth/{name}/callback")
        ok = (
            u.netloc == host and q.get("client_id", [""])[0] != "" and cb_ok and len(q.get("state", [""])[0]) > 20
            and "client_secret" not in q and (name != "google" or q.get("code_challenge_method") == ["S256"])
        )
        names = cookie_names(ctx)
        ok = ok and "ctf_oauth_state" in names and "ctf_at" not in names
        print(f"{name} redirect={'ok' if ok else 'BAD host=' + u.netloc + ' params=' + ','.join(sorted(q)) + ' cookies=' + ','.join(sorted(names))}")

    # ---- 3. a callback that is not ours / a refusal ---------------------------------------------------------------
    ctx.unroute_all()
    page.goto(BASE + "/api/auth/google/callback?code=abc&state=forged", wait_until="networkidle")
    page.wait_for_timeout(800)
    toast = page.locator("[data-sonner-toast]").first
    msg = toast.inner_text() if toast.count() else ""
    print("forged state: login error=%s session=%s" % (
        "yes" if "/login" in page.url and "caduc" in msg else "no", "yes" if "ctf_at" in cookie_names(ctx) else "no"))
    page.goto(BASE + "/api/auth/github/callback?error=access_denied&state=x", wait_until="networkidle")
    page.wait_for_timeout(800)
    msg = page.locator("[data-sonner-toast]").first.inner_text() if page.locator("[data-sonner-toast]").count() else ""
    print("cancelled message=%s" % ("yes" if "Cancelaste" in msg else "no"))
    ctx.close()

    # ---- 4. old account without a nickname: password login -> nickname step -------------------------------------------
    ctx, page = new()
    page.goto(BASE + "/login", wait_until="networkidle")
    page.get_by_label("Email o usuario").fill("e2e_ui13a")
    page.get_by_label("Contraseña").fill(PW)
    page.get_by_role("button", name=re.compile(r"^Ingresar$")).click()
    page.wait_for_url(re.compile(r"/auth/nickname"), timeout=15000)
    page.wait_for_selector("#nickname")
    print("legacy login: step=%s session=%s" % ("yes" if "/auth/nickname" in page.url else "no",
                                                 "yes" if ({"ctf_at", "ctf_rt"} & cookie_names(ctx)) else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-nickname.png")

    box = page.locator("#nickname")
    hint = page.get_by_test_id("nickname-hint")
    btn = page.get_by_role("button", name="Continuar")
    box.fill("ab"); box.blur()
    short = "al menos 3" in hint.inner_text() and btn.is_disabled()
    box.fill("admin"); box.blur()
    reserved = "reservado" in hint.inner_text() and btn.is_disabled()
    box.fill("E2E_UI13B")  # the other account's nickname, in another case
    page.wait_for_function("document.querySelector('[data-testid=nickname-hint]').innerText.includes('en uso')", timeout=8000)
    taken = btn.is_disabled()
    page.screenshot(path=f"{OUT}/{TAG}-nickname-taken.png")
    print("validation short=%s reserved=%s taken=%s" % ("yes" if short else "no", "yes" if reserved else "no", "yes" if taken else "no"))

    box.fill("e2e_ui13a_ok")
    page.wait_for_function("document.querySelector('[data-testid=nickname-hint]').innerText.includes('Disponible')", timeout=8000)
    btn.click()
    page.wait_for_url(re.compile(r"/mapa"), timeout=20000)
    me = ctx.request.get(BASE + "/api/auth/me")
    nick = me.json().get("nickname") if me.ok else None
    print("nickname saved: app=%s session=%s nickname=%s" % (
        "yes" if "/mapa" in page.url else "no", "yes" if "ctf_at" in cookie_names(ctx) else "no", "yes" if nick == "e2e_ui13a_ok" else "no"))
    page.screenshot(path=f"{OUT}/{TAG}-after.png")
    ctx.close()

    # ---- 5. phase 1 ends with a signed-in session of e2e_ui13b; the shell then removes its nickname --------------------
    if True:
        ctx, page = new()
        r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": "e2e_ui13b", "password": PW})
        print("session saved login=%d" % r.status)
        ctx.storage_state(path=f"{OUT}/state.json")
        ctx.close()

    print("errors %d" % len(errors))
    for e in errors[:5]:
        print("  ERR", e[:200])
    browser.close()
