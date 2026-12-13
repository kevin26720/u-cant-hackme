package labs

import (
	"context"
	"testing"

	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/testutil"
)

// Phase 11D: the redeemable balance of /recompensas is everything ever earned (challenges + event tasks,
// not only this month) minus what chests cost; opening a chest costs nothing; and none of it touches the
// ranking, which only reads earnings (see ranking.TestRankingIsMonthlyAndSeparateFromTheRedeemableBalance).
func TestRedeemableBalanceIsLifetimeEarningsMinusRedeemedChests(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	user := testutil.User(t, s.db, "user", true, 0)
	solve := func(points int, ago string) {
		tpl := testutil.Template(t, s.db, "easy", 15)
		var flag string
		if err := s.db.Get(&flag, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', $2) RETURNING id`, tpl, points); err != nil {
			t.Fatal(err)
		}
		if _, err := s.db.Exec(`INSERT INTO user_flags (user_id, flag_id, submitted_at) VALUES ($1, $2, now() - $3::interval)`, user, flag, ago); err != nil {
			t.Fatal(err)
		}
	}
	solve(4000, "90 days") // an old month still counts for the balance (it does not reset monthly)
	solve(2500, "0 seconds")
	if _, err := s.db.Exec(`INSERT INTO event_task_claims (event_id, user_id, task_idx, points, chest) VALUES (NULL, $1, 0, 500, 'common')`, user); err != nil {
		t.Fatal(err)
	}
	st, err := s.CrateStatus(ctx, user)
	if err != nil || st.Points != 7000 {
		t.Fatalf("balance = 4000 + 2500 + 500 = 7000, got %+v %v", st, err)
	}
	// Redeeming a special chest (5000) lowers the balance by its cost.
	if st, err = s.RedeemCrate(ctx, user, flags.ChestSpecial); err != nil || st.Points != 2000 {
		t.Fatalf("after redeeming: want 2000, got %+v %v", st, err)
	}
	// Opening a chest spends the chest, not points.
	if _, err = s.OpenCrate(ctx, user, flags.ChestSpecial); err != nil {
		t.Fatal(err)
	}
	if st, err = s.CrateStatus(ctx, user); err != nil || st.Points != 2000 {
		t.Fatalf("opening a chest must not change the balance, got %+v %v", st, err)
	}
	// Earning again raises it again.
	solve(100, "0 seconds")
	if st, _ = s.CrateStatus(ctx, user); st.Points != 2100 {
		t.Fatalf("want 2100, got %d", st.Points)
	}
}
