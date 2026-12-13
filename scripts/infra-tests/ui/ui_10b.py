"""UI check of Phase 10B (creating an event from the admin panel and seeing it on /eventos) in a real
browser (Playwright, headless Chromium).

Signed in as a throw-away admin, with the browser set to Tokyo time on purpose (the admin is "in another
country"), it opens /mapa → admin → eventos, fills "nuevo evento" three times through the real form (a
running event with the radar banner, an upcoming one with the flag banner, and one with the default banner
and no end), and checks, in this order:
  1. the form: the picker offers the three banners, the classic one chosen;
  2. what the API stored: `starts_at` / `ends_at` are the Quito wall clock typed + 5 h in UTC, and `banner`;
  3. the admin's own list shows the dates in Quito time;
  4. /eventos: one banner per event, with the image of its banner, the dates of the label equal to what was
     typed (Quito time), the status ("bloqueado" for the upcoming one), the right column for each day, and
     the columns still run down to the bottom of the screen;
  5. the detail of the radar event: its hero uses the same banner, and the clock is real.
Prints one line per fact; ui-10b.sh turns them into checks.
"""
import json
import os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
UTC = ZoneInfo("UTC")
QUITO = ZoneInfo("America/Guayaquil")
now_q = datetime.now(QUITO).replace(second=0, microsecond=0)


def local(dt):  # a datetime-local value
    return dt.strftime("%Y-%m-%dT%H:%M")


def utc_iso(dt):  # what the API must hold: the Quito wall clock as an instant
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:00Z")


def label(dt):  # "DD-MM HH:MM" on the banners
    return dt.strftime("%d-%m %H:%M")


# Three events, in Quito wall-clock times.
live_start = (now_q - timedelta(days=1)).replace(hour=8, minute=0)
live_end = (now_q + timedelta(days=1)).replace(hour=20, minute=0)
soon_start = (now_q + timedelta(days=1)).replace(hour=9, minute=30)
soon_end = (now_q + timedelta(days=2)).replace(hour=17, minute=0)
noend_start = now_q - timedelta(hours=1)
EVENTS = [
    ("[ui-10b] Radar en curso", live_start, live_end, "radar"),
    ("[ui-10b] Bandera proxima", soon_start, soon_end, "bandera"),
    ("[ui-10b] Clasico sin fin", noend_start, None, "clasico"),
]

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, timezone_id="Asia/Tokyo", locale="es-ES")
    login = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print(f"login {login.status}")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    print("browserZone", page.evaluate("Intl.DateTimeFormat().resolvedOptions().timeZone"))

    # ── 1. the form
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.wait_for_timeout(4500)  # the map's splash
    page.get_by_role("button", name="admin", exact=True).click()
    page.get_by_role("button", name="eventos", exact=True).last.click()
    page.wait_for_selector('input[placeholder="título del evento"]')
    radios = page.locator('input[name="event-banner"]')
    print("picker", json.dumps({
        "values": [radios.nth(i).get_attribute("value") for i in range(radios.count())],
        "checked": page.locator('input[name="event-banner"]:checked').get_attribute("value"),
    }))
    page.screenshot(path=f"/out/{TAG}-form-vacio.png")

    for i, (title, start, end, banner) in enumerate(EVENTS):
        page.fill('input[placeholder="título del evento"]', title)
        page.fill('textarea[placeholder="descripción (opcional)"]', "Evento temporal de la prueba de interfaz.")
        dts = page.locator('input[type="datetime-local"]')
        dts.nth(0).fill(local(start))
        if end:
            dts.nth(1).fill(local(end))
        page.locator(f'input[name="event-banner"][value="{banner}"]').check(force=True) if banner != "clasico" else None
        if i == 0:
            page.screenshot(path=f"/out/{TAG}-form-lleno.png")
        with page.expect_response(lambda r: r.url.endswith("/api/events") and r.request.method == "POST") as resp:
            page.get_by_role("button", name="crear evento").click()
        print(f"create {i} {resp.value.status}")
        page.wait_for_timeout(600)
    after = page.locator('input[name="event-banner"]:checked').get_attribute("value")
    print(f"pickerAfterCreate {after}")
    page.screenshot(path=f"/out/{TAG}-form-lista.png")

    # ── 3. the admin's own list, in Quito time
    admin_list = page.locator("div.space-y-2").inner_text()
    print("adminListQuito", json.dumps([
        f"{start.strftime('%d-%m-%Y %H:%M')}" in admin_list for (_t, start, _e, _b) in EVENTS
    ]))

    # ── 2. what the platform stored
    stored = ctx.request.get(BASE + "/api/events").json()
    mine = {e["title"]: e for e in stored if e["title"].startswith("[ui-10b]")}
    for title, start, end, banner in EVENTS:
        e = mine.get(title, {})
        got_start = (e.get("starts_at") or "").replace(".000Z", "Z")
        got_end = (e.get("ends_at") or "")
        ok_start = datetime.fromisoformat(got_start.replace("Z", "+00:00")) == start.astimezone(UTC) if got_start else False
        ok_end = (datetime.fromisoformat(got_end.replace("Z", "+00:00")) == end.astimezone(UTC)) if (end and got_end) else (end is None and not got_end)
        print(f"stored {title!r} banner={e.get('banner')} expected={banner} startOK={ok_start} endOK={ok_end}")

    # ── 4. /eventos
    page.goto(BASE + "/eventos", wait_until="networkidle")
    page.wait_for_timeout(1500)
    arts = page.locator("article")
    print(f"calendar banners={arts.count()}")
    for title, start, end, banner in EVENTS:
        art = page.locator("article", has_text=title)
        src = art.locator("img").get_attribute("src") if art.count() else None
        text = art.inner_text().replace("\n", " | ") if art.count() else ""
        want_label = label(start) + (f" - {label(end)}" if end else "")
        print(f"banner {title!r} src={src} labelOK={want_label in text} text={text!r}")
    gap = page.evaluate("""() => {
      const cols = [...document.querySelectorAll('.grid-cols-7 > [aria-hidden="true"]')];
      const m = document.querySelector('main').getBoundingClientRect().bottom;
      return {gap: Math.round(m - Math.max(...cols.map(c => c.getBoundingClientRect().bottom))), tall: Math.min(...cols.map(c => c.getBoundingClientRect().height)) > innerHeight * 0.5,
              overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1}
    }""")
    print(f"calendar gap={gap['gap']} tall={gap['tall']} overflow={gap['overflow']}")
    # Columns: LUN=0 … DOM=6, from the Quito week. A banner starts where its event starts (or LUN if before).
    week_monday = (now_q - timedelta(days=now_q.weekday())).date()
    cols = page.evaluate("""() => [...document.querySelectorAll('article')].map(a => {
      const g = a.parentElement.style.gridColumn; return [a.getAttribute('aria-label'), g]; })""")
    print("columns", json.dumps(cols, ensure_ascii=False))
    expected = {}
    for title, start, end, banner in EVENTS:
        first = max((start.date() - week_monday).days, 0) + 1
        last = min(((end or start).date() - week_monday).days, 6) + 1
        expected[title] = f"{first} / span {last - first + 1}"
    got = {t: next((g for (lab, g) in cols if lab and lab.startswith(t)), None) for t in expected}
    print(f"columnsOK={got == expected} got={json.dumps(got, ensure_ascii=False)} expected={json.dumps(expected, ensure_ascii=False)}")
    page.screenshot(path=f"/out/{TAG}-calendario.png")

    # ── 5. the detail of the radar event
    page.get_by_role("button", name="[UI-10B] RADAR EN CURSO").click()
    page.wait_for_timeout(1500)
    hero = page.locator('section[aria-label="Cuenta regresiva del evento"]')
    print("detail", json.dumps({
        "heroSrc": hero.locator("img").get_attribute("src"),
        "clock": [t.strip() for t in hero.inner_text().split("\n") if t.strip()],
        "h1": page.locator("main h1").inner_text(),
    }, ensure_ascii=False))
    page.screenshot(path=f"/out/{TAG}-detalle.png")
    print(f"errors {len(errors)}")
    ctx.close()
    browser.close()
