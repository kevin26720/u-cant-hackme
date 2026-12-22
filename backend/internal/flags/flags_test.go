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
	res, err = s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{ok}"})
	if err != nil || res == nil || res.Points != 0 {
		t.Fatalf("same static flag again: want accepted with 0 points, got %+v %v", res, err)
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

// A static flag (forensics, crypto) never changes, so resending it is accepted, but it proves no new solve:
// it pays nothing more and the hints opened before stay counted. Before, a download challenge solved with
// every hint reached its full points just by sending the same flag twice.
func TestStaticFlagReplayPaysNoImprovement(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := conn.Exec(`UPDATE lab_templates SET hints = $2::jsonb, delivery_mode = 'download' WHERE id = $1`, tpl, `["a","b"]`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, tpl, "CTF{replay}", 100); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if _, err := conn.Exec(`INSERT INTO user_hint_reveals (user_id, template_id, hint_index) VALUES ($1,$2,$3)`, user, tpl, i); err != nil {
			t.Fatal(err)
		}
	}
	first, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{replay}"})
	if err != nil || first.Points != 30 {
		t.Fatalf("first solve with every hint: want 30, got %+v %v", first, err)
	}
	for i := 0; i < 2; i++ {
		again, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{replay}"})
		if err != nil || again.Points != 0 || again.Chest != "" {
			t.Fatalf("resending the static flag: want accepted with 0, got %+v %v", again, err)
		}
	}
	var n int
	if err := conn.Get(&n, `SELECT COUNT(*) FROM user_hint_reveals WHERE user_id = $1 AND template_id = $2`, user, tpl); err != nil || n != 2 {
		t.Fatalf("the hints opened before must stay counted: %d %v", n, err)
	}
	if p, err := s.Progress(ctx, user); err != nil || p.TotalPoints != 30 {
		t.Fatalf("progress %+v %v", p, err)
	}
}

// dynamicReplayEnv: a dynamic template with 3 hints and 100 points and a user; lease(flag, minutesAgo)
// records a container of theirs (newest = smallest minutesAgo); revealAll opens every hint.
type dynamicReplayEnv struct {
	s         *Service
	tpl, user string
	t         *testing.T
}

func newDynamicReplayEnv(t *testing.T) *dynamicReplayEnv {
	conn := testutil.DB(t)
	e := &dynamicReplayEnv{s: NewService(conn, bitacora.NewService(conn)), t: t,
		tpl: testutil.Template(t, conn, "easy", 15), user: testutil.User(t, conn, "user", true, 0)}
	if _, err := conn.Exec(`UPDATE lab_templates SET hints = '["a","b","c"]', flag_mode = 'dynamic', flag_base = 'CTF{base}'
		WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.Create(context.Background(), e.tpl, "CTF{base}", 100); err != nil {
		t.Fatal(err)
	}
	return e
}

func (e *dynamicReplayEnv) lease(flag string, minutesAgo int) {
	if _, err := e.s.db.Exec(`INSERT INTO lab_instances (user_id, template_id, expires_at, status, flag_hash, started_at)
		VALUES ($1, $2, now(), 'stopped', $3, now() - make_interval(mins => $4))`, e.user, e.tpl, Hash(flag), minutesAgo); err != nil {
		e.t.Fatal(err)
	}
}

func (e *dynamicReplayEnv) revealAll() {
	for i := 0; i < 3; i++ {
		if _, err := e.s.db.Exec(`INSERT INTO user_hint_reveals (user_id, template_id, hint_index) VALUES ($1,$2,$3)
			ON CONFLICT DO NOTHING`, e.user, e.tpl, i); err != nil {
			e.t.Fatal(err)
		}
	}
}

// clearHints is what "volver a jugar" (labs.StartLab) does on a dynamic template solved below full points.
func (e *dynamicReplayEnv) clearHints() {
	if _, err := e.s.db.Exec(`DELETE FROM user_hint_reveals WHERE user_id = $1 AND template_id = $2`, e.user, e.tpl); err != nil {
		e.t.Fatal(err)
	}
}

func (e *dynamicReplayEnv) submit(flag string) (*SubmitResponse, error) {
	return e.s.Submit(context.Background(), e.user, "user", SubmitRequest{TemplateID: e.tpl, Flag: flag})
}

// A replay of a dynamic challenge pays the improvement only with the flag of its own, new container. The
// flag of an earlier container is the old solve sent again: refused, as "already submitted". Every submission
// that credits points (first solve and improvement) closes the user's lab; the others do not.
func TestDynamicReplayPaysOnlyWithTheNewContainersFlag(t *testing.T) {
	e := newDynamicReplayEnv(t)
	releases := 0
	e.s.SetLabRelease(func(context.Context, string, string) (bool, error) { releases++; return true, nil })

	e.lease("CTF{base_1111}", 30)
	e.revealAll()
	if res, err := e.submit("CTF{base_1111}"); err != nil || res.Points != 30 || !res.LabReleased {
		t.Fatalf("first solve with every hint: %+v %v", res, err)
	}
	if _, err := e.submit("CTF{base_1111}"); status(err) != http.StatusBadRequest {
		t.Fatalf("same flag again: want 400, got %v", err)
	}

	// "Volver a jugar": hints cleared, a new container with a new flag.
	e.clearHints()
	e.lease("CTF{base_2222}", 1)
	if _, err := e.submit("CTF{base_1111}"); status(err) != http.StatusBadRequest {
		t.Fatalf("the earlier container's flag must not pay the improvement, got %v", err)
	}
	res, err := e.submit("CTF{base_2222}")
	if err != nil || res.Points != 70 || res.Message != "Score improved!" || !res.LabReleased {
		t.Fatalf("new container's flag without hints: want +70 and the lab closed, got %+v %v", res, err)
	}
	if p, err := e.s.Progress(context.Background(), e.user); err != nil || p.TotalPoints != 100 {
		t.Fatalf("progress %+v %v", p, err)
	}
	if releases != 2 {
		t.Errorf("the lab is closed on the first solve and on the improvement: %d calls, want 2", releases)
	}
}

// Rejoining the same shared container (same flag) is not a new solve: no improvement.
func TestDynamicReplayOnTheSameContainerPaysNothing(t *testing.T) {
	e := newDynamicReplayEnv(t)
	e.lease("CTF{base_aaaa}", 30)
	e.revealAll()
	if res, err := e.submit("CTF{base_aaaa}"); err != nil || res.Points != 30 {
		t.Fatalf("first solve: %+v %v", res, err)
	}
	e.clearHints()
	e.lease("CTF{base_aaaa}", 1) // the new lease points at the same container
	if _, err := e.submit("CTF{base_aaaa}"); status(err) != http.StatusBadRequest {
		t.Fatalf("a flag already used on an earlier attempt must not pay, got %v", err)
	}
	if p, err := e.s.Progress(context.Background(), e.user); err != nil || p.TotalPoints != 30 {
		t.Fatalf("progress %+v %v", p, err)
	}
}

func status(err error) int {
	var he *httpx.Error
	if errors.As(err, &he) {
		return he.Status
	}
	return 0
}

// A correct first flag asks the lab hook to close the user's lab; if that fails the flag still counts,
// the user gets no error and lab_released is false. Resending the static flag credits nothing, so it does
// not call the hook again.
func TestSubmitCountsTheFlagWhenClosingTheLabFails(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := s.Create(ctx, tpl, "CTF{close}", 80); err != nil {
		t.Fatal(err)
	}
	calls := 0
	s.SetLabRelease(func(_ context.Context, u, tid string) (bool, error) {
		calls++
		if u != user || tid != tpl {
			t.Errorf("hook called with user=%s template=%s", u, tid)
		}
		return false, errors.New("docker daemon unreachable")
	})

	res, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{close}"})
	if err != nil || res.Points != 80 {
		t.Fatalf("the flag must count even if closing the lab fails: %+v %v", res, err)
	}
	if res.LabReleased {
		t.Error("lab_released must be false when closing the lab failed")
	}
	if p, err := s.Progress(ctx, user); err != nil || p.TotalPoints != 80 {
		t.Fatalf("progress %+v %v", p, err)
	}
	if _, err := s.Submit(ctx, user, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{close}"}); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Errorf("the hook runs once, on the first solve; got %d calls", calls)
	}
}
