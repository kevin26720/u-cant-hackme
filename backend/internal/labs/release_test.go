package labs

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"
	"time"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// ── D1: extension on activity ────────────────────────────────────────────────────────────────

// extendCfg is the production default: +15 min with activity in the last 5 min, capped at creation +
// min(3 × time limit, 240 min).
func extendCfg() *config.Config {
	return &config.Config{LabExtendMinutes: 15, LabExtendActiveMinutes: 5, LabMaxExtendFactor: 3, LabMaxTotalMinutes: 240}
}

// dueLease inserts a running lease on a 15-minute template that reached expires_at 10 s ago, was created
// startedAgo ago and last saw activity activeAgo ago.
func dueLease(t *testing.T, s *Service, startedAgo, activeAgo time.Duration) string {
	t.Helper()
	user := testutil.User(t, s.db, "user", true, 0)
	tpl := testutil.Template(t, s.db, "easy", 15)
	id := insertInstance(t, s, user, tpl, time.Now().Add(-10*time.Second), "running")
	if _, err := s.db.Exec(`UPDATE lab_instances SET started_at = (now() - make_interval(secs => $2)),
		last_activity_at = now() - make_interval(secs => $3) WHERE id = $1`,
		id, startedAgo.Seconds(), activeAgo.Seconds()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = s.db.Exec(`UPDATE lab_instances SET status = 'stopped' WHERE id = $1 AND status = 'running'`, id)
	})
	return id
}

// minutesLeft is how long until the lease's expires_at, in minutes.
func minutesLeft(t *testing.T, s *Service, id string) float64 {
	t.Helper()
	var secs float64
	if err := s.db.Get(&secs, `SELECT EXTRACT(EPOCH FROM expires_at - now()) FROM lab_instances WHERE id = $1`, id); err != nil {
		t.Fatal(err)
	}
	return secs / 60
}

func TestExpireOnceExtendsAnActiveLease(t *testing.T) {
	s := newSvc(t)
	s.cfg = extendCfg()
	id := dueLease(t, s, 15*time.Minute, time.Minute) // used one minute ago; cap = start + 45 min

	if _, err := s.ExpireOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, s, id); got != models.LabRunning {
		t.Fatalf("an active lease must be extended, not closed: status=%s", got)
	}
	if left := minutesLeft(t, s, id); left < 14.5 || left > 15.5 {
		t.Errorf("want about 15 more minutes, got %.1f", left)
	}
}

func TestExpireOnceClampsTheExtensionToTheCap(t *testing.T) {
	s := newSvc(t)
	s.cfg = extendCfg()
	id := dueLease(t, s, 40*time.Minute, time.Minute) // cap = start + 45 min = 5 min from now

	if _, err := s.ExpireOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, s, id); got != models.LabRunning {
		t.Fatalf("status=%s want running", got)
	}
	if left := minutesLeft(t, s, id); left < 4.5 || left > 5.5 {
		t.Errorf("the extension must stop at the cap (about 5 min left), got %.1f", left)
	}
}

func TestExpireOnceClosesAnInactiveLease(t *testing.T) {
	s := newSvc(t)
	s.cfg = extendCfg()
	id := dueLease(t, s, 15*time.Minute, 10*time.Minute) // no activity in the last 5 minutes

	if _, err := s.ExpireOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, s, id); got != models.LabExpired {
		t.Errorf("an inactive lease must expire as before: status=%s", got)
	}
}

func TestExpireOnceClosesALeaseAtItsCap(t *testing.T) {
	s := newSvc(t)
	s.cfg = extendCfg()
	id := dueLease(t, s, 46*time.Minute, time.Minute) // active, but past start + 3 × 15 min

	if _, err := s.ExpireOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(t, s, id); got != models.LabExpired {
		t.Errorf("a lease at its cap must expire even when active: status=%s", got)
	}
}

func TestExpireOnceCapsAtMaxTotalMinutes(t *testing.T) {
	s := newSvc(t)
	s.cfg = extendCfg()
	s.cfg.LabMaxTotalMinutes = 20 // min(3 × 15, 20) = 20 min from creation
	id := dueLease(t, s, 15*time.Minute, time.Minute)

	if _, err := s.ExpireOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if left := minutesLeft(t, s, id); statusOf(t, s, id) != models.LabRunning || left < 4.5 || left > 5.5 {
		t.Errorf("want running with about 5 min left (LAB_MAX_TOTAL_MINUTES), got %s %.1f", statusOf(t, s, id), left)
	}
}

// ── D2: closing the lab on a correct flag ────────────────────────────────────────────────────

// syncRelease makes ReleaseSolved's background work run inline, so the test can check its result.
func syncRelease(e *labEnv) { e.s.async = func(f func()) { f() } }

func TestCorrectFlagClosesTheUsersLab(t *testing.T) {
	e := newLabEnv(t)
	syncRelease(e)
	ctx := context.Background()
	inst, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	fs := flags.NewService(e.s.db, bitacora.NewService(e.s.db))
	fs.SetLabRelease(e.s.ReleaseSolved)
	if _, err := fs.Create(ctx, e.tpl, "CTF{release}", 100); err != nil {
		t.Fatal(err)
	}

	res, err := fs.Submit(ctx, e.user, "user", flags.SubmitRequest{TemplateID: e.tpl, Flag: "CTF{release}"})
	if err != nil || res.Points != 100 {
		t.Fatalf("submit: %+v %v", res, err)
	}
	if !res.LabReleased {
		t.Error("the response must say the lab was released")
	}
	if got := statusOf(t, e.s, inst.ID); got != models.LabStopped {
		t.Errorf("lease status=%s want stopped", got)
	}
	if !slices.Contains(e.dk.removedC, deref(inst.ContainerID)) {
		t.Error("the solved lab's container must be removed")
	}
	// The user can open another lab now.
	other := testutil.Template(t, e.s.db, "easy", 15)
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET docker_context = 'demo-lab' WHERE id = $1`, other); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = e.s.db.Exec(`UPDATE lab_instances SET status = 'stopped' WHERE template_id = $1 AND status = 'running'`, other)
	})
	if _, err := e.s.StartLab(ctx, e.user, other, models.RoleAdmin); err != nil {
		t.Errorf("after the solve the user must be able to open another lab: %v", err)
	}
}

func TestSolveOnSharedLabEndsOnlyThatUsersLease(t *testing.T) {
	e := newLabEnv(t)
	syncRelease(e)
	e.share(t)
	other := e.connectedUser(t)
	ctx := context.Background()
	a, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	b, err := e.s.StartLab(ctx, other, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}

	released, err := e.s.ReleaseSolved(ctx, e.user, e.tpl)
	if err != nil || !released {
		t.Fatalf("released=%v err=%v", released, err)
	}
	if got := statusOf(t, e.s, a.ID); got != models.LabStopped {
		t.Errorf("solver's lease status=%s want stopped", got)
	}
	if got := statusOf(t, e.s, b.ID); got != models.LabRunning {
		t.Errorf("the other user's lease must keep running, got %s", got)
	}
	if len(e.dk.removedC) != 0 || !e.dk.running[deref(b.ContainerID)] {
		t.Error("the shared container must stay up while another user is on it")
	}
}

func TestSolveByLastUserParksTheSharedLab(t *testing.T) {
	e := newLabEnv(t)
	syncRelease(e)
	e.share(t)
	ctx := context.Background()
	a, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}

	if released, err := e.s.ReleaseSolved(ctx, e.user, e.tpl); err != nil || !released {
		t.Fatalf("released=%v err=%v", released, err)
	}
	if got := statusOf(t, e.s, a.ID); got != models.LabStopped {
		t.Errorf("lease status=%s want stopped", got)
	}
	if len(e.dk.removedC) != 0 || e.s.emptyShared[e.tpl] == nil {
		t.Fatal("the last user's solve must park the shared container for its grace period, not remove it")
	}
	e.s.ReapEmptyShared(ctx) // grace is 0 s in labEnv
	if len(e.dk.removedC) != 1 {
		t.Errorf("after the grace period the parked container must be removed, got %v", e.dk.removedC)
	}
}

func TestReleaseSolvedWithoutLabDoesNothing(t *testing.T) {
	e := newLabEnv(t)
	syncRelease(e)
	released, err := e.s.ReleaseSolved(context.Background(), e.user, e.tpl) // e.g. a download challenge
	if err != nil || released {
		t.Errorf("no running lab: want released=false, got %v %v", released, err)
	}
	if len(e.dk.removedC) != 0 {
		t.Error("nothing may be removed")
	}
}

// xss-attack runs a per-player admin bot: an admin may never make it shared.
func TestXSSLabCannotBeShared(t *testing.T) {
	s := newSvc(t)
	tpl := testutil.Template(t, s.db, "medium", 60)
	if _, err := s.db.Exec(`UPDATE lab_templates SET docker_image = 'xss-attack' WHERE id = $1`, tpl); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = s.db.Exec(`UPDATE lab_templates SET docker_image = $2 WHERE id = $1`, tpl, "img-"+tpl[:8])
	})
	yes := true
	_, err := s.UpdateTemplate(context.Background(), tpl, TemplatePatch{Shared: &yes})
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest {
		t.Fatalf("making xss-attack shared must be refused with 400, got %v", err)
	}
	var shared bool
	if err := s.db.Get(&shared, `SELECT shared FROM lab_templates WHERE id = $1`, tpl); err != nil || shared {
		t.Errorf("the template must stay dedicated (shared=%v, err=%v)", shared, err)
	}
}
