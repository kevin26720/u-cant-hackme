package docker

import (
	"archive/tar"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func writeCtx(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, body := range files {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestContextTagIsStableForIdenticalContent(t *testing.T) {
	a := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app/main.py": "print(1)\n"})
	b := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app/main.py": "print(1)\n"})
	ta, err := ContextTag(a)
	if err != nil {
		t.Fatal(err)
	}
	tb, _ := ContextTag(b)
	if ta != tb || len(ta) != 12 {
		t.Fatalf("same content must give the same 12-char tag, got %q vs %q", ta, tb)
	}
}

func TestContextTagChangesWithContent(t *testing.T) {
	a := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app.py": "print(1)\n"})
	b := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app.py": "print(2)\n"})
	ta, _ := ContextTag(a)
	tb, _ := ContextTag(b)
	if ta == tb {
		t.Fatal("different content must give a different tag, or a patched lab would keep running the old image")
	}
}

// Phase 8G: the hints and the writeup are not part of the image, so editing them must not rebuild it,
// while the lab store's hash (TreeHash) must still notice the edit.
func TestContextTagIgnoresGuideFiles(t *testing.T) {
	base := map[string]string{"Dockerfile": "FROM alpine\nCOPY . /app\n", "app.py": "print(1)\n"}
	a := writeCtx(t, base)
	with := map[string]string{"SOLUTION.md": "# guía\n", "HINTS.json": `["una, con coma"]`}
	for k, v := range base {
		with[k] = v
	}
	b := writeCtx(t, with)
	with["SOLUTION.md"] = "# otra guía\n"
	c := writeCtx(t, with)
	ta, _ := ContextTag(a)
	tb, _ := ContextTag(b)
	tc, _ := ContextTag(c)
	if ta != tb || tb != tc {
		t.Fatalf("guide files must not change the image tag: %s %s %s", ta, tb, tc)
	}
	hb, _ := TreeHash(b)
	hc, _ := TreeHash(c)
	if hb == hc {
		t.Fatal("TreeHash must change when SOLUTION.md changes (the lab store syncs on it)")
	}
	// A file with the same name below the root is ordinary content.
	d := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app.py": "print(1)\n", "docs/SOLUTION.md": "x"})
	e := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app.py": "print(1)\n", "docs/SOLUTION.md": "y"})
	td, _ := ContextTag(d)
	te, _ := ContextTag(e)
	if td == te {
		t.Fatal("only the root guide files are excluded")
	}
}

func TestTarDirExcludesGuideFiles(t *testing.T) {
	dir := writeCtx(t, map[string]string{"Dockerfile": "FROM alpine\n", "app.py": "x", "SOLUTION.md": "s",
		"HINTS.json": "[]", "hints.json": "[]", "sub/HINTS.json": "[]"})
	r, err := tarDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	tr := tar.NewReader(r)
	got := map[string]bool{}
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		got[h.Name] = true
	}
	for _, n := range []string{"SOLUTION.md", "HINTS.json", "hints.json"} {
		if got[n] {
			t.Errorf("%s must not be in the build context", n)
		}
	}
	for _, n := range []string{"Dockerfile", "app.py", "sub/HINTS.json"} {
		if !got[n] {
			t.Errorf("%s missing from the build context", n)
		}
	}
}

func TestParseMemory(t *testing.T) {
	for in, want := range map[string]int64{"128m": 128 << 20, "1g": 1 << 30, "512M": 512 << 20, "bad": 256 << 20} {
		if got := ParseMemory(in); got != want {
			t.Errorf("ParseMemory(%q) = %d, want %d", in, got, want)
		}
	}
}
