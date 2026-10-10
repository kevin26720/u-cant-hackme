package koth

import (
	"context"
	"testing"
	"time"

	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/testutil"
)

func setup(t *testing.T) (*Service, string, string, string) {
	t.Helper()
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "hard", 60)
	fs := flags.NewService(conn, nil)
	if _, err := fs.Create(ctx, tpl, "CTF{hill}", 10); err != nil {
		t.Fatal(err)
	}
	interval, points := 10, 5
	arena, err := s.CreateArena(ctx, CreateArenaRequest{Name: "A", TemplateID: &tpl, ScoreIntervalSeconds: &interval, PointsPerInterval: &points})
	if err != nil {
		t.Fatal(err)
	}
	return s, arena.ID, user, tpl
}

func TestNoPointsUntilFlagVerified(t *testing.T) {
	s, arena, user, _ := setup(t)
	ctx := context.Background()
	if _, err := s.Claim(ctx, arena, user); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`UPDATE koth_arenas SET controller_since = now() - interval '35 seconds' WHERE id = $1`, arena); err != nil {
		t.Fatal(err)
	}
	a, _ := s.arena(ctx, arena)
	if err := s.accrue(ctx, a); err != nil {
		t.Fatal(err)
	}
	lb, _ := s.Leaderboard(ctx, arena)
	if len(lb) != 0 {
		t.Fatalf("unverified controller must not score, got %+v", lb)
	}
	st, _ := s.MyStatus(ctx, arena, user)
	if !st.IsController || st.CanScore {
		t.Fatalf("status %+v", st)
	}
}

func TestScoringByWholeIntervals(t *testing.T) {
	s, arena, user, _ := setup(t)
	ctx := context.Background()
	if _, err := s.Claim(ctx, arena, user); err != nil {
		t.Fatal(err)
	}
	if _, err := s.VerifyFlag(ctx, arena, user, "CTF{wrong}"); err == nil {
		t.Fatal("wrong flag must be rejected")
	}
	if _, err := s.VerifyFlag(ctx, arena, user, "CTF{hill}"); err != nil {
		t.Fatal(err)
	}
	// 35s held with a 10s interval => 3 whole intervals => 15 points, 30s.
	if _, err := s.db.Exec(`UPDATE koth_arenas SET controller_since = now() - interval '35 seconds' WHERE id = $1`, arena); err != nil {
		t.Fatal(err)
	}
	a, _ := s.arena(ctx, arena)
	if err := s.accrue(ctx, a); err != nil {
		t.Fatal(err)
	}
	lb, err := s.Leaderboard(ctx, arena)
	if err != nil || len(lb) != 1 || lb[0].TotalPoints != 15 || lb[0].HoldSeconds != 30 {
		t.Fatalf("leaderboard %+v %v", lb, err)
	}
	// controller_since must advance by exactly the awarded time, keeping the 5s remainder.
	if time.Since(*a.ControllerSince) > 6*time.Second || time.Since(*a.ControllerSince) < 4*time.Second {
		t.Fatalf("controller_since not advanced correctly: %v ago", time.Since(*a.ControllerSince))
	}
}

func TestOnlyControllerCanHeartbeatOrRelease(t *testing.T) {
	s, arena, user, _ := setup(t)
	ctx := context.Background()
	other := testutil.User(t, s.db, "user", true, 0)
	if _, err := s.Claim(ctx, arena, user); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Heartbeat(ctx, arena, other); err == nil {
		t.Fatal("non-controller heartbeat must fail")
	}
	if _, err := s.Release(ctx, arena, other); err == nil {
		t.Fatal("non-controller release must fail")
	}
	if _, err := s.Release(ctx, arena, user); err != nil {
		t.Fatal(err)
	}
	a, _ := s.arena(ctx, arena)
	if a.CurrentControllerUserID != nil {
		t.Fatal("arena must be free after release")
	}
}
