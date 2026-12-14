package review

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/labs"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// Phase 9A: per-user quota of community challenges, GET /labs/community/mine and DELETE
// /labs/community/{id} (author only).

// communityTpl inserts a community template (generated_by 'review') authored by author, with a flag
// worth 100 points, and returns its id. No docker_context or artifact_prefix: deleting it touches no
// files.
func communityTpl(t *testing.T, db *sqlx.DB, author string) string {
	t.Helper()
	var id string
	if err := db.Get(&id, `INSERT INTO lab_templates (name, docker_image, difficulty, max_time_minutes, generated_by, author_id)
		VALUES ($1, 'static-artifact', 'easy', 30, 'review', $2) RETURNING id`, "com-"+uuid.NewString()[:8], author); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'x', 100)`, id); err != nil {
		t.Fatal(err)
	}
	return id
}

// review inserts a template_reviews row submitted by userID with the given status.
func reviewRow(t *testing.T, db *sqlx.DB, userID, status string, stale bool) string {
	t.Helper()
	job := uuid.NewString()
	age := "0 minutes"
	if stale {
		age = "1 hour"
	}
	if _, err := db.Exec(`INSERT INTO template_reviews (job_id, filename, status, stage, progress, submitted_by, request, updated_at)
		VALUES ($1, 'x.bundle.json', $2, $2, 40, $3, '{"name":"Mi reto","difficulty":"easy","points":120}', now() - $4::interval)`,
		job, status, userID, age); err != nil {
		t.Fatal(err)
	}
	return job
}

func quotaSvc(t *testing.T) *Service {
	s := communitySvc(t)
	s.cfg.CommunityMaxInProgress, s.cfg.CommunityMaxPerDay = 10, 100 // only the quota limits here
	return s
}

func TestQuotaCountsReviewsPublishedAndDisabled(t *testing.T) {
	s := quotaSvc(t)
	ctx := context.Background()
	uid := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, uid, 300)
	u := httpx.User{ID: uid, Role: models.RoleUser}
	elig := func(want int, allowed bool, what string) {
		t.Helper()
		e, err := s.Eligibility(ctx, uid, models.RoleUser)
		if err != nil {
			t.Fatal(err)
		}
		if e.Uploaded != want || e.MaxUploaded != 5 || e.Allowed != allowed {
			t.Fatalf("%s: uploaded=%d max=%d allowed=%v (%s), want %d/5 allowed=%v", what, e.Uploaded, e.MaxUploaded,
				e.Allowed, e.Reason, want, allowed)
		}
	}

	// Another user's challenges never count.
	other := testutil.User(t, s.db, "user", true, 0)
	for i := 0; i < 5; i++ {
		communityTpl(t, s.db, other)
	}
	elig(0, true, "fresh user")

	// Published (2) and disabled by an admin (1) count; a deleted one does not.
	communityTpl(t, s.db, uid)
	communityTpl(t, s.db, uid)
	disabled := communityTpl(t, s.db, uid)
	deleted := communityTpl(t, s.db, uid)
	if _, err := s.db.Exec(`UPDATE lab_templates SET admin_disabled = true, is_active = false WHERE id = $1`, disabled); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`UPDATE lab_templates SET deleted_at = now(), is_active = false WHERE id = $1`, deleted); err != nil {
		t.Fatal(err)
	}
	// A template the user authored but that is not a community one (generated_by manual) does not count.
	if _, err := s.db.Exec(`UPDATE lab_templates SET author_id = $1 WHERE id = $2`, uid, testutil.Template(t, s.db, "easy", 15)); err != nil {
		t.Fatal(err)
	}
	// Rejected, failed and stale (interrupted) reviews do not count.
	reviewRow(t, s.db, uid, "completed", false)
	reviewRow(t, s.db, uid, "failed", false)
	reviewRow(t, s.db, uid, "running", true)
	elig(3, true, "2 published + 1 disabled")

	// A review in progress counts: 4/5 is still allowed, the submission makes it 5/5.
	reviewRow(t, s.db, uid, "running", false)
	elig(4, true, "+1 in review")
	if _, err := s.SubmitCommunity(ctx, u, validReq(), validFiles()); err != nil {
		t.Fatalf("4/5: submission must be accepted: %v", err)
	}
	elig(5, false, "5/5")
	e, _ := s.Eligibility(ctx, uid, models.RoleUser)
	if !strings.Contains(e.Reason, "5/5") || !strings.Contains(e.Reason, "borra uno de los tuyos") {
		t.Errorf("5/5 reason: %q", e.Reason)
	}
	_, err := s.SubmitCommunity(ctx, u, validReq(), validFiles())
	if httpStatus(err) != http.StatusForbidden || !strings.Contains(err.Error(), "5/5") {
		t.Fatalf("5/5: want 403 with the quota reason, got %v", err)
	}

	// Admins have no quota.
	admin := testutil.User(t, s.db, "admin", true, 0)
	for i := 0; i < 6; i++ {
		communityTpl(t, s.db, admin)
	}
	if e, _ := s.Eligibility(ctx, admin, models.RoleAdmin); !e.Allowed || e.Uploaded != 6 {
		t.Errorf("admin with 6 challenges: %+v", e)
	}
	if _, err := s.SubmitCommunity(ctx, httpx.User{ID: admin, Role: models.RoleAdmin}, validReq(), validFiles()); err != nil {
		t.Errorf("admin submission: %v", err)
	}

	// A quota of 0 means no limit.
	s.cfg.CommunityMaxUploaded = 0
	if e, _ := s.Eligibility(ctx, uid, models.RoleUser); !e.Allowed {
		t.Errorf("COMMUNITY_UPLOAD_MAX_UPLOADED=0 must not limit: %+v", e)
	}
}

func TestMineListsOnlyOwnChallengesWithStates(t *testing.T) {
	s := quotaSvc(t)
	ctx := context.Background()
	uid := testutil.User(t, s.db, "user", true, 0)
	solve(t, s.db, uid, 300)
	other := testutil.User(t, s.db, "user", true, 0)
	foreign := communityTpl(t, s.db, other)
	reviewRow(t, s.db, other, "running", false)

	pub := communityTpl(t, s.db, uid)
	dis := communityTpl(t, s.db, uid)
	del := communityTpl(t, s.db, uid)
	if _, err := s.db.Exec(`UPDATE lab_templates SET admin_disabled = true, is_active = false WHERE id = $1`, dis); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`UPDATE lab_templates SET deleted_at = now(), is_active = false WHERE id = $1`, del); err != nil {
		t.Fatal(err)
	}
	// Inactive without an admin's decision (e.g. nobody is playing it): still "publicado".
	idle := communityTpl(t, s.db, uid)
	if _, err := s.db.Exec(`UPDATE lab_templates SET is_active = false WHERE id = $1`, idle); err != nil {
		t.Fatal(err)
	}
	inReview := reviewRow(t, s.db, uid, "running", false)
	rejected := reviewRow(t, s.db, uid, "completed", false)
	failed := reviewRow(t, s.db, uid, "failed", false)
	stale := reviewRow(t, s.db, uid, "queued", true)
	// Every rejected and failed review is listed, however many there are.
	var older []string
	for i := 0; i < 6; i++ {
		status := "completed"
		if i%2 == 1 {
			status = "failed"
		}
		older = append(older, reviewRow(t, s.db, uid, status, false))
	}
	// A completed review that published a template is listed once, as the template.
	if _, err := s.db.Exec(`INSERT INTO template_reviews (job_id, filename, status, stage, progress, submitted_by, template_id)
		VALUES ($1, 'p.bundle.json', 'completed', 'completed', 100, $2, $3)`, uuid.NewString(), uid, pub); err != nil {
		t.Fatal(err)
	}

	m, err := s.Mine(ctx, httpx.User{ID: uid, Role: models.RoleUser})
	if err != nil {
		t.Fatal(err)
	}
	if m.Uploaded != 4 || m.MaxUploaded != 5 || !m.Allowed {
		t.Errorf("quota: uploaded=%d max=%d allowed=%v, want 4/5 allowed", m.Uploaded, m.MaxUploaded, m.Allowed)
	}
	type row struct {
		state         string
		counts, canDl bool
	}
	got := map[string]row{}
	for _, c := range m.Challenges {
		key := c.ID
		if key == "" {
			key = c.JobID
		}
		if _, dup := got[key]; dup {
			t.Errorf("%s listed twice", key)
		}
		got[key] = row{c.State, c.Counts, c.CanDelete}
	}
	want := map[string]row{
		pub: {MinePublished, true, true}, dis: {MineDisabled, true, true}, inReview: {MineInReview, true, false},
		rejected: {MineRejected, false, false}, failed: {MineFailed, false, false}, stale: {MineFailed, false, false},
		idle: {MinePublished, true, true},
	}
	for i, job := range older {
		w := row{MineRejected, false, false}
		if i%2 == 1 {
			w.state = MineFailed
		}
		want[job] = w
	}
	for k, w := range want {
		if got[k] != w {
			t.Errorf("%s: got %+v, want %+v", k, got[k], w)
		}
	}
	if len(got) != len(want) {
		t.Errorf("listed %d challenges, want %d (no deleted ones, no other user's): %+v", len(got), len(want), got)
	}
	if _, ok := got[foreign]; ok {
		t.Error("another user's challenge listed")
	}
	raw, _ := json.Marshal(m)
	for _, leak := range []string{"@test.io", "flag", "solution", "hints", "email"} {
		if strings.Contains(string(raw), leak) {
			t.Errorf("mine must not carry %q: %s", leak, raw)
		}
	}
}

func TestDeleteOwnOnlyAuthorKeepsPoints(t *testing.T) {
	s := quotaSvc(t)
	s.labs = labs.NewService(s.db, nil, nil, nil, nil)
	ctx := context.Background()
	author := testutil.User(t, s.db, "user", true, 0)
	other := testutil.User(t, s.db, "user", true, 0)
	admin := testutil.User(t, s.db, "admin", true, 0)
	tpl := communityTpl(t, s.db, author)
	// Someone solved it: the points must stay after the delete.
	if _, err := s.db.Exec(`INSERT INTO user_flags (user_id, flag_id) SELECT $1, id FROM flags WHERE template_id = $2`, other, tpl); err != nil {
		t.Fatal(err)
	}
	manual := testutil.Template(t, s.db, "easy", 15)
	if _, err := s.db.Exec(`UPDATE lab_templates SET author_id = $1 WHERE id = $2`, author, manual); err != nil {
		t.Fatal(err)
	}

	for name, c := range map[string]struct {
		u  httpx.User
		id string
	}{
		"another user":             {httpx.User{ID: other, Role: models.RoleUser}, tpl},
		"an admin (has own route)": {httpx.User{ID: admin, Role: models.RoleAdmin}, tpl},
		"not a community template": {httpx.User{ID: author, Role: models.RoleUser}, manual},
		"malformed id":             {httpx.User{ID: author, Role: models.RoleUser}, "no-es-un-uuid"},
		"unknown id":               {httpx.User{ID: author, Role: models.RoleUser}, uuid.NewString()},
	} {
		if _, err := s.DeleteOwn(ctx, c.u, c.id); httpStatus(err) != http.StatusNotFound {
			t.Errorf("%s: want 404, got %v", name, err)
		}
	}
	var deletedAt *string
	if err := s.db.Get(&deletedAt, `SELECT deleted_at::text FROM lab_templates WHERE id = $1`, tpl); err != nil || deletedAt != nil {
		t.Fatalf("refused deletes must not touch the template: %v %v", deletedAt, err)
	}

	res, err := s.DeleteOwn(ctx, httpx.User{ID: author, Role: models.RoleUser}, tpl)
	if err != nil || res == nil || res.TemplateID != tpl || res.AlreadyDeleted {
		t.Fatalf("author delete: %+v %v", res, err)
	}
	var st struct {
		Deleted bool `db:"deleted"`
		Active  bool `db:"is_active"`
		Solves  int  `db:"solves"`
		Audit   int  `db:"audit"`
	}
	if err := s.db.Get(&st, `SELECT deleted_at IS NOT NULL AS deleted, is_active,
		(SELECT count(*) FROM user_flags uf JOIN flags f ON f.id = uf.flag_id WHERE f.template_id = $1)::int AS solves,
		(SELECT count(*) FROM audit_logs WHERE user_id = $2 AND action = 'community.delete' AND metadata->>'template_id' = $1::text)::int AS audit
		FROM lab_templates WHERE id = $1`, tpl, author); err != nil {
		t.Fatal(err)
	}
	if !st.Deleted || st.Active || st.Solves != 1 || st.Audit != 1 {
		t.Errorf("after delete: %+v (want deleted, inactive, the solve kept, one audit row)", st)
	}
	if _, err := s.DeleteOwn(ctx, httpx.User{ID: author, Role: models.RoleUser}, tpl); httpStatus(err) != http.StatusNotFound {
		t.Errorf("already deleted: want 404, got %v", err)
	}
	if e, _ := s.Eligibility(ctx, author, models.RoleUser); e.Uploaded != 0 {
		t.Errorf("a deleted challenge must not count: uploaded=%d", e.Uploaded)
	}
}
