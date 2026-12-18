"""UI check of Phase 21 (usability tutorials). Signed in as a fresh PLAYER, per size and module:
the tutorial opens by itself, fits the viewport, walks all steps, "no mostrar de nuevo" persists across a reload,
and the "?" button (visible, in the title row, no overflow) reopens it.
"""
import os
from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
SIZES = {"1366x768": (1366, 768), "1920x1080": (1920, 1080), "2560x1440": (2560, 1440), "3840x2160": (3840, 2160)}
PICK = os.environ.get("SIZES", ",".join(SIZES)).split(",")
ROUTES = {"/mapa": 4, "/eventos": 3, "/ranking": 4, "/foro": 3, "/recompensas": 3}
errors, bad = [], 0

with sync_playwright() as p:
    b = p.chromium.launch()
    for size in PICK:
        w, h = SIZES[size]
        ctx = b.new_context(viewport={"width": w, "height": h}, locale="es-ES")
        assert ctx.request.post(f"{BASE}/api/auth/login", data={"identifier": os.environ["PLAYER"], "password": os.environ["PW"]}).status == 200
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        for r, n in ROUTES.items():
            page.goto(BASE + r, wait_until="networkidle")
            page.wait_for_timeout(6000 if r == "/mapa" else 2500)
            modal = page.locator('[data-testid="tutorial-modal"]')
            opened = modal.count() == 1
            box = modal.bounding_box() if opened else None
            fits = bool(box) and box["x"] >= 0 and box["y"] >= 0 and box["x"] + box["width"] <= w and box["y"] + box["height"] <= h
            page.screenshot(path=f"/out/{TAG}-{size}-{r.strip('/')}-step1.png")
            total = page.locator('[data-testid="tutorial-progress"]').inner_text() if opened else ""
            steps_ok = total.endswith(f"/{n}")
            if opened:
                for _ in range(n - 2):
                    page.click('[data-testid="tutorial-next"]')
                page.screenshot(path=f"/out/{TAG}-{size}-{r.strip('/')}-last.png")
                page.click('text=no mostrar de nuevo')
            gone = modal.count() == 0
            page.reload(wait_until="networkidle")
            page.wait_for_timeout(2500)
            stays_gone = page.locator('[data-testid="tutorial-modal"]').count() == 0
            btn = page.locator('[data-testid="tutorial-open"]')
            bb = btn.bounding_box()
            btn_ok = bool(bb) and 18 <= bb["width"] <= 80 and bb["x"] + bb["width"] <= w
            btn.click()
            reopened = page.locator('[data-testid="tutorial-modal"]').count() == 1
            page.keyboard.press("Escape")
            overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
            ok = opened and fits and steps_ok and gone and stays_gone and btn_ok and reopened and not overflow
            bad += 0 if ok else 1
            print(f"{size} {r}: ok={ok} opened={opened} fits={fits} total={total} gone={gone} stays_gone={stays_gone} btn={bb and round(bb['width'])}px reopened={reopened} overflow={overflow}")
        ctx.close()
    print("errors", len(errors), errors[:3])
    print("FAILED" if bad else "ALL OK")
    b.close()
