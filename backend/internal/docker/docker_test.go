package docker

import (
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

func TestParseMemory(t *testing.T) {
	for in, want := range map[string]int64{"128m": 128 << 20, "1g": 1 << 30, "512M": 512 << 20, "bad": 256 << 20} {
		if got := ParseMemory(in); got != want {
			t.Errorf("ParseMemory(%q) = %d, want %d", in, got, want)
		}
	}
}
