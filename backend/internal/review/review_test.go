package review

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func makeZip(t *testing.T, files map[string]string) File {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range files {
		w, _ := zw.Create(name)
		w.Write([]byte(body))
	}
	zw.Close()
	return File{Name: "bundle.zip", MimeType: "application/zip", Data: buf.Bytes()}
}

func TestSafePath(t *testing.T) {
	for _, bad := range []string{"../etc/passwd", "a/../../b", "..", ""} {
		if _, err := safePath(bad); err == nil {
			t.Errorf("%q must be rejected", bad)
		}
	}
	if p, err := safePath(`/a\b/c.txt`); err != nil || p != "a/b/c.txt" {
		t.Errorf("got %q %v", p, err)
	}
}

func TestZipIsExpandedAndCommonRootStripped(t *testing.T) {
	z := makeZip(t, map[string]string{"chal/Dockerfile": "FROM x", "chal/src/app.py": "print(1)"})
	files, err := expandArchives([]File{z})
	if err != nil || len(files) != 2 {
		t.Fatalf("%v %v", files, err)
	}
	names := map[string]bool{}
	for _, f := range files {
		names[f.Name] = true
	}
	if !names["Dockerfile"] || !names["src/app.py"] {
		t.Fatalf("root not stripped: %v", names)
	}
}

func TestZipSlipRejected(t *testing.T) {
	z := makeZip(t, map[string]string{"../evil.sh": "x"})
	if _, err := expandArchives([]File{z}); err == nil {
		t.Fatal("zip-slip entry must be rejected")
	}
}

func TestValidateFiles(t *testing.T) {
	if err := validateFiles(nil, true); err == nil {
		t.Error("empty package must fail")
	}
	if err := validateFiles([]File{{Name: "app.py", Data: []byte("x")}}, true); err == nil || !strings.Contains(err.Error(), "Dockerfile") {
		t.Errorf("container challenge without Dockerfile must fail, got %v", err)
	}
	if err := validateFiles([]File{{Name: "sub/dockerfile", Data: []byte("x")}}, true); err != nil {
		t.Errorf("case-insensitive Dockerfile accepted: %v", err)
	}
	if err := validateFiles([]File{{Name: "doc.pdf", Data: []byte("x")}}, false); err != nil {
		t.Errorf("download challenges need no Dockerfile: %v", err)
	}
	big := File{Name: "Dockerfile", Data: make([]byte, 21*1024*1024)}
	if err := validateFiles([]File{big}, true); err == nil {
		t.Error("package over 20MB must fail")
	}
}

func TestSlug(t *testing.T) {
	if got := slug("Reto Web: Nandu 2!"); got != "reto-web-nandu-2" {
		t.Errorf("got %q", got)
	}
	if slug("???") != "challenge" {
		t.Error("fallback slug")
	}
}
