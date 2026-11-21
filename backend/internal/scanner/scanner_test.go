package scanner

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

const dockerfile = `FROM alpine
LABEL ctf.name="Test Lab" \
      ctf.slug="%s" \
      ctf.difficulty="HARD" \
      ctf.category="web" \
      ctf.flag_hash="abc123" \
      ctf.points="250" \
      ctf.time_limit="15" \
      ctf.ports="80,22" \
      ctf.hints="one|two"
`

func TestParseDockerfileLabels(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "Dockerfile")
	content := "FROM x\nLABEL ctf.name=\"A\" \\\n  ctf.flag_hash=\"h\" \\\n  ctf.points=\"10\" ctf.difficulty=\"bogus\" ctf.time_limit=\"15\"\n"
	os.WriteFile(p, []byte(content), 0o644)
	m := parseDockerfile(p, "dirname")
	if m == nil {
		t.Fatal("expected metadata")
	}
	if m.slug != "dirname" || m.difficulty != "easy" || m.timeLimit != 15 || m.points != 10 || m.ports != "80" {
		t.Fatalf("%+v", m)
	}
}

func TestParseDockerfileRequiresNameHashPoints(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "Dockerfile")
	os.WriteFile(p, []byte(`LABEL ctf.name="A" ctf.points="10"`), 0o644)
	if parseDockerfile(p, "d") != nil {
		t.Fatal("missing flag_hash must be skipped")
	}
}

func TestParseDockerfileHardeningDefaults(t *testing.T) {
	p := filepath.Join(t.TempDir(), "Dockerfile")
	os.WriteFile(p, []byte(`LABEL ctf.name="A" ctf.flag_hash="h" ctf.points="10"`), 0o644)
	m := parseDockerfile(p, "d")
	if m.profile != "standard" || len(m.caps) != 0 || !m.noNewPrivileges || len(m.tmpfs) != 0 {
		t.Fatalf("a lab without security labels runs standard with no exceptions: %+v", m)
	}
}

func TestParseDockerfileHardeningLabels(t *testing.T) {
	p := filepath.Join(t.TempDir(), "Dockerfile")
	os.WriteFile(p, []byte(`LABEL ctf.name="A" ctf.flag_hash="h" ctf.points="10" \
  ctf.security_profile="STRICT" ctf.caps="setuid, CAP_SETGID,SYS_ADMIN,net_raw" \
  ctf.no_new_privileges="false" ctf.tmpfs="/app/uploads,/proc,relative"
`), 0o644)
	m := parseDockerfile(p, "d")
	if m.profile != "strict" || m.noNewPrivileges {
		t.Errorf("profile=%q nnp=%v", m.profile, m.noNewPrivileges)
	}
	if fmt.Sprint(m.caps) != "[SETGID SETUID]" {
		t.Errorf("caps = %v: allowlisted ones kept, SYS_ADMIN/NET_RAW dropped", m.caps)
	}
	if fmt.Sprint(m.tmpfs) != "[/app/uploads]" {
		t.Errorf("tmpfs = %v: invalid paths dropped", m.tmpfs)
	}

	os.WriteFile(p, []byte(`LABEL ctf.name="A" ctf.flag_hash="h" ctf.points="10" ctf.security_profile="privileged"`), 0o644)
	if m := parseDockerfile(p, "d"); m.profile != "standard" {
		t.Errorf("unknown profile must fall back to standard, got %q", m.profile)
	}
}

func TestSyncStoresHardeningAndKeepsShared(t *testing.T) {
	conn := testutil.DB(t)
	root := t.TempDir()
	slug := "scanh-" + filepath.Base(root)
	os.MkdirAll(filepath.Join(root, slug), 0o755)
	df := fmt.Sprintf(dockerfile, slug) + "LABEL ctf.caps=\"SETUID\" ctf.no_new_privileges=\"false\" ctf.tmpfs=\"/app/up\"\n"
	os.WriteFile(filepath.Join(root, slug, "Dockerfile"), []byte(df), 0o644)
	s := New(conn, root)
	ctx := context.Background()
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	// An admin shares the lab; the next boot's sync must not undo it.
	if _, err := conn.Exec(`UPDATE lab_templates SET shared = true WHERE docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	var row struct {
		Profile string `db:"security_profile"`
		Caps    string `db:"extra_caps"`
		NNP     bool   `db:"no_new_privileges"`
		Tmpfs   string `db:"tmpfs_paths"`
		Shared  bool   `db:"shared"`
	}
	if err := conn.Get(&row, `SELECT security_profile, extra_caps, no_new_privileges, tmpfs_paths, shared FROM lab_templates WHERE docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	if row.Profile != "standard" || row.Caps != "SETUID" || row.NNP || row.Tmpfs != "/app/up" || !row.Shared {
		t.Fatalf("%+v", row)
	}
}

func TestSyncUpsertsAndDeactivatesRemovedLabs(t *testing.T) {
	conn := testutil.DB(t)
	root := t.TempDir()
	slug := "scan-" + filepath.Base(root)
	os.MkdirAll(filepath.Join(root, slug), 0o755)
	os.WriteFile(filepath.Join(root, slug, "Dockerfile"), []byte(fmt.Sprintf(dockerfile, slug)), 0o644)
	s := New(conn, root)
	ctx := context.Background()
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	var row struct {
		Difficulty string `db:"difficulty"`
		Max        int    `db:"max_time_minutes"`
		Active     bool   `db:"is_active"`
		Points     int    `db:"points"`
	}
	q := `SELECT t.difficulty, t.max_time_minutes, t.is_active, f.points FROM lab_templates t JOIN flags f ON f.template_id = t.id WHERE t.docker_image = $1`
	if err := conn.Get(&row, q, slug); err != nil {
		t.Fatal(err)
	}
	if row.Difficulty != "hard" || row.Max != 15 || !row.Active || row.Points != 250 {
		t.Fatalf("%+v", row)
	}
	// Removing the lab directory deactivates the template on the next sync.
	os.RemoveAll(filepath.Join(root, slug))
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	if err := conn.Get(&row, q, slug); err != nil || row.Active {
		t.Fatalf("lab should be deactivated: %+v %v", row, err)
	}
}

func TestParseDockerfileFlagBase(t *testing.T) {
	p := filepath.Join(t.TempDir(), "Dockerfile")
	os.WriteFile(p, []byte(`LABEL ctf.name="A" ctf.flag_hash="h" ctf.points="10" ctf.flag_base="CTF{b4se}"`), 0o644)
	if m := parseDockerfile(p, "d"); m.flagMode != "dynamic" || m.flagBase == nil || *m.flagBase != "CTF{b4se}" {
		t.Fatalf("ctf.flag_base must make the lab dynamic: %+v", m)
	}
	os.WriteFile(p, []byte(`LABEL ctf.name="A" ctf.flag_hash="h" ctf.points="10"`), 0o644)
	if m := parseDockerfile(p, "d"); m.flagMode != "static" || m.flagBase != nil {
		t.Fatalf("without ctf.flag_base the lab stays static: %+v", m)
	}
}

// Phase 8C: a lab an admin disabled stays off after the next boot's sync; its metadata and points
// still follow the labels.
func TestSyncKeepsAdminDisabledLabOff(t *testing.T) {
	conn := testutil.DB(t)
	root := t.TempDir()
	slug := "scand-" + filepath.Base(root)
	os.MkdirAll(filepath.Join(root, slug), 0o755)
	os.WriteFile(filepath.Join(root, slug, "Dockerfile"), []byte(fmt.Sprintf(dockerfile, slug)), 0o644)
	s := New(conn, root)
	ctx := context.Background()
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`UPDATE lab_templates SET is_active = false, admin_disabled = true WHERE docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`UPDATE flags SET points = 1 WHERE template_id = (SELECT id FROM lab_templates WHERE docker_image = $1)`, slug); err != nil {
		t.Fatal(err)
	}
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	var row struct {
		Active   bool `db:"is_active"`
		Disabled bool `db:"admin_disabled"`
		Points   int  `db:"points"`
	}
	q := `SELECT t.is_active, t.admin_disabled, f.points FROM lab_templates t JOIN flags f ON f.template_id = t.id WHERE t.docker_image = $1`
	if err := conn.Get(&row, q, slug); err != nil {
		t.Fatal(err)
	}
	if row.Active || !row.Disabled || row.Points != 250 {
		t.Fatalf("disabled lab after sync: %+v (want inactive, disabled, points from the label)", row)
	}
	// Enabling it again (what PATCH is_active=true does) makes the next sync keep it on.
	if _, err := conn.Exec(`UPDATE lab_templates SET is_active = true, admin_disabled = false WHERE docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	if err := conn.Get(&row, q, slug); err != nil || !row.Active {
		t.Fatalf("re-enabled lab must stay active: %+v %v", row, err)
	}
}

// Phase 8C: a deleted lab whose folder is still there is left untouched: no reactivation, no new
// row, no new flag and no points change (points are retroactive in the ranking).
func TestSyncLeavesDeletedLabAlone(t *testing.T) {
	conn := testutil.DB(t)
	root := t.TempDir()
	slug := "scanx-" + filepath.Base(root)
	os.MkdirAll(filepath.Join(root, slug), 0o755)
	os.WriteFile(filepath.Join(root, slug, "Dockerfile"), []byte(fmt.Sprintf(dockerfile, slug)), 0o644)
	s := New(conn, root)
	ctx := context.Background()
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`UPDATE lab_templates SET is_active = false, deleted_at = now(), name = 'kept name' WHERE docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(`UPDATE flags SET points = 7 WHERE template_id = (SELECT id FROM lab_templates WHERE docker_image = $1)`, slug); err != nil {
		t.Fatal(err)
	}
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	var row struct {
		Rows   int    `db:"rows"`
		Flags  int    `db:"flags"`
		Active bool   `db:"active"`
		Name   string `db:"name"`
		Points int    `db:"points"`
	}
	if err := conn.Get(&row, `SELECT count(DISTINCT t.id) AS rows, count(f.id) AS flags, bool_or(t.is_active) AS active,
		max(t.name) AS name, max(f.points) AS points
		FROM lab_templates t LEFT JOIN flags f ON f.template_id = t.id WHERE t.docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	if row.Rows != 1 || row.Flags != 1 || row.Active || row.Name != "kept name" || row.Points != 7 {
		t.Fatalf("deleted lab was touched by the sync: %+v", row)
	}
}

// Phase 8G: HINTS.json (with commas inside a hint) and SOLUTION.md reach the template, round trip.
func TestSyncLoadsHintsJSONAndSolution(t *testing.T) {
	conn := testutil.DB(t)
	root := t.TempDir()
	slug := "scang-" + filepath.Base(root)
	dir := filepath.Join(root, slug)
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "Dockerfile"), []byte(fmt.Sprintf(dockerfile, slug)), 0o644)
	os.WriteFile(filepath.Join(dir, "HINTS.json"), []byte(`["Mira el formulario, sobre todo el campo id", "  ", "Prueba ' OR 1=1 --, y luego UNION"]`), 0o644)
	os.WriteFile(filepath.Join(dir, "SOLUTION.md"), []byte("# Guía\n\n1. paso\n"), 0o644)
	s := New(conn, root)
	ctx := context.Background()
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	var tpl models.LabTemplate
	if err := conn.Get(&tpl, `SELECT * FROM lab_templates WHERE docker_image = $1`, slug); err != nil {
		t.Fatal(err)
	}
	want := []string{"Mira el formulario, sobre todo el campo id", "Prueba ' OR 1=1 --, y luego UNION"}
	if len(tpl.Hints) != 2 || tpl.Hints[0] != want[0] || tpl.Hints[1] != want[1] {
		t.Fatalf("hints = %q, want %q", tpl.Hints, want)
	}
	if tpl.SolutionMD == nil || *tpl.SolutionMD != "# Guía\n\n1. paso\n" {
		t.Fatalf("solution_md = %v", tpl.SolutionMD)
	}
	var raw string
	conn.Get(&raw, `SELECT hints FROM lab_templates WHERE docker_image = $1`, slug)
	if raw[0] != '[' {
		t.Fatalf("hints must be stored as a JSON array, got %q", raw)
	}
	// Without HINTS.json the label is the fallback; an invalid HINTS.json is ignored the same way.
	os.Remove(filepath.Join(dir, "HINTS.json"))
	s.Sync(ctx)
	conn.Get(&tpl, `SELECT * FROM lab_templates WHERE docker_image = $1`, slug)
	if len(tpl.Hints) != 2 || tpl.Hints[0] != "one" || tpl.Hints[1] != "two" {
		t.Fatalf("label fallback: %q", tpl.Hints)
	}
	os.WriteFile(filepath.Join(dir, "HINTS.json"), []byte(`{"not": "an array"}`), 0o644)
	s.Sync(ctx)
	conn.Get(&tpl, `SELECT * FROM lab_templates WHERE docker_image = $1`, slug)
	if len(tpl.Hints) != 2 || tpl.Hints[0] != "one" {
		t.Fatalf("invalid HINTS.json must fall back to the label: %q", tpl.Hints)
	}
}

// An uploaded (reviewed-*) lab is not scanner-managed, but its guides are loaded into its template.
func TestSyncLoadsGuidesOfReviewedLabs(t *testing.T) {
	conn := testutil.DB(t)
	root := t.TempDir()
	dir := "reviewed-guides-" + filepath.Base(root)
	os.MkdirAll(filepath.Join(root, dir), 0o755)
	os.WriteFile(filepath.Join(root, dir, "Dockerfile"), []byte("FROM alpine\n"), 0o644)
	var id string
	if err := conn.Get(&id, `INSERT INTO lab_templates (name, docker_image, docker_context, generated_by, hints)
		VALUES ('Subido', $1, $1, 'review', 'vieja') RETURNING id`, dir); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Exec(`DELETE FROM lab_templates WHERE id = $1`, id) })
	s := New(conn, root)
	ctx := context.Background()
	// Without guide files nothing changes.
	s.Sync(ctx)
	var tpl models.LabTemplate
	conn.Get(&tpl, `SELECT * FROM lab_templates WHERE id = $1`, id)
	if len(tpl.Hints) != 1 || tpl.Hints[0] != "vieja" || tpl.SolutionMD != nil {
		t.Fatalf("%q %v", tpl.Hints, tpl.SolutionMD)
	}
	os.WriteFile(filepath.Join(root, dir, "HINTS.json"), []byte(`["a, b", "c"]`), 0o644)
	os.WriteFile(filepath.Join(root, dir, "SOLUTION.md"), []byte("sol"), 0o644)
	s.Sync(ctx)
	conn.Get(&tpl, `SELECT * FROM lab_templates WHERE id = $1`, id)
	if len(tpl.Hints) != 2 || tpl.Hints[0] != "a, b" || tpl.SolutionMD == nil || *tpl.SolutionMD != "sol" || !tpl.IsActive {
		t.Fatalf("%q %v active=%v", tpl.Hints, tpl.SolutionMD, tpl.IsActive)
	}
}
