package promptinj

import (
	"context"
	"testing"

	"ctf-platform/backend/internal/testutil"
)

func TestLevelCompletionAwardsPointsOnce(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn)
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)

	done, err := s.CompleteCurrentLevel(ctx, user, 1, 3)
	if err != nil {
		t.Fatal(err)
	}
	// base 100 + (8 max attempts - 3 used) * 5 = 125
	if done.Awarded != 125 || !done.HasNextLevel || done.Progress.CurrentLevel != 2 {
		t.Fatalf("%+v progress=%+v", done, done.Progress)
	}
	again, _ := s.CompleteCurrentLevel(ctx, user, 1, 1)
	if again.Awarded != 0 {
		t.Fatalf("level can only award once, got %d", again.Awarded)
	}
	st := ToClientState(again.Progress)
	if st.Score != 125 || len(st.CompletedLevels) != 1 || st.TotalLevels != 3 {
		t.Fatalf("%+v", st)
	}
	last, _ := s.CompleteCurrentLevel(ctx, user, 3, 1)
	if last.HasNextLevel {
		t.Error("level 3 is the last one")
	}
	reset, _ := s.Reset(ctx, user)
	if reset.Score != 0 || reset.CurrentLevel != 1 || len(reset.CompletedLevels) != 0 {
		t.Fatalf("%+v", reset)
	}
}
