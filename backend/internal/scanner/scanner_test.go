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
