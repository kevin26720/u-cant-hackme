package review

import (
	"bytes"
	"context"
	"errors"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"ctf-platform/backend/internal/labs"
	"ctf-platform/backend/internal/labstore"
)

func formRequest(t *testing.T, fields map[string]string) *http.Request {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for k, v := range fields {
		mw.WriteField(k, v)
	}
	fw, _ := mw.CreateFormFile("files", "Dockerfile")
	fw.Write([]byte("FROM alpine:3.22\n"))
	mw.Close()
	r := httptest.NewRequest(http.MethodPost, "/", &buf)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	return r
}

func validFields() map[string]string {
	return map[string]string{"name": "Reto", "difficulty": "easy", "max_time_minutes": "30", "flag": "CTF{abcdef}",
		"points": "100", "docker_image": "ctf-reto:1.0", "delivery_mode": "container", "description": "Descripción con tildes: ñandú"}
}

func TestParseFormRejectsBeforeTheReview(t *testing.T) {
	if _, files, err := ParseForm(formRequest(t, validFields())); err != nil || len(files) != 1 {
		t.Fatalf("valid form: %v (%d files)", err, len(files))
	}
	cases := map[string]func(map[string]string){
		"container without docker_image": func(f map[string]string) { delete(f, "docker_image") },
		"description in Latin-1":         func(f map[string]string) { f["description"] = "todav\xeda en construcci\xf3n" },
		"name in Latin-1":                func(f map[string]string) { f["name"] = "Se\xf1al" },
		"bad delivery mode":              func(f map[string]string) { f["delivery_mode"] = "ftp" },
		"no delivery mode":               func(f map[string]string) { delete(f, "delivery_mode") },
		"unknown icon":                   func(f map[string]string) { f["icon"] = "dragon" },
	}
	for name, mut := range cases {
		f := validFields()
		mut(f)
		if _, _, err := ParseForm(formRequest(t, f)); httpStatus(err) != http.StatusBadRequest {
			t.Errorf("%s: want 400, got %v", name, err)
		}
	}
	// The icon is optional; a known one is kept in the request.
	f0 := validFields()
	f0["icon"] = "skull"
	if req, _, err := ParseForm(formRequest(t, f0)); err != nil || req.Icon != "skull" {
		t.Errorf("icon skull: %q %v", req.Icon, err)
	}
	if req, _, err := ParseForm(formRequest(t, validFields())); err != nil || req.Icon != "" {
		t.Errorf("no icon: %q %v", req.Icon, err)
	}
	// A download challenge needs no docker_image.
	f := validFields()
	delete(f, "docker_image")
	f["delivery_mode"] = "download"
	if _, _, err := ParseForm(formRequest(t, f)); err != nil {
		t.Errorf("download without docker_image: %v", err)
	}
}

// memObjects is a minimal in-memory labstore.ObjectStore.
type memObjects struct {
	mu   sync.Mutex
	objs map[string][]byte
}

var errMissing = errors.New("missing")

func (m *memObjects) Get(_ context.Context, k string) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if b, ok := m.objs[k]; ok {
		return b, nil
	}
	return nil, errMissing
}
func (m *memObjects) Put(_ context.Context, k string, d []byte, _ string, _ map[string]string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.objs[k] = d
	return nil
}
func (m *memObjects) List(_ context.Context, prefix string, recursive bool) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []string
	seen := map[string]bool{}
	for k := range m.objs {
		if !strings.HasPrefix(k, prefix) {
			continue
		}
		rest := k[len(prefix):]
		if !recursive {
			if i := strings.Index(rest, "/"); i >= 0 {
				rest = rest[:i+1]
			}
		}
		if !seen[prefix+rest] {
			seen[prefix+rest] = true
			out = append(out, prefix+rest)
		}
	}
	return out, nil
}
func (m *memObjects) Remove(_ context.Context, k string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.objs, k)
	return nil
}

func TestUnpublishRemovesTheFilesOfAFailedPublication(t *testing.T) {
	mem := &memObjects{objs: map[string][]byte{}}
	store := labstore.New(mem, t.TempDir(), func(err error) bool { return errors.Is(err, errMissing) })
	s := &Service{store: store}
	ctx := context.Background()
	name := "reviewed-reto-12345678"
	if _, err := store.Publish(ctx, name, []labstore.File{{Path: "Dockerfile", Data: []byte("FROM alpine:3.22\n")}}); err != nil {
		t.Fatal(err)
	}
	mem.objs["challenges/reviewed-dl-1/a.txt"] = []byte("a")
	mem.objs["challenges/reviewed-dl-10/b.txt"] = []byte("b")
	prefix := "challenges/reviewed-dl-1"
	s.unpublish(ctx, labs.TemplateInput{DockerContext: &name})
	s.unpublish(ctx, labs.TemplateInput{ArtifactPrefix: &prefix})
	for k := range mem.objs {
		if k != "challenges/reviewed-dl-10/b.txt" {
			t.Errorf("left after unpublish: %s", k)
		}
	}
	if len(mem.objs) != 1 {
		t.Errorf("the neighbouring prefix must survive: %v", mem.objs)
	}
}
