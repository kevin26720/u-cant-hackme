package labs

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"testing"

	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// fakeFiles records what the lab file store was asked to remove.
type fakeFiles struct {
	removed  []string
	prefixes []string
	fail     error
}

func (f *fakeFiles) Materialize(context.Context, string) error { return nil }
func (f *fakeFiles) Remove(_ context.Context, name string) error {
	if f.fail != nil {
		return f.fail
	}
	f.removed = append(f.removed, name)
	return nil
}
func (f *fakeFiles) RemovePrefix(_ context.Context, p string) (int, error) {
	if f.fail != nil {
		return 0, f.fail
	}
	f.prefixes = append(f.prefixes, p)
	return 1, nil
}

func wantStatus(t *testing.T, err error, code int, what string) {
	t.Helper()
	var he *httpx.Error
	if !errors.As(err, &he) || he.Status != code {
		t.Fatalf("%s: want HTTP %d, got %v", what, code, err)
	}
}

func listed(views []models.LabTemplateView, id string) bool {
	return slices.ContainsFunc(views, func(v models.LabTemplateView) bool { return v.ID == id })
}

func TestUpdateTemplateDisableSetsAdminDisabled(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	tpl := testutil.Template(t, s.db, "easy", 15)
	off, on := false, true

	got, err := s.UpdateTemplate(ctx, tpl, TemplatePatch{IsActive: &off})
	if err != nil {
		t.Fatal(err)
	}
	if got.IsActive || !got.AdminDisabled {
		t.Fatalf("disable: is_active=%v admin_disabled=%v", got.IsActive, got.AdminDisabled)
	}
	pub, _ := s.Templates(ctx)
	adm, _ := s.AdminTemplates(ctx)
	if listed(pub, tpl) || !listed(adm, tpl) {
		t.Fatalf("disabled template: public list %v (want false), admin list %v (want true)", listed(pub, tpl), listed(adm, tpl))
	}
	got, err = s.UpdateTemplate(ctx, tpl, TemplatePatch{IsActive: &on})
	if err != nil {
		t.Fatal(err)
	}
	if !got.IsActive || got.AdminDisabled {
		t.Fatalf("enable: is_active=%v admin_disabled=%v", got.IsActive, got.AdminDisabled)
	}
	// A patch that does not touch is_active leaves admin_disabled alone.
	shared := true
	if _, err := s.UpdateTemplate(ctx, tpl, TemplatePatch{IsActive: &off}); err != nil {
		t.Fatal(err)
	}
	if got, err = s.UpdateTemplate(ctx, tpl, TemplatePatch{Shared: &shared}); err != nil || !got.AdminDisabled {
		t.Fatalf("unrelated patch cleared admin_disabled: %+v %v", got, err)
	}
}

// DELETE stops every lease (the shared container included, even once parked), removes the files,
// hides the template everywhere and keeps flags/user_flags: the points already earned stay.
func TestDeleteTemplateStopsLeasesRemovesFilesKeepsPoints(t *testing.T) {
	e := newLabEnv(t)
	e.share(t)
	files := &fakeFiles{}
	e.s.files = files
	ctx := context.Background()
	ctxName, prefix := "del-"+e.tpl[:8], "challenges/del-"+e.tpl[:8]
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET docker_context = $2, artifact_prefix = $3 WHERE id = $1`,
		e.tpl, ctxName, prefix); err != nil {
		t.Fatal(err)
	}
	var flagID string
	if err := e.s.db.Get(&flagID, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, $2, 120) RETURNING id`,
		e.tpl, flags.Hash("CTF{deleted_lab}")); err != nil {
		t.Fatal(err)
	}
	solver := testutil.User(t, e.s.db, "user", true, 0)
	if _, err := e.s.db.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, solver, flagID); err != nil {
		t.Fatal(err)
	}

	u2 := e.connectedUser(t)
	i1, err := e.s.StartLab(ctx, e.user, e.tpl, models.RoleUser)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.StartLab(ctx, u2, e.tpl, models.RoleUser); err != nil {
		t.Fatal(err)
	}
	container := deref(i1.ContainerID)

	res, err := e.s.DeleteTemplate(ctx, e.tpl)
	if err != nil {
		t.Fatal(err)
	}
	if res.StoppedInstances != 2 || res.AlreadyDeleted {
		t.Fatalf("result %+v: want 2 stopped leases", res)
	}
	if !slices.Contains(e.dk.removedC, container) {
		t.Fatal("the shared container (parked after the last lease) must be removed")
	}
	e.s.mu.Lock()
	parked := e.s.emptyShared[e.tpl]
	e.s.mu.Unlock()
	if parked != nil {
		t.Fatal("deleted template still has a parked shared container")
	}
	if n := runningLeases(t, e.s, e.tpl); n != 0 {
		t.Fatalf("%d running leases left", n)
	}
	if !slices.Equal(files.removed, []string{ctxName}) || !slices.Equal(files.prefixes, []string{prefix + "/"}) {
		t.Fatalf("files removed: labs %v, prefixes %v", files.removed, files.prefixes)
	}

	// Points stay: the flag and the submission are untouched.
	var kept struct {
		Flags  int `db:"flags"`
		Solved int `db:"solved"`
		Points int `db:"points"`
	}
	if err := e.s.db.Get(&kept, `SELECT (SELECT count(*) FROM flags WHERE template_id = $1) AS flags,
		(SELECT count(*) FROM user_flags WHERE user_id = $2) AS solved,
		(SELECT COALESCE(SUM(f.points),0) FROM user_flags uf JOIN flags f ON f.id = uf.flag_id WHERE uf.user_id = $2) AS points`,
		e.tpl, solver); err != nil {
		t.Fatal(err)
	}
	if kept.Flags != 1 || kept.Solved != 1 || kept.Points != 120 {
		t.Fatalf("points changed after delete: %+v", kept)
	}

	// Hidden everywhere.
	pub, _ := e.s.Templates(ctx)
	adm, _ := e.s.AdminTemplates(ctx)
	if listed(pub, e.tpl) || listed(adm, e.tpl) {
		t.Fatal("deleted template still listed")
	}
	_, err = e.s.Template(ctx, e.tpl)
	wantStatus(t, err, http.StatusNotFound, "GET deleted template")
	_, err = e.s.StartLab(ctx, e.user, e.tpl, models.RoleAdmin)
	wantStatus(t, err, http.StatusNotFound, "start deleted template")
	on := true
	_, err = e.s.UpdateTemplate(ctx, e.tpl, TemplatePatch{IsActive: &on})
	wantStatus(t, err, http.StatusNotFound, "re-enable deleted template")
	_, err = flags.NewService(e.s.db, nil).Submit(ctx, testutil.User(t, e.s.db, "user", true, 0), "user",
		flags.SubmitRequest{TemplateID: e.tpl, Flag: "CTF{deleted_lab}"})
	wantStatus(t, err, http.StatusBadRequest, "submit to deleted template")

	// A second DELETE retries the cleanup instead of failing.
	res, err = e.s.DeleteTemplate(ctx, e.tpl)
	if err != nil || !res.AlreadyDeleted {
		t.Fatalf("second delete: %+v %v", res, err)
	}
}

func TestDeleteTemplateKeepsFilesUsedByAnotherTemplate(t *testing.T) {
	s := newSvc(t)
	files := &fakeFiles{}
	s.files = files
	ctx := context.Background()
	a, b := testutil.Template(t, s.db, "easy", 15), testutil.Template(t, s.db, "easy", 15)
	ctxName := "dup-" + a[:8]
	if _, err := s.db.Exec(`UPDATE lab_templates SET docker_context = $2 WHERE id = ANY($1::uuid[])`, "{"+a+","+b+"}", ctxName); err != nil {
		t.Fatal(err)
	}
	res, err := s.DeleteTemplate(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if len(files.removed) != 0 || !slices.Equal(res.KeptFiles, []string{"labs/" + ctxName + "/"}) {
		t.Fatalf("files of a live template removed: removed %v kept %v", files.removed, res.KeptFiles)
	}
	// Once the last template using them is deleted, the files go.
	if _, err := s.DeleteTemplate(ctx, b); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(files.removed, []string{ctxName}) {
		t.Fatalf("removed %v, want [%s]", files.removed, ctxName)
	}
}

func TestDeleteTemplateUnknownIs404AndStoreErrorIsReported(t *testing.T) {
	s := newSvc(t)
	ctx := context.Background()
	_, err := s.DeleteTemplate(ctx, "00000000-0000-0000-0000-000000000000")
	wantStatus(t, err, http.StatusNotFound, "delete unknown template")

	tpl := testutil.Template(t, s.db, "easy", 15)
	if _, err := s.db.Exec(`UPDATE lab_templates SET docker_context = $2 WHERE id = $1`, tpl, "fail-"+tpl[:8]); err != nil {
		t.Fatal(err)
	}
	s.files = &fakeFiles{fail: errors.New("minio down")}
	res, err := s.DeleteTemplate(ctx, tpl)
	if err == nil || res == nil {
		t.Fatalf("store failure must be reported with the partial result: %+v %v", res, err)
	}
	// The template is already deleted (hidden); the retry finishes the cleanup.
	_, gerr := s.Template(ctx, tpl)
	wantStatus(t, gerr, http.StatusNotFound, "template after a failed cleanup")
	files := &fakeFiles{}
	s.files = files
	if res, err := s.DeleteTemplate(ctx, tpl); err != nil || !res.AlreadyDeleted || len(files.removed) != 1 {
		t.Fatalf("retry: %+v %v removed=%v", res, err, files.removed)
	}
}

func runningLeases(t *testing.T, s *Service, tpl string) int {
	t.Helper()
	var n int
	if err := s.db.Get(&n, `SELECT count(*) FROM lab_instances WHERE template_id = $1 AND status = 'running'`, tpl); err != nil {
		t.Fatal(err)
	}
	return n
}
