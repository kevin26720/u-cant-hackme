package ranking

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

// Phase 8G: the ranking sums the points awarded after the hint penalty; submissions from before 8G
// (points_awarded NULL) keep the flag's points.
func TestRankingUsesAwardedPoints(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	flag := func(points int) string {
		var id string
		tpl := testutil.Template(t, conn, "easy", 15)
		if err := conn.Get(&id, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', $2) RETURNING id`, tpl, points); err != nil {
			t.Fatal(err)
		}
		return id
	}
	// Large values put the user at the top of the shared test database's ranking.
	if _, err := conn.Exec(`INSERT INTO user_flags (user_id, flag_id, points_awarded) VALUES ($1, $2, 3000000)`, user, flag(10000000)); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, user, flag(50)); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	httpx.H(NewHandler(conn).get).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ranking?limit=500", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}
	var rows []Entry
	if err := json.Unmarshal(rec.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if r.UserID == user {
			if r.TotalPoints != 3000050 || r.SolvedCount != 2 {
				t.Fatalf("want 3000000 (penalised) + 50 (legacy) = 3000050 in 2 solves, got %+v", r)
			}
			return
		}
	}
	t.Fatal("user not in the ranking")
}

// Phase 10C: rewards collected from event tasks count for the ranking, even for a player whose only
// submission is small, and redeeming chests (user_chests.cost) never lowers the ranking.
func TestRankingCountsEventTaskPoints(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	var flagID string
	tpl := testutil.Template(t, conn, "easy", 15)
	if err := conn.Get(&flagID, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', 20000000) RETURNING id`, tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, user, flagID); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO event_task_claims (event_id, user_id, task_idx, points) VALUES (NULL, $1, 0, 300)`, user); err != nil {
		t.Fatal(err)
	}
	// Spending points on a chest changes the redeemable balance only.
	if _, err := conn.Exec(`INSERT INTO user_chests (user_id, template_id, kind, source, cost) VALUES ($1, NULL, 'common', 'redeem', 1000)`, user); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	httpx.H(NewHandler(conn).get).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ranking?limit=500", nil))
	var rows []Entry
	if err := json.Unmarshal(rec.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if r.UserID == user {
			if r.TotalPoints != 20000300 || r.SolvedCount != 1 {
				t.Fatalf("ranking row: %+v, want 20000300 points and 1 solved", r)
			}
			return
		}
	}
	t.Fatal("user missing from the ranking")
}

// Phase 11C: the ranking carries what each player wears (ids of the cosmetic catalog), null when nothing.
func TestRankingExposesEquippedCosmetics(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	var flagID string
	tpl := testutil.Template(t, conn, "easy", 15)
	if err := conn.Get(&flagID, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', 40000000) RETURNING id`, tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, user, flagID); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`INSERT INTO user_equipped_cosmetics (user_id, category, cosmetic_id) VALUES ($1, 'avatar', 'av-1'), ($1, 'nickname', 'nk-pantera')`, user); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	httpx.H(NewHandler(conn).get).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ranking?limit=500", nil))
	var rows []Entry
	if err := json.Unmarshal(rec.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if r.UserID == user {
			if r.Avatar == nil || *r.Avatar != "av-1" || r.Apodo == nil || *r.Apodo != "nk-pantera" || r.Banner != nil || r.Badge != nil {
				t.Fatalf("want avatar av-1 + apodo nk-pantera and nothing else, got %+v", r)
			}
			return
		}
	}
	t.Fatal("user not in the ranking")
}

func fetch(t *testing.T, conn *sqlx.DB, query string) (int, []Entry) {
	t.Helper()
	rec := httptest.NewRecorder()
	httpx.H(NewHandler(conn).get).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ranking?"+query, nil))
	var rows []Entry
	_ = json.Unmarshal(rec.Body.Bytes(), &rows)
	return rec.Code, rows
}

func find(rows []Entry, id string) *Entry {
	for i := range rows {
		if rows[i].UserID == id {
			return &rows[i]
		}
	}
	return nil
}

// Phase 11D: the ranking orders by what was earned THIS MONTH (Quito time) and reports the lifetime total
// beside it; both count challenges and event-task rewards, and neither is lowered by redeeming chests.
func TestRankingIsMonthlyAndSeparateFromTheRedeemableBalance(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	onlyOld := testutil.User(t, conn, "user", true, 0)
	solve := func(who string, points int, ago string) {
		tpl := testutil.Template(t, conn, "easy", 15)
		var flag string
		if err := conn.Get(&flag, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', $2) RETURNING id`, tpl, points); err != nil {
			t.Fatal(err)
		}
		if _, err := conn.Exec(`INSERT INTO user_flags (user_id, flag_id, submitted_at) VALUES ($1, $2, now() - $3::interval)`, who, flag, ago); err != nil {
			t.Fatal(err)
		}
	}
	claim := func(who string, idx, points int, ago string) {
		if _, err := conn.Exec(`INSERT INTO event_task_claims (event_id, user_id, task_idx, points, chest, claimed_at)
			VALUES (NULL, $1, $2, $3, 'common', now() - $4::interval)`, who, idx, points, ago); err != nil {
			t.Fatal(err)
		}
	}
	solve(user, 1000000, "90 days")   // two months ago: lifetime only
	solve(user, 2000000, "0 seconds") // this month
	claim(user, 0, 300000, "90 days") // an event reward of long ago: lifetime only
	claim(user, 1, 400000, "0 seconds")
	solve(onlyOld, 500000, "90 days")

	code, rows := fetch(t, conn, "limit=500")
	if code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	me := find(rows, user)
	if me == nil || me.MonthlyPoints != 2400000 || me.TotalPoints != 3700000 || me.SolvedCount != 2 {
		t.Fatalf("this month = 2000000 challenge + 400000 event, lifetime 3700000, got %+v", me)
	}
	if find(rows, onlyOld) != nil {
		t.Fatal("the monthly ranking must not list a player with no points this month")
	}

	// Redeeming chests lowers neither number (it only writes user_chests.cost, which the ranking never reads).
	if _, err := conn.Exec(`INSERT INTO user_chests (user_id, template_id, kind, source, cost) VALUES ($1, NULL, 'special', 'redeem', 5000)`, user); err != nil {
		t.Fatal(err)
	}
	_, rows = fetch(t, conn, "limit=500")
	if me = find(rows, user); me == nil || me.MonthlyPoints != 2400000 || me.TotalPoints != 3700000 {
		t.Fatalf("redeeming a chest must not change the ranking, got %+v", me)
	}

	// period=all: the lifetime ranking, which does list the player with only old points.
	_, rows = fetch(t, conn, "limit=500&period=all")
	if o := find(rows, onlyOld); o == nil || o.TotalPoints != 500000 || o.MonthlyPoints != 0 {
		t.Fatalf("period=all lists the lifetime ranking, got %+v", o)
	}

	if code, _ := fetch(t, conn, "period=week"); code != http.StatusBadRequest {
		t.Fatalf("an unknown period is a 400, got %d", code)
	}
}

// A player whose only points this month came from an event still ranks (the old query joined on solved
// flags only).
func TestRankingListsAPlayerWithOnlyEventPointsThisMonth(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 0)
	if _, err := conn.Exec(`INSERT INTO event_task_claims (event_id, user_id, task_idx, points, chest) VALUES (NULL, $1, 0, 150, 'common')`, user); err != nil {
		t.Fatal(err)
	}
	_, rows := fetch(t, conn, "limit=500")
	if me := find(rows, user); me == nil || me.MonthlyPoints != 150 || me.SolvedCount != 0 {
		t.Fatalf("an event-only player must rank, got %+v", me)
	}
}
