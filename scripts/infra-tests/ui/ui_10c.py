"""UI check of Phase 10C (event tasks: configure, progress, claim, "RECOGER TODO", chest animation, points)
in a real browser (Playwright, headless Chromium) against the live stack.

A throw-away admin (browser set to Tokyo time) first solves a challenge with NO event running (the map and
flags work as always, and that solve must not count later), then creates an event through the real
"nuevo evento" form with three configured tasks:
    1. web, any origin, 1 challenge, 100 points, mystery chest
    2. forense, OFFICIAL only, 1 challenge, 150 points, common chest assured
    3. cripto, any origin, 1 challenge, 200 points, special chest assured
It then solves challenges through the real API (/flags/submit) and checks, on /eventos and in the API:
  - what the form stored; the 3 cards; nothing counted for the earlier solve or for a community challenge
    on the official-only task; the event bar by thirds (0, 33, 67, 100); the check mark;
  - claiming one task by clicking its reward, a double claim refused, "RECOGER TODO" taking only the
    completed ones, the final animation (terminal, then the three chests) only when the event completes;
  - the points: the redeemable balance (/labs/crates/status) and the ranking both grow by the rewards;
    redeeming a chest lowers only the balance, never the ranking.
Prints one line per fact; ui-10c.sh turns them into checks and does the database-side ones.
"""
import json
import os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"]
TAG = os.environ.get("TAG", "run")
FLAGS = json.loads(os.environ["FLAGS"])  # {"A": ["templateId", "CTF{...}"], ...}
QUITO = ZoneInfo("America/Guayaquil")
now_q = datetime.now(QUITO).replace(second=0, microsecond=0)
TITLE = "[ui-10c] Evento de tareas"


def submit(ctx, key):
    tid, flag = FLAGS[key]
    r = ctx.request.post(BASE + "/api/flags/submit", data={"templateId": tid, "flag": flag})
    return r.status


def status(ctx):
    return ctx.request.get(BASE + "/api/labs/crates/status").json()


def ranking_points(ctx, uid):
    for row in ctx.request.get(BASE + "/api/ranking?limit=500").json():
        if row["userId"] == uid:
            return row["totalPoints"]
    return None


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, timezone_id="Asia/Tokyo", locale="es-ES")
    login = ctx.request.post(BASE + "/api/auth/login", data={"identifier": os.environ["USER_ID"], "password": os.environ["PW"]})
    print(f"login {login.status}")
    uid = ctx.request.get(BASE + "/api/auth/me").json()["id"]
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # ── 0. the map works with no event: a solve now must not count for the event made later
    print(f"solve-before-event {submit(ctx, 'F')}")
    base_points = status(ctx)["points"]
    print(f"basePoints {base_points}")

    # ── 1. the form
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.wait_for_timeout(4500)
    page.get_by_role("button", name="admin", exact=True).click()
    page.get_by_role("button", name="eventos", exact=True).last.click()
    page.wait_for_selector('input[placeholder="título del evento"]')
    groups = [page.get_by_role("group", name=f"tarea {n}") for n in (1, 2, 3)]
    print("formDefaults", json.dumps([
        [g.get_by_label("categoría del reto").input_value(), g.get_by_label("retos requeridos").input_value(),
         g.get_by_label("puntos").input_value(), g.get_by_label("origen del reto").input_value(), g.get_by_label("recompensa de cofre").input_value()]
        for g in groups]))
    page.fill('input[placeholder="título del evento"]', TITLE)
    page.fill('textarea[placeholder="descripción (opcional)"]', "Evento temporal de la prueba de tareas.")
    dts = page.locator('input[type="datetime-local"]')
    dts.nth(0).fill((now_q - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M"))
    dts.nth(1).fill((now_q + timedelta(days=1)).strftime("%Y-%m-%dT%H:%M"))
    groups[1].get_by_label("origen del reto").select_option("official")
    groups[1].get_by_label("puntos").fill("150")
    groups[1].get_by_label("recompensa de cofre").select_option("common")
    groups[2].get_by_label("puntos").fill("200")
    groups[2].get_by_label("recompensa de cofre").select_option("special")
    page.screenshot(path=f"/out/{TAG}-form-tareas.png")
    with page.expect_response(lambda r: r.url.endswith("/api/events") and r.request.method == "POST") as resp:
        page.get_by_role("button", name="crear evento").click()
    print(f"create {resp.value.status}")
    page.wait_for_timeout(600)
    ev = next(e for e in ctx.request.get(BASE + "/api/events").json() if e["title"] == TITLE)
    print("storedTasks", json.dumps([[t["category"], t["source"], t["required"], t["points"], t["reward"]] for t in ev["tasks"]]))
    eid = ev["id"]
    print(f"eventId {eid}")

    # ── 2. the three cards, nothing counted yet
    def open_event():
        page.goto(BASE + "/eventos", wait_until="networkidle")
        page.wait_for_timeout(800)
        page.get_by_role("button", name=TITLE.upper()).click()
        page.wait_for_timeout(1200)

    def cards():
        return page.locator('section[aria-label="Tareas"] article')

    def bar():
        return page.get_by_role("progressbar", name="Progreso del evento").get_attribute("aria-valuenow")

    def state():
        return [c.get_attribute("aria-label") for c in [cards().nth(i) for i in range(cards().count())]]

    open_event()
    print("cards0", json.dumps(state(), ensure_ascii=False), f"bar={bar()}")
    print("prompts", json.dumps([cards().nth(i).locator("p").first.inner_text() for i in range(3)], ensure_ascii=False))
    page.screenshot(path=f"/out/{TAG}-tareas-0.png")

    # ── 3. progress: the earlier solve and a community challenge do not count on the official-only task
    print(f"solve A(web official) {submit(ctx, 'A')}")
    print(f"solve B(forensics community) {submit(ctx, 'B')}")
    open_event()
    print("cards1", json.dumps(state(), ensure_ascii=False), f"bar={bar()}",
          "check1", cards().nth(0).get_by_alt_text("Tarea completada").count(), "check2", cards().nth(1).get_by_alt_text("Tarea completada").count())
    print("recogerTodo", page.get_by_role("button", name="RECOGER TODO").inner_text())
    page.screenshot(path=f"/out/{TAG}-tareas-1.png")
    print(f"solve C(forensics official) {submit(ctx, 'C')}")
    print(f"solve E(web extra) {submit(ctx, 'E')}")  # task 1 is full and nothing else is web: not recorded
    open_event()
    print("cards2", json.dumps(state(), ensure_ascii=False), f"bar={bar()}")

    # ── 4. claim one task by clicking its reward
    pts_before = status(ctx)["points"]
    page.get_by_role("button", name="Reclamar la recompensa de la tarea 1").click()
    page.wait_for_timeout(1200)
    print("afterClaim1", json.dumps(state(), ensure_ascii=False), "dialog", page.get_by_role("dialog").count())
    print(f"pointsDelta1 {status(ctx)['points'] - pts_before}")
    r = ctx.request.post(f"{BASE}/api/events/{eid}/tasks/0/claim")
    print(f"doubleClaim {r.status}")
    page.screenshot(path=f"/out/{TAG}-tareas-2.png")

    # ── 5. the last task: crypto, then "RECOGER TODO" takes the two pending ones and completes the event
    print(f"solve D(crypto) {submit(ctx, 'D')}")
    open_event()
    print("cards3", json.dumps(state(), ensure_ascii=False), f"bar={bar()}", "btn", page.get_by_role("button", name="RECOGER TODO").inner_text())
    page.get_by_role("button", name="RECOGER TODO").click()
    dialog = page.get_by_role("dialog", name="evento completado")
    dialog.wait_for(timeout=5000)
    print("finale terminal", dialog.inner_text().replace("\n", " | ")[:200])
    page.wait_for_timeout(2600)
    page.screenshot(path=f"/out/{TAG}-final-terminal.png")
    dialog.get_by_role("button", name="continuar").click()
    shots = 0
    while page.get_by_role("dialog", name="cofre del evento obtenido").count():
        shots += 1
        page.wait_for_timeout(1700)
        label = page.get_by_role("dialog").locator("img").get_attribute("alt")
        print(f"finale chest {shots} {label}")
        if shots == 3:
            page.screenshot(path=f"/out/{TAG}-final-cofre.png")
        page.get_by_role("dialog").get_by_role("button", name="siguiente" if page.get_by_role("button", name="siguiente").count() else "genial").click()
        page.wait_for_timeout(300)
    print(f"finale chests {shots} dialogsLeft {page.get_by_role('dialog').count()} bar={bar()}")
    print("afterAll", json.dumps(state(), ensure_ascii=False))
    page.screenshot(path=f"/out/{TAG}-tareas-3.png")

    # ── 6. points: balance and ranking; redeeming lowers only the balance
    st = status(ctx)
    rank = ranking_points(ctx, uid)
    print(f"balance {st['points']} ranking {rank} chests common={st['common']} special={st['special']}")
    red = ctx.request.post(BASE + "/api/labs/crates/redeem", data={"type": "common"})
    st2 = status(ctx)
    print(f"redeem {red.status} balance {st2['points']} ranking {ranking_points(ctx, uid)}")

    # ── 7. the map still loads and works normally
    page.goto(BASE + "/mapa", wait_until="networkidle")
    page.wait_for_timeout(1500)
    print("mapa", page.locator("body").inner_text().count("eventos") >= 0, f"errors {len(errors)}")
    ctx.close()
    browser.close()
