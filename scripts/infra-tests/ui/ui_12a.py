"""UI check of Phase 12A: /comunidad with no burned-in data and real behaviour.
User a (e2e_ui12a) writes; user b (e2e_ui12b, admin) only visits the platform. a owns the TOP 1 badge and
equips it through the real endpoint when the script reaches that step."""
import os
import re
import struct
import zlib

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"


def png_bytes(w=8, h=8):
    raw = b"".join(b"\x00" + b"\x9b\xe8\x01" * w for _ in range(h))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def login(browser, who):
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    r = ctx.request.post(BASE + "/api/auth/login", data={"identifier": who, "password": os.environ["PW"]})
    return ctx, r.status


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx, status = login(browser, "e2e_ui12a")
    print(f"login {status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    page.goto(BASE + "/comunidad", wait_until="networkidle")
    page.wait_for_timeout(1500)
    print(
        "empty state=%d lorem=%d destacados=%d moderadores=%d sidebar-empty=%d"
        % (
            page.get_by_text("Aún no hay publicaciones. ¡Sé el primero", exact=False).count(),
            page.get_by_text(re.compile("lorem ipsum", re.I)).count(),
            page.get_by_role("heading", name="USUARIOS DESTACADOS").count(),
            page.get_by_role("heading", name="MODERADORES ACTIVOS").count(),
            page.get_by_text("Aún no hay publicaciones.", exact=True).count() + page.get_by_text("No hay moderadores conectados", exact=False).count(),
        )
    )
    page.screenshot(path=f"{OUT}/{TAG}-comunidad-vacia.png")

    box = page.get_by_role("region", name="Crear publicación")
    area = box.get_by_label("¿Tienes algo que compartir?")
    print(
        "box publish=%d counter=%s maxlength=%s"
        % (box.get_by_role("button", name="PUBLICAR").count(), box.get_by_test_id("post-counter").inner_text(), area.get_attribute("maxlength"))
    )

    # image validations
    open("/tmp/a.gif", "wb").write(b"GIF89a\x01\x00\x01\x00\x00\x00\x00;")
    box.get_by_test_id("post-image-input").set_input_files("/tmp/a.gif")
    print("bad-type alert=" + box.get_by_role("alert").inner_text()[:20])
    open("/tmp/big.png", "wb").write(png_bytes() + b"\x00" * (2 * 1024 * 1024 + 10))
    box.get_by_test_id("post-image-input").set_input_files("/tmp/big.png")
    print("too-big alert=" + box.get_by_role("alert").inner_text()[:20])

    # publish with a valid picture
    open("/tmp/ok.png", "wb").write(png_bytes())
    area.fill("Mi primera publicación real desde la prueba de interfaz")
    box.get_by_test_id("post-image-input").set_input_files("/tmp/ok.png")
    box.get_by_role("button", name="PUBLICAR").click()
    page.get_by_text("Mi primera publicación real", exact=False).wait_for(timeout=15000)
    article = page.locator("article").first
    page.wait_for_timeout(800)
    loaded = article.locator("img[alt^='Imagen de la publicación']").evaluate("i => i.complete && i.naturalWidth > 0")
    print(
        "published posts=%d image-loaded=%s share=%d"
        % (page.locator("article").count(), "yes" if loaded else "no", article.get_by_role("button", name=re.compile("compartir", re.I)).count())
    )
    print(
        "no-badge badge=%d initial=%s"
        % (article.get_by_test_id("author-badge").count(), article.get_by_role("img", name="Avatar de e2e_ui12a").inner_text().strip())
    )
    page.screenshot(path=f"{OUT}/{TAG}-comunidad-publicado.png")

    side = page.get_by_role("complementary", name="Estado de la comunidad")
    print("destacados row=" + " ".join(l.strip() for l in side.get_by_role("region", name="USUARIOS DESTACADOS").get_by_role("listitem").first.inner_text().split("\n") if len(l.strip()) > 1))
    print("moderadores before=" + ("none" if side.get_by_role("region", name="MODERADORES ACTIVOS").get_by_role("listitem").count() == 0 else "some"))

    # reactions persist
    article.get_by_role("button", name=re.compile("Me hace gracia: 0")).click()
    page.wait_for_timeout(800)
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1000)
    article = page.locator("article").first
    pressed = article.get_by_role("button", name=re.compile("Me hace gracia")).get_attribute("aria-pressed")
    print("reaction laugh=1 after-reload=%d" % (1 if pressed == "true" else 0))

    # comment
    article.get_by_role("button", name=re.compile("Comentarios")).click()
    article.get_by_placeholder("Escribe un comentario…").fill("Un comentario real")
    article.get_by_role("button", name="ENVIAR").click()
    article.get_by_text("Un comentario real", exact=True).wait_for(timeout=10000)
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(800)
    article = page.locator("article").first
    n = article.get_by_role("button", name=re.compile(r"Comentarios \(\d+\)")).inner_text()
    print("comment count=1 after-reload=%s" % re.search(r"\((\d+)\)", n).group(1))

    # the admin visits the platform (heartbeat), a sees it
    ctxb, sb = login(browser, "e2e_ui12b")
    pb = ctxb.new_page()
    pb.goto(BASE + "/ranking", wait_until="networkidle")
    pb.wait_for_timeout(2500)
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1200)
    side = page.get_by_role("complementary", name="Estado de la comunidad")
    mods = side.get_by_role("region", name="MODERADORES ACTIVOS")
    names = [" ".join(l.strip() for l in t.split("\n") if len(l.strip()) > 1) for t in mods.get_by_role("listitem").all_inner_texts()]
    print("moderadores after=%s user-listed=%d" % (names[0] if names else "none", sum(1 for n_ in names if "e2e_ui12a" in n_)))
    page.screenshot(path=f"{OUT}/{TAG}-comunidad-moderadores.png")

    # the player wears the TOP 1 badge (owned from the start) through the real equip endpoint
    eq = ctx.request.put(BASE + "/api/cosmetics/me/equipped", data={"category": "badge", "id": "bd-1"})
    print(f"equip {eq.status}")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1000)
    print("equipped badge=%d" % page.locator("article").first.get_by_test_id("author-badge").count())
    page.screenshot(path=f"{OUT}/{TAG}-comunidad-insignia.png")
    print(f"errors {len(errors)}")
    browser.close()
