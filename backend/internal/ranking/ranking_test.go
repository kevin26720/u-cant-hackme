package ranking

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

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
