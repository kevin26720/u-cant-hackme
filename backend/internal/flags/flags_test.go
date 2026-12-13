package flags

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func TestHashTrimsWhitespace(t *testing.T) {
	if Hash("  CTF{x}\n") != Hash("CTF{x}") {
		t.Fatal("hash must ignore surrounding whitespace")
	}
	if Hash("CTF{x}") == Hash("CTF{y}") {
		t.Fatal("different flags must hash differently")
	}
}

func TestSubmitFlow(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := s.Create(ctx, tpl, "CTF{ok}", 75); err != nil {
		t.Fatal(err)
	}
	status := func(err error) int {
		var he *httpx.Error
		if errors.As(err, &he) {
			return he.Status
		}
		return 0
	}

	_, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{wrong}"})
	if status(err) != http.StatusBadRequest {
		t.Fatalf("wrong flag: want 400, got %v", err)
	}
	res, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: " CTF{ok} "})
	if err != nil || res.Points != 75 {
		t.Fatalf("correct flag: %+v %v", res, err)
	}
	_, err = s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{ok}"})
	if status(err) != http.StatusBadRequest {
		t.Fatalf("duplicate: want 400, got %v", err)
	}
	p, err := s.Progress(ctx, user)
	if err != nil || p.TotalPoints != 75 || p.SolvedCount != 1 {
		t.Fatalf("progress %+v %v", p, err)
	}
	var n int
	if err := conn.Get(&n, `SELECT COUNT(*) FROM bitacora_entries WHERE user_id = $1 AND entry_type = 'flag_captured'`, user); err != nil || n != 1 {
		t.Fatalf("bitácora auto-log count=%d err=%v", n, err)
	}
}

// Phase 8E: a template has one flag. A second one would be another valid answer with its own points.
func TestCreateAllowsOneFlagPerTemplate(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	status := func(err error) int {
		var he *httpx.Error
		if errors.As(err, &he) {
			return he.Status
		}
		return 0
	}

	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := s.Create(ctx, tpl, "CTF{first}", 100); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, tpl, "CTF{second}", 100); status(err) != http.StatusBadRequest {
		t.Fatalf("second flag: want 400, got %v", err)
	}

	gone := testutil.Template(t, conn, "easy", 15)
	if _, err := conn.Exec(`UPDATE lab_templates SET deleted_at = now(), is_active = false WHERE id = $1`, gone); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, gone, "CTF{x}", 100); status(err) != http.StatusNotFound {
		t.Fatalf("deleted template: want 404, got %v", err)
	}
	if _, err := s.Create(ctx, "00000000-0000-0000-0000-000000000000", "CTF{x}", 100); status(err) != http.StatusNotFound {
		t.Fatalf("unknown template: want 404, got %v", err)
	}

	// Concurrent requests: exactly one flag.
	race := testutil.Template(t, conn, "easy", 15)
	errs := make(chan error, 5)
	for i := 0; i < 5; i++ {
		go func() {
			_, err := s.Create(ctx, race, "CTF{race}", 100)
			errs <- err
		}()
	}
	ok := 0
	for i := 0; i < 5; i++ {
		if err := <-errs; err == nil {
			ok++
		} else if status(err) != http.StatusBadRequest {
			t.Error(err)
		}
	}
	var n int
	if err := conn.Get(&n, `SELECT count(*) FROM flags WHERE template_id = $1`, race); err != nil || n != 1 || ok != 1 {
		t.Fatalf("concurrent creates: %d accepted, %d rows (%v)", ok, n, err)
	}
}

// Phase 10C: the event tasks hang off an accepted flag and nothing else. The hook runs once per accepted
// solve (not for a wrong flag), and a hook that fails never fails the submission or loses its points.
func TestSolveHookRunsOnAcceptedFlagsAndCannotBreakThem(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := s.Create(ctx, tpl, "CTF{hook}", 40); err != nil {
		t.Fatal(err)
	}
	var calls []string
	s.SetSolveHook(func(_ context.Context, userID, templateID string) error {
		calls = append(calls, userID+"/"+templateID)
		return errors.New("events are down")
	})

	if _, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{nope}"}); err == nil || len(calls) != 0 {
		t.Fatalf("a wrong flag must not reach the hook: %v %v", err, calls)
	}
	res, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{hook}"})
	if err != nil || res.Points != 40 {
		t.Fatalf("a failing hook broke the submission: %+v %v", res, err)
	}
	if len(calls) != 1 || calls[0] != user+"/"+tpl {
		t.Fatalf("hook calls: %v", calls)
	}
	p, err := s.Progress(ctx, user)
	if err != nil || p.TotalPoints != 40 {
		t.Fatalf("progress %+v %v", p, err)
	}
	// Event rewards are points too: they add to the total without touching the solved count.
	if _, err := conn.Exec(`INSERT INTO event_task_claims (event_id, user_id, task_idx, points) VALUES (NULL, $1, 0, 100)`, user); err != nil {
		t.Fatal(err)
	}
	if p, err = s.Progress(ctx, user); err != nil || p.TotalPoints != 140 || p.SolvedCount != 1 {
		t.Fatalf("progress with event points %+v %v", p, err)
	}
}
