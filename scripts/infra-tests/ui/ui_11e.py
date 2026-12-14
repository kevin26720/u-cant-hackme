"""UI check of Phase 11E: /ranking is the real monthly board with what each player wears.
A throw-away player with one solved challenge (100 points this month) and two obtained cosmetics:
  - with nothing worn their row has the green initial circle, no apodo, no estandarte and 100 real points;
  - they equip the apodo, the avatar and the estandarte in /recompensas and go to /ranking through the
    sidebar (no reload): their row and the podium show it at once; the board is ordered by points;
  - a reload keeps it (the server saved it); unequipping in /recompensas leaves the row clean again."""
import os
import re

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
OUT = "/out"
NAME = "E2E_UI11E"

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="es-ES")
    login = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print(f"login {login.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def my_row():
        rows = page.get_by_role("list", name="Top 10").get_by_role("listitem")
        for i in range(rows.count()):
            if rows.nth(i).get_by_text(NAME, exact=True).count():
                return rows.nth(i), i
        return None, -1

    def describe(tag):
        row, idx = my_row()
        if row is None:
            print(tag, "row-missing")
            return None, None
        return row, idx

    # ── clean
    page.goto(BASE + "/ranking", wait_until="networkidle")
    page.wait_for_timeout(1500)
    row, idx = describe("clean")
    pts = row.get_by_text(re.compile(r"^\d+ Pts$")).inner_text()
    initial = row.get_by_role("img", name=f"Avatar de {NAME}").inner_text().strip()
    print(f"clean row={NAME} points={pts.split()[0]} initial={initial} apodo={row.get_by_text('PANTERA').count()} banner={row.locator('img[src*=estandarte]').count()}")
    page.screenshot(path=f"{OUT}/{TAG}-ranking-limpio.png")

    # ── equip in /recompensas, go to /ranking through the sidebar
    page.get_by_role("button", name="recompensas", exact=False).first.click()
    page.wait_for_url("**/recompensas")
    page.wait_for_timeout(1500)
    sec = lambda t: page.locator(f'section[aria-label="{t}"]')
    for t in ("APODOS", "AVATAR", "ESTANDARTES"):
        b = sec(t).get_by_role("button").first
        b.scroll_into_view_if_needed()
        b.click()
        page.wait_for_timeout(500)
    page.get_by_role("button", name="ranking", exact=False).first.click()
    page.wait_for_url("**/ranking")
    page.wait_for_timeout(1500)
    row, idx = describe("equipped")
    print("equipped row apodo=%d banner=%d avatar=%d" % (
        row.get_by_text("PANTERA").count(), row.locator("img[src*=estandarte]").count(), row.locator('img[src*="avatar-1"]').count()))
    page.screenshot(path=f"{OUT}/{TAG}-ranking-equipado.png")

    # ── ordering, podium, TOP line
    vals = [int(re.match(r"(\d+)", t).group(1)) for t in page.get_by_role("list", name="Top 10").get_by_text(re.compile(r"^\d+ Pts$")).all_inner_texts()]
    print("ordered", "yes" if vals == sorted(vals, reverse=True) else f"no {vals}")
    pod = page.get_by_role("list", name="Podio")
    filled = pod.get_by_alt_text(re.compile("Medalla del puesto")).count()
    empties = pod.get_by_role("img", name=re.compile("vacío")).count()
    print("podium filled=%d empties-ok %s" % (min(filled, 1), "yes" if filled == 3 else "n/a"))
    tops = page.get_by_text(re.compile(r"^TOP \d MENSUAL$")).all_inner_texts()
    print("top-line", "yes" if tops == [f"TOP {i+1} MENSUAL" for i in range(len(tops))] and len(tops) <= 3 and tops else f"no {tops}")

    # ── reload
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1500)
    row, idx = describe("reload")
    print("after-reload apodo=%d banner=%d avatar=%d" % (
        row.get_by_text("PANTERA").count(), row.locator("img[src*=estandarte]").count(), row.locator('img[src*="avatar-1"]').count()))

    # ── unequip in /recompensas
    page.get_by_role("button", name="recompensas", exact=False).first.click()
    page.wait_for_url("**/recompensas")
    page.wait_for_timeout(1500)
    for t in ("APODOS", "AVATAR", "ESTANDARTES"):
        b = sec(t).get_by_role("button").first
        b.scroll_into_view_if_needed()
        b.click()
        page.wait_for_timeout(500)
    page.get_by_role("button", name="ranking", exact=False).first.click()
    page.wait_for_url("**/ranking")
    page.wait_for_timeout(1500)
    row, idx = describe("unequipped")
    print("unequipped row apodo=%d banner=%d initial=%s" % (
        row.get_by_text("PANTERA").count(), row.locator("img[src*=estandarte]").count(), row.get_by_role("img", name=f"Avatar de {NAME}").inner_text().strip()))
    print("errors", len(errors))
    browser.close()
