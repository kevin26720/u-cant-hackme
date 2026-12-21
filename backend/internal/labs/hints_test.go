package labs

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// hintedTemplate makes a template with three hints (one with a comma), a writeup and a 100-point flag.
func hintedTemplate(t *testing.T, s *Service) string {
	t.Helper()
	tpl := testutil.Template(t, s.db, "easy", 15)
	if _, err := s.db.Exec(`UPDATE lab_templates SET hints = $2, solution_md = '# Guía secreta' WHERE id = $1`,
		tpl, `["primera, con coma","segunda","tercera"]`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, $2, 100)`, tpl, flags.Hash("CTF{h}")); err != nil {
		t.Fatal(err)
	}
	return tpl
}

func TestHintsAreRevealedInOrder(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := hintedTemplate(t, s)
	u := testutil.User(t, s.db, "user", true, 0)
	st, err := s.HintState(ctx, u, tpl)
	if err != nil || st.Total != 3 || len(st.Revealed) != 0 || st.PointsNow != 100 || st.PointsNext != 77 || st.Solved {
		t.Fatalf("initial: %+v %v", st, err)
	}
	want := []struct{ now, next int }{{77, 53}, {53, 30}, {30, 30}}
	texts := []string{"primera, con coma", "segunda", "tercera"}
	for i, w := range want {
		st, err = s.RevealNextHint(ctx, u, models.RoleUser, tpl)
		if err != nil || len(st.Revealed) != i+1 || st.Revealed[i] != texts[i] || st.PointsNow != w.now || st.PointsNext != w.next {
			t.Fatalf("reveal %d: %+v %v", i+1, st, err)
		}
	}
	// Every hint open: nothing changes.
	if st, err = s.RevealNextHint(ctx, u, models.RoleUser, tpl); err != nil || len(st.Revealed) != 3 || st.PointsNow != 30 {
		t.Fatalf("after the last hint: %+v %v", st, err)
	}
	// A template without hints: 400 on next, and its state says 0 hints / full points.
	bare := testutil.Template(t, s.db, "easy", 15)
	_, err = s.RevealNextHint(ctx, u, models.RoleUser, bare)
	wantStatus(t, err, http.StatusBadRequest, "next hint of a template without hints")
	if st, err := s.HintState(ctx, u, bare); err != nil || st.Total != 0 || st.PointsNow != st.Points {
		t.Fatalf("no hints: %+v %v", st, err)
	}
	_, err = s.HintState(ctx, u, "00000000-0000-0000-0000-000000000000")
	wantStatus(t, err, http.StatusNotFound, "hints of a missing template")
}

// Concurrent requests (a double click) never fail and never skip or exceed a hint.
func TestNextHintConcurrent(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := hintedTemplate(t, s)
	u := testutil.User(t, s.db, "user", true, 0)
	var wg sync.WaitGroup
	errs := make(chan error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.RevealNextHint(ctx, u, models.RoleUser, tpl); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Errorf("concurrent next hint: %v", err)
	}
	var n, max int
	s.db.Get(&n, `SELECT count(*) FROM user_hint_reveals WHERE user_id = $1 AND template_id = $2`, u, tpl)
	s.db.Get(&max, `SELECT max(hint_index) FROM user_hint_reveals WHERE user_id = $1 AND template_id = $2`, u, tpl)
	// Requests that happen to run one after the other each open the next one: never a gap, never > N.
	if n < 1 || n > 3 || max != n-1 {
		t.Fatalf("reveals: %d (max index %d)", n, max)
	}
	// Two requests that start together insert the same index: exactly one row results.
	u2 := testutil.User(t, s.db, "user", true, 0)
	start := make(chan struct{})
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			s.RevealNextHint(ctx, u2, models.RoleUser, tpl)
		}()
	}
	close(start)
	wg.Wait()
	s.db.Get(&n, `SELECT count(*) FROM user_hint_reveals WHERE user_id = $1 AND template_id = $2`, u2, tpl)
	if n < 1 || n > 2 {
		t.Fatalf("double click: %d reveals", n)
	}
}

// Hints opened after solving cost nothing; the writeup is served only after solving.
func TestSolutionOnlyAfterSolvingAndNoPenaltyAfter(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := hintedTemplate(t, s)
	fs := flags.NewService(s.db, bitacora.NewService(s.db))
	u := testutil.User(t, s.db, "user", true, 0)

	_, err := s.Solution(ctx, u, models.RoleUser, tpl)
	wantStatus(t, err, http.StatusForbidden, "writeup before solving")
	if _, err := s.RevealNextHint(ctx, u, models.RoleUser, tpl); err != nil {
		t.Fatal(err)
	}
	res, err := fs.Submit(ctx, u, "user", flags.SubmitRequest{TemplateID: tpl, Flag: "CTF{h}"})
	if err != nil || res.Points != 77 {
		t.Fatalf("submit with 1 of 3 hints: %+v %v", res, err)
	}
	sol, err := s.Solution(ctx, u, models.RoleUser, tpl)
	if err != nil || sol.SolutionMD != "# Guía secreta" {
		t.Fatalf("writeup after solving: %+v %v", sol, err)
	}
	st, err := s.RevealNextHint(ctx, u, models.RoleUser, tpl)
	if err != nil || !st.Solved || len(st.Revealed) != 2 || st.PointsNow != 77 || st.PointsNext != 77 {
		t.Fatalf("hint after solving: %+v %v", st, err)
	}
	var awarded int
	s.db.Get(&awarded, `SELECT uf.points_awarded FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
		WHERE uf.user_id = $1 AND f.template_id = $2`, u, tpl)
	if awarded != 77 {
		t.Fatalf("points changed after solving: %d", awarded)
	}
	// A solve below the full points earns no chest.
	if cs, err := s.CrateStatus(ctx, u); err != nil || cs.Common+cs.Special != 0 {
		t.Fatalf("crate status after a 77/100 solve: %+v %v", cs, err)
	}
	// An admin and the author read it without solving; a template without a writeup is 404.
	admin := testutil.User(t, s.db, "admin", true, 0)
	if _, err := s.Solution(ctx, admin, models.RoleAdmin, tpl); err != nil {
		t.Fatalf("admin: %v", err)
	}
	author := testutil.User(t, s.db, "user", true, 0)
	s.db.Exec(`UPDATE lab_templates SET author_id = $2 WHERE id = $1`, tpl, author)
	if _, err := s.Solution(ctx, author, models.RoleUser, tpl); err != nil {
		t.Fatalf("author: %v", err)
	}
	bare := testutil.Template(t, s.db, "easy", 15)
	_, err = s.Solution(ctx, admin, models.RoleAdmin, bare)
	wantStatus(t, err, http.StatusNotFound, "template without writeup")
}

// No listing carries the hints or the writeup (they are json:"-").
func TestPublicViewsCarryNoHintsNorSolution(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := hintedTemplate(t, s)
	author := testutil.User(t, s.db, "user", true, 0)
	s.db.Exec(`UPDATE lab_templates SET generated_by = 'review', author_id = $2 WHERE id = $1`, tpl, author)
	u := testutil.User(t, s.db, "user", true, 0)
	all, err := s.Templates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	one, err := s.Template(ctx, tpl)
	if err != nil {
		t.Fatal(err)
	}
	unlocks, err := s.TemplatesWithUnlocks(ctx, u, models.RoleUser)
	if err != nil {
		t.Fatal(err)
	}
	community, err := s.CommunityTemplates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := s.AdminTemplates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for name, v := range map[string]any{"templates": all, "template": one, "unlocks": unlocks, "community": community, "admin": admin} {
		raw, _ := json.Marshal(v)
		body := string(raw)
		if !strings.Contains(body, tpl) {
			t.Errorf("%s: test template not listed", name)
		}
		for _, leak := range []string{`"hints"`, `"solution_md"`, "Guía secreta", "primera, con coma"} {
			if strings.Contains(body, leak) {
				t.Errorf("%s leaks %s", name, leak)
			}
		}
	}
}

// Points never add up across attempts: a replay pays only the improvement, a full-points solve earns
// exactly one chest, and nothing more is paid once the challenge is at its full points. Improvements need a
// dynamic flag: each attempt ("volver a jugar") runs a new container with its own flag (see flags.Submit).
func TestReplayPaysOnlyTheImprovementAndOneChest(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := hintedTemplate(t, s)
	if _, err := s.db.Exec(`UPDATE lab_templates SET flag_mode = 'dynamic', flag_base = 'CTF{h}' WHERE id = $1`, tpl); err != nil {
		t.Fatal(err)
	}
	fs := flags.NewService(s.db, bitacora.NewService(s.db))
	u := testutil.User(t, s.db, "user", true, 0)
	attempt := 0
	flag := ""
	// newAttempt records the container of a new attempt, older ones first (started_at strictly increasing).
	newAttempt := func() {
		attempt++
		flag = fmt.Sprintf("CTF{h_%04d}", attempt)
		if _, err := s.db.Exec(`INSERT INTO lab_instances (user_id, template_id, expires_at, status, flag_hash, started_at)
			VALUES ($1, $2, now(), 'stopped', $3, now() - make_interval(mins => $4))`, u, tpl, flags.Hash(flag), 60-attempt); err != nil {
			t.Fatal(err)
		}
	}
	submit := func() (*flags.SubmitResponse, error) {
		return fs.Submit(ctx, u, "user", flags.SubmitRequest{TemplateID: tpl, Flag: flag})
	}
	newAttempt()
	total := func() int {
		var n int
		s.db.Get(&n, `SELECT COALESCE(SUM(uf.points_awarded),0) FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
			WHERE uf.user_id = $1 AND f.template_id = $2`, u, tpl)
		return n
	}

	// First attempt with two hints: 53 of 100, no chest.
	for i := 0; i < 2; i++ {
		if _, err := s.RevealNextHint(ctx, u, models.RoleUser, tpl); err != nil {
			t.Fatal(err)
		}
	}
	if res, err := submit(); err != nil || res.Points != 53 || res.Chest != "" {
		t.Fatalf("first attempt: %+v %v", res, err)
	}
	// The same dynamic flag again: refused as already submitted.
	if _, err := submit(); err == nil {
		t.Fatal("the same dynamic flag again must be refused")
	}

	// New attempt with one hint: 77, so only +24 is credited (never 53 + 77).
	if err := s.resetHintsForReplay(ctx, u, tpl); err != nil {
		t.Fatal(err)
	}
	newAttempt()
	if _, err := s.RevealNextHint(ctx, u, models.RoleUser, tpl); err != nil {
		t.Fatal(err)
	}
	if res, err := submit(); err != nil || res.Points != 24 || res.Chest != "" || total() != 77 {
		t.Fatalf("second attempt: %+v %v total=%d", res, err, total())
	}
	// A worse attempt (two hints again) pays nothing and does not lower the score.
	if err := s.resetHintsForReplay(ctx, u, tpl); err != nil {
		t.Fatal(err)
	}
	newAttempt()
	for i := 0; i < 2; i++ {
		s.RevealNextHint(ctx, u, models.RoleUser, tpl)
	}
	if res, err := submit(); err == nil {
		t.Fatalf("worse attempt: want refused (nothing to improve), got %+v", res)
	}
	if total() != 77 {
		t.Fatalf("a worse attempt changed the score: %d", total())
	}

	// Full points without hints: +23, and exactly one chest.
	if err := s.resetHintsForReplay(ctx, u, tpl); err != nil {
		t.Fatal(err)
	}
	newAttempt()
	res, err := submit()
	if err != nil || res.Points != 23 || total() != 100 || (res.Chest != flags.ChestCommon && res.Chest != flags.ChestSpecial) {
		t.Fatalf("full-points attempt: %+v %v total=%d", res, err, total())
	}
	// At the maximum nothing more is paid and no second chest appears.
	if res, err := submit(); err == nil {
		t.Fatalf("attempt at the maximum: want refused, got %+v", res)
	}
	var chests int
	s.db.Get(&chests, `SELECT count(*) FROM user_chests WHERE user_id = $1 AND template_id = $2`, u, tpl)
	if chests != 1 {
		t.Fatalf("chests for the challenge: %d, want 1", chests)
	}
}

// On a static-flag template a replay pays no improvement (flags.Submit), so "volver a jugar" keeps the
// hints opened before instead of making the challenge look improvable.
func TestResetHintsForReplayKeepsHintsOfStaticFlags(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := hintedTemplate(t, s) // static flag CTF{h}
	fs := flags.NewService(s.db, bitacora.NewService(s.db))
	u := testutil.User(t, s.db, "user", true, 0)
	if _, err := s.RevealNextHint(ctx, u, models.RoleUser, tpl); err != nil {
		t.Fatal(err)
	}
	if res, err := fs.Submit(ctx, u, "user", flags.SubmitRequest{TemplateID: tpl, Flag: "CTF{h}"}); err != nil || res.Points != 77 {
		t.Fatalf("solve with one hint: %+v %v", res, err)
	}
	if err := s.resetHintsForReplay(ctx, u, tpl); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := s.db.Get(&n, `SELECT count(*) FROM user_hint_reveals WHERE user_id = $1 AND template_id = $2`, u, tpl); err != nil || n != 1 {
		t.Fatalf("hints of a static-flag challenge must stay: %d %v", n, err)
	}
}
