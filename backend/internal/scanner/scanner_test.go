package scanner

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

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
