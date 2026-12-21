package review

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"testing"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

func communitySvc(t *testing.T) *Service {
	t.Helper()
	cfg := &config.Config{CommunityMinPoints: 300, CommunityMinSolved: 3, CommunityMaxInProgress: 1,
		CommunityMaxPerDay: 5, CommunityMaxPoints: 500, CommunityMaxUploaded: 5}
	return &Service{db: testutil.DB(t), cfg: cfg, launch: func(string, Request, []File) {}}
}

// solve gives userID one solved challenge worth points.
func solve(t *testing.T, db *sqlx.DB, userID string, points int) {
	t.Helper()
	tpl := testutil.Template(t, db, "easy", 15)
	var flagID string
	if err := db.Get(&flagID, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', $2) RETURNING id`, tpl, points); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, userID, flagID); err != nil {
		t.Fatal(err)
	}
}

func validReq() Request {
	return Request{Name: "Reto de prueba", Difficulty: "easy", MaxTimeMinutes: 30, Flag: "CTF{secreto_123}", Points: 100}
}

func validFiles() []File {
	return []File{{Name: "Dockerfile", Data: []byte("FROM alpine:3.22\n")}, {Name: "app.py", Data: []byte("print(1)\n")},
		{Name: "HINTS.json", Data: []byte(`["Lee app.py, con calma"]`)}, {Name: "SOLUTION.md", Data: []byte("# Guía\n")}}
}

func httpStatus(err error) int {
	var he *httpx.Error
	if errors.As(err, &he) {
		return he.Status
	}
	return 0
}

func TestEligibilityPointsOrSolved(t *testing.T) {
	s := communitySvc(t)
	ctx := context.Background()

	newbie := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, newbie, 100)
	e, err := s.Eligibility(ctx, newbie, models.RoleUser)
	if err != nil {
		t.Fatal(err)
	}
	if e.Allowed || e.Reason == "" || e.Points != 100 || e.Solved != 1 {
		t.Fatalf("1 solve / 100 points must not be enough: %+v", e)
	}

	bySolved := testutil.User(t, s.db, "user", true, 0)
	for i := 0; i < 3; i++ {
		solve(t, s.db, bySolved, 10)
	}
	byPoints := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, byPoints, 300)
	for name, u := range map[string]string{"3 solved (30 points)": bySolved, "300 points (1 solved)": byPoints} {
		if e, err := s.Eligibility(ctx, u, models.RoleUser); err != nil || !e.Allowed {
			t.Errorf("%s must be enough (either condition): %+v %v", name, e, err)
		}
	}
	admin := testutil.User(t, s.db, "admin", true, 0)
	if e, _ := s.Eligibility(ctx, admin, models.RoleAdmin); !e.Allowed {
		t.Errorf("admins have no requirement: %+v", e)
	}
}

func TestSubmitCommunityLimitsAndStoredRequest(t *testing.T) {
	s := communitySvc(t)
	s.cfg.CommunityMaxPerDay = 2
	ctx := context.Background()
	uid := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, uid, 300)
	u := httpx.User{ID: uid, Role: models.RoleUser}

	first, err := s.SubmitCommunity(ctx, u, validReq(), validFiles())
	if err != nil {
		t.Fatal(err)
	}
	var row struct {
		By      *string `db:"submitted_by"`
		Request []byte  `db:"request"`
	}
	if err := s.db.Get(&row, `SELECT submitted_by, request FROM template_reviews WHERE job_id = $1`, first.JobID); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal(row.Request, &stored); err != nil {
		t.Fatal(err)
	}
	if row.By == nil || *row.By != uid {
		t.Errorf("submitted_by = %v, want %s", row.By, uid)
	}
	if _, has := stored["flag"]; has || stored["name"] != "Reto de prueba" || stored["memory_limit"] != "256m" || stored["cpu_limit"] != 0.5 {
		t.Errorf("stored request must have the metadata (with the defaults) and no flag: %v", stored)
	}

	// One review at a time.
	if _, err := s.SubmitCommunity(ctx, u, validReq(), validFiles()); httpStatus(err) != http.StatusForbidden {
		t.Fatalf("second review while the first is queued: want 403, got %v", err)
	}
	// A review stuck by a restart (not updated for a long time) no longer blocks the user.
	if _, err := s.db.Exec(`UPDATE template_reviews SET status = 'running', updated_at = now() - interval '1 hour' WHERE job_id = $1`, first.JobID); err != nil {
		t.Fatal(err)
	}
	second, err := s.SubmitCommunity(ctx, u, validReq(), validFiles())
	if err != nil {
		t.Fatalf("stale review must not count as in progress: %v", err)
	}
	// Daily limit (2): rejected/failed reviews count too.
	if _, err := s.db.Exec(`UPDATE template_reviews SET status = 'failed' WHERE job_id = $1`, second.JobID); err != nil {
		t.Fatal(err)
	}
	_, err = s.SubmitCommunity(ctx, u, validReq(), validFiles())
	if httpStatus(err) != http.StatusForbidden {
		t.Fatalf("third submission of the day with a limit of 2: want 403, got %v", err)
	}
	// Admins have no limit.
	admin := httpx.User{ID: testutil.User(t, s.db, "admin", true, 0), Role: models.RoleAdmin}
	for i := 0; i < 3; i++ {
		if _, err := s.SubmitCommunity(ctx, admin, validReq(), validFiles()); err != nil {
			t.Fatalf("admin submission %d: %v", i+1, err)
		}
	}
}

func TestSubmitCommunityConcurrentRequestsPassTheLimitOnce(t *testing.T) {
	s := communitySvc(t)
	ctx := context.Background()
	uid := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, uid, 300)
	u := httpx.User{ID: uid, Role: models.RoleUser}
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok, forbidden := 0, 0
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := s.SubmitCommunity(ctx, u, validReq(), validFiles())
			mu.Lock()
			defer mu.Unlock()
			switch {
			case err == nil:
				ok++
			case httpStatus(err) == http.StatusForbidden:
				forbidden++
			default:
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if ok != 1 || forbidden != 4 {
		t.Fatalf("5 concurrent submissions with 1 allowed in progress: %d accepted, %d refused", ok, forbidden)
	}
}

func TestCapCommunity(t *testing.T) {
	s := communitySvc(t)
	bad := map[string]func(*Request){
		"cpu 1":          func(r *Request) { r.CPULimit = 1 },
		"memory 512m":    func(r *Request) { r.MemoryLimit = "512m" },
		"memory 1g":      func(r *Request) { r.MemoryLimit = "1g" },
		"memory garbage": func(r *Request) { r.MemoryLimit = "lots" },
		"200 minutes":    func(r *Request) { r.MaxTimeMinutes = 200 },
		"600 points":     func(r *Request) { r.Points = 600 },
	}
	for name, mut := range bad {
		r := validReq()
		mut(&r)
		if err := s.capCommunity(&r); httpStatus(err) != http.StatusBadRequest {
			t.Errorf("%s: want 400, got %v", name, err)
		}
	}
	r := validReq()
	r.MemoryLimit, r.CPULimit, r.MaxTimeMinutes, r.Points = "128m", 0.25, 120, 500
	if err := s.capCommunity(&r); err != nil {
		t.Errorf("values at or under the caps must pass: %v", err)
	}
	// An admin is not capped.
	admin := httpx.User{ID: testutil.User(t, s.db, "admin", true, 0), Role: models.RoleAdmin}
	big := validReq()
	big.Points, big.CPULimit, big.MemoryLimit = 5000, 2, "1g"
	if _, err := s.SubmitCommunity(context.Background(), admin, big, validFiles()); err != nil {
		t.Errorf("admin upload over the community caps: %v", err)
	}
}

func TestJobForOnlyOwnerOrAdmin(t *testing.T) {
	s := communitySvc(t)
	ctx := context.Background()
	owner := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, owner, 300)
	res, err := s.SubmitCommunity(ctx, httpx.User{ID: owner, Role: models.RoleUser}, validReq(), validFiles())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.JobFor(ctx, httpx.User{ID: owner, Role: models.RoleUser}, res.JobID); err != nil {
		t.Errorf("owner: %v", err)
	}
	other := httpx.User{ID: testutil.User(t, s.db, "user", true, 0), Role: models.RoleUser}
	if _, err := s.JobFor(ctx, other, res.JobID); httpStatus(err) != http.StatusNotFound {
		t.Errorf("another user: want 404, got %v", err)
	}
	admin := httpx.User{ID: testutil.User(t, s.db, "admin", true, 0), Role: models.RoleAdmin}
	if _, err := s.JobFor(ctx, admin, res.JobID); err != nil {
		t.Errorf("admin: %v", err)
	}
}

// A review can be cancelled for real: it stops counting as in progress, the wait for the worker is aborted, nothing
// published afterwards can overwrite it, and only its author (or an admin) can do it.
func TestCancelReview(t *testing.T) {
	s := communitySvc(t)
	ctx := context.Background()
	owner := httpx.User{ID: testutil.User(t, s.db, "user", true, 0), Role: models.RoleUser}
	solve(t, s.db, owner.ID, 300)
	res, err := s.SubmitCommunity(ctx, owner, validReq(), validFiles())
	if err != nil {
		t.Fatal(err)
	}
	stopped := false
	s.running.Store(res.JobID, context.CancelFunc(func() { stopped = true }))

	other := httpx.User{ID: testutil.User(t, s.db, "user", true, 0), Role: models.RoleUser}
	if _, err := s.Cancel(ctx, other, res.JobID); httpStatus(err) != http.StatusNotFound {
		t.Fatalf("another user: want 404, got %v", err)
	}
	if stopped {
		t.Fatal("a stranger must not stop the review")
	}

	got, err := s.Cancel(ctx, owner, res.JobID)
	if err != nil || got.Status != "cancelled" {
		t.Fatalf("cancel: %v %+v", err, got)
	}
	if !stopped {
		t.Error("the wait for the worker must be aborted")
	}
	// Idempotent.
	if again, err := s.Cancel(ctx, owner, res.JobID); err != nil || again.Status != "cancelled" {
		t.Errorf("second cancel: %v", err)
	}
	// Late progress from the worker cannot bring it back, and publishing is refused.
	s.update(ctx, res.JobID, map[string]any{"status": "running", "progress": 60})
	if ok, err := s.beginPublishing(ctx, res.JobID); err != nil || ok {
		t.Errorf("a cancelled review must not start publishing: ok=%v err=%v", ok, err)
	}
	if st, _ := s.Status(ctx, res.JobID); st.Status != "cancelled" {
		t.Errorf("status = %s, want cancelled", st.Status)
	}

	// It no longer counts as in progress (the author can upload again) and shows as cancelled in "mis retos".
	e, err := s.Eligibility(ctx, owner.ID, owner.Role)
	if err != nil || e.InProgress != 0 {
		t.Errorf("in progress after cancelling: %+v %v", e, err)
	}
	mine, err := s.Mine(ctx, owner)
	if err != nil || len(mine.Challenges) != 1 || mine.Challenges[0].State != MineCancelled || mine.Challenges[0].Counts {
		t.Errorf("mine: %+v %v", mine, err)
	}
}

func TestCancelReviewRefusedOnceFinishedOrPublishing(t *testing.T) {
	s := communitySvc(t)
	ctx := context.Background()
	owner := httpx.User{ID: testutil.User(t, s.db, "user", true, 0), Role: models.RoleUser}
	solve(t, s.db, owner.ID, 300)
	res, err := s.SubmitCommunity(ctx, owner, validReq(), validFiles())
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := s.beginPublishing(ctx, res.JobID); err != nil || !ok {
		t.Fatalf("beginPublishing: %v %v", ok, err)
	}
	if _, err := s.Cancel(ctx, owner, res.JobID); httpStatus(err) != http.StatusConflict {
		t.Errorf("publishing: want 409, got %v", err)
	}
	s.update(ctx, res.JobID, map[string]any{"status": "completed", "stage": "completed", "progress": 100})
	if _, err := s.Cancel(ctx, owner, res.JobID); httpStatus(err) != http.StatusConflict {
		t.Errorf("finished: want 409, got %v", err)
	}
	admin := httpx.User{ID: testutil.User(t, s.db, "admin", true, 0), Role: models.RoleAdmin}
	if _, err := s.Cancel(ctx, admin, "no-existe"); httpStatus(err) != http.StatusNotFound {
		t.Errorf("unknown job: want 404, got %v", err)
	}
}

// Phase 8G: a community upload must bring its hints and writeup; an admin upload may come without them.
func TestSubmitCommunityRequiresGuides(t *testing.T) {
	s := communitySvc(t)
	ctx := context.Background()
	u := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, u, 300)
	user := httpx.User{ID: u, Role: models.RoleUser}
	bare := validFiles()[:2]
	if _, err := s.SubmitCommunity(ctx, user, validReq(), bare); httpStatus(err) != http.StatusBadRequest {
		t.Errorf("community upload without HINTS.json/SOLUTION.md: want 400, got %v", err)
	}
	noSolution := append(append([]File{}, bare...), File{Name: "HINTS.json", Data: []byte(`["a"]`)})
	if _, err := s.SubmitCommunity(ctx, user, validReq(), noSolution); httpStatus(err) != http.StatusBadRequest {
		t.Errorf("without SOLUTION.md: want 400, got %v", err)
	}
	bad := append(append([]File{}, bare...), File{Name: "HINTS.json", Data: []byte(`"una, dos"`)}, File{Name: "SOLUTION.md", Data: []byte("x")})
	if _, err := s.SubmitCommunity(ctx, user, validReq(), bad); httpStatus(err) != http.StatusBadRequest {
		t.Errorf("HINTS.json that is not an array: want 400, got %v", err)
	}
	admin := httpx.User{ID: testutil.User(t, s.db, "admin", true, 0), Role: models.RoleAdmin}
	if _, err := s.SubmitCommunity(ctx, admin, validReq(), bare); err != nil {
		t.Errorf("admin upload without guides: %v", err)
	}
}

func TestGuidesAreReadAndKeptOutOfDownloads(t *testing.T) {
	files := append(validFiles(), File{Name: "docs/SOLUTION.md", Data: []byte("not the writeup")})
	hints, sol, err := guides(files, true)
	if err != nil {
		t.Fatal(err)
	}
	if len(hints) != 1 || hints[0] != "Lee app.py, con calma" || sol == nil || *sol != "# Guía\n" {
		t.Fatalf("%q %v", hints, sol)
	}
	var names []string
	for _, f := range withoutGuides(files) {
		names = append(names, f.Name)
	}
	if len(names) != 3 || names[2] != "docs/SOLUTION.md" {
		t.Fatalf("downloads must drop only the root HINTS.json/SOLUTION.md: %v", names)
	}
}
