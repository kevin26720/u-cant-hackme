"""UI check of Phase 10A (the "eventos" screen: proportion, no example data, Quito time) in a real browser
(Playwright, headless Chromium). Read-only; signs in as the account in USER_ID / PW; the events it looks at were inserted by ui-10a.sh.

For each size it opens /eventos twice, once with no events (STATE=empty) and once with the temporary
events present (STATE=events), and prints one line per page:
  - the gap between the bottom of the last day column and the bottom of <main> (px): only <main>'s own
    bottom padding (12 CSS px, 6 px under the 0.5 zoom) means the columns run down to the bottom edge, with no
    empty strip under the calendar; and whether the columns are tall (more than half the viewport);
  - horizontal overflow of the page and of <main>;
  - how many banners and side-list cards there are, and whether any example text is on screen;
  - the day marked as today (name and date) against the date in Quito, which the shell computes with
    zoneinfo America/Guayaquil (UTC-5);
  - page errors.
With events it also opens the first one (detail view) and reads the heading and the clock line.
Sizes as in ui_9c.py ("z50-*" = the owner's 50 % browser zoom).
"""
import os
import time
from datetime import datetime
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
STATE = os.environ.get("STATE", "empty")
SIZES = {
    "1920": ({"width": 1920, "height": 1080}, 1),
    "1366": ({"width": 1366, "height": 768}, 1),
    "1600": ({"width": 1600, "height": 900}, 1),
    "1440": ({"width": 1440, "height": 900}, 1),
    "1536": ({"width": 1536, "height": 864}, 1),
    "3440": ({"width": 3440, "height": 1440}, 1),
    "2560": ({"width": 2560, "height": 1440}, 1),
    "z50-1920": ({"width": 3840, "height": 2160}, 0.5),
    "z50-1366": ({"width": 2732, "height": 1536}, 0.5),
}
PICK = os.environ.get("SIZES", "1920,1366,z50-1920").split(",")
EXAMPLE = ["TITULO EVENTO", "Título evento", "DD-MM-AAAA", "inicio - fin", "nombre_reto"]
DAYS = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"]

MEASURE = """() => {
  const de = document.documentElement, m = document.querySelector('main');
  const cols = [...document.querySelectorAll('.grid-cols-7 > [aria-hidden="true"]')];
  const mb = m.getBoundingClientRect().bottom;
  const last = cols.length ? Math.max(...cols.map(c => c.getBoundingClientRect().bottom)) : -1;
  const today = document.querySelector('[aria-current="date"]');
  return {
    pageOverflow: de.scrollWidth > de.clientWidth + 1,
    mainOverflow: m.scrollWidth > m.clientWidth + 1,
    gapBelowColumns: Math.round(mb - last),
    columnHeight: cols.length ? Math.round(Math.min(...cols.map(c => c.getBoundingClientRect().height))) : 0,
    viewportH: innerHeight,
    banners: document.querySelectorAll('article').length,
    cards: [...document.querySelectorAll('main button[aria-pressed]')].length,
    text: document.body.innerText,
    today: today ? today.innerText.split('\\n').map(s => s.trim()).filter(Boolean) : null,
  };
}"""


# Rendered (on screen) font size of the texts that were too small: the computed size times every CSS zoom up the tree.
FONTS = """() => {
  const vis = (e) => { if (!e) return null; let z = 1; for (let n = e; n; n = n.parentElement) { const v = parseFloat(getComputedStyle(n).zoom || '1'); if (v) z *= v; } return Math.round(parseFloat(getComputedStyle(e).fontSize) * z * 10) / 10; };
  const hdr = document.querySelector('.grid-cols-7 [aria-current], .grid-cols-7 .sticky');
  const dateSpan = hdr ? hdr.querySelectorAll('span')[1] : null;
  const dayName = hdr ? hdr.querySelectorAll('span')[0] : null;
  const status = document.querySelector('.grid-cols-7 p[role="status"]');
  const listNote = [...document.querySelectorAll('main p')].find((p) => /sin eventos|cargando|sin conexión/.test(p.innerText));
  const card = document.querySelector('main button[aria-pressed]');
  const banner = document.querySelector('article p');
  return {day: vis(dayName), date: vis(dateSpan), empty: vis(status), listNote: vis(listNote), card: vis(card), banner: vis(banner)};
}"""


def quito_today():
    now = datetime.now(ZoneInfo("America/Guayaquil"))
    return DAYS[now.weekday()], now.strftime("%d-%m-%Y")


with sync_playwright() as p:
    browser = p.chromium.launch()
    for size in PICK:
        viewport, dsf = SIZES[size]
        ctx = browser.new_context(viewport=viewport, device_scale_factor=dsf)
        # /eventos asks the platform for the session (a visitor without one is sent to /login), so sign in first.
        login = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
        print(f"login {size} {login.status}")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/eventos", wait_until="networkidle")
        page.wait_for_timeout(1500)
        m = page.evaluate(MEASURE)
        example = [t for t in EXAMPLE if t in m["text"]]
        name, date = quito_today()
        marked = m["today"] == [name, date] if m["today"] else False
        page.screenshot(path=f"/out/{TAG}-{STATE}-{size}-eventos.png")
        print(f"fonts {size} {STATE} {page.evaluate(FONTS)}")
        print(
            f"page {size} {STATE} gapBelowColumns={m['gapBelowColumns']} columnsTall={m['columnHeight'] > m['viewportH'] * 0.5} pageOverflow={m['pageOverflow']} "
            f"mainOverflow={m['mainOverflow']} banners={m['banners']} cards={m['cards']} example={example} "
            f"today={m['today']} quito={[name, date]} todayOK={marked} errors {len(errors)}"
        )
        if STATE == "events" and m["cards"] > 1:
            page.locator("main button[aria-pressed]").nth(1).click()
            page.wait_for_timeout(2300)
            d = page.evaluate(
                "() => ({h1: document.querySelector('main h1').innerText, "
                "line: [...document.querySelectorAll('section[aria-label=\"Cuenta regresiva del evento\"] p')].map(p => p.innerText), "
                "tasks: document.body.innerText.includes('todavía no tiene tareas'), "
                "overflow: document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth + 1})"
            )
            page.screenshot(path=f"/out/{TAG}-{STATE}-{size}-detalle.png")
            print(f"detail {size} h1={d['h1']!r} clock={d['line']} noTasksMessage={d['tasks']} overflow={d['overflow']}")
            # The no-end event has 3 tasks: its detail, with the task cards, for the eye.
            page.locator("main button[aria-pressed]").nth(2).click()
            page.wait_for_timeout(2300)
            page.screenshot(path=f"/out/{TAG}-{STATE}-{size}-detalle-tareas.png")
        ctx.close()
    browser.close()
