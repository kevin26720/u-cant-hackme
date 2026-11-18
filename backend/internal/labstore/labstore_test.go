package labstore

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"

	"ctf-platform/backend/internal/docker"
)

var errNoKey = errors.New("no such key")

// memStore is an in-memory ObjectStore.
type memStore struct {
	mu   sync.Mutex
	objs map[string][]byte
	meta map[string]map[string]string
	fail bool // every call fails (object store down)
}

func newMem() *memStore {
	return &memStore{objs: map[string][]byte{}, meta: map[string]map[string]string{}}
}

func (m *memStore) Get(_ context.Context, key string) ([]byte, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail {
		return nil, errors.New("connection refused")
	}
	b, ok := m.objs[key]
	if !ok {
		return nil, errNoKey
	}
	return append([]byte(nil), b...), nil
}

func (m *memStore) Put(_ context.Context, key string, data []byte, _ string, meta map[string]string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail {
		return errors.New("connection refused")
	}
	m.objs[key] = append([]byte(nil), data...)
	m.meta[key] = meta
	return nil
}

func (m *memStore) List(_ context.Context, prefix string, recursive bool) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail {
		return nil, errors.New("connection refused")
	}
	seen := map[string]bool{}
	var out []string
	for k := range m.objs {
		if !strings.HasPrefix(k, prefix) {
			continue
		}
		if !recursive {
			if i := strings.Index(k[len(prefix):], "/"); i >= 0 {
				k = k[:len(prefix)+i+1]
			}
		}
		if !seen[k] {
			seen[k] = true
			out = append(out, k)
		}
	}
	sort.Strings(out)
	return out, nil
}

func (m *memStore) Remove(_ context.Context, key string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.fail {
		return errors.New("connection refused")
	}
	delete(m.objs, key)
	return nil
}

func newStore(t *testing.T) (*Store, *memStore) {
	t.Helper()
	mem := newMem()
	return New(mem, t.TempDir(), func(err error) bool { return errors.Is(err, errNoKey) }), mem
}

// writeTree builds a lab whose names break a naive full-path sort (a, a-b, a.txt, a/b) and whose
// modes are mixed, including a nested 0700 directory and an executable script.
func writeTree(t *testing.T, dir string) {
	t.Helper()
	files := map[string]os.FileMode{
		"Dockerfile": 0o644, "a.txt": 0o644, "a-b": 0o600, "a/b": 0o644, "a/c/run.sh": 0o755,
		"z/secret/key": 0o400, "wide.txt": 0o777,
	}
	for p, mode := range files {
		full := filepath.Join(dir, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("content of "+p), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chmod(full, mode); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Chmod(filepath.Join(dir, "z", "secret"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(filepath.Join(dir, "a"), 0o775); err != nil {
		t.Fatal(err)
	}
}

func TestPublishDirMaterializeKeepsContextTag(t *testing.T) {
	s, mem := newStore(t)
	src := t.TempDir()
	writeTree(t, src)
	want, err := docker.ContextTag(src)
	if err != nil {
		t.Fatal(err)
	}
	m, changed, err := s.PublishDir(context.Background(), "lab-one", src, true)
	if err != nil || !changed {
		t.Fatalf("publish: changed=%v err=%v", changed, err)
	}
	if m.Tag != want {
		t.Fatalf("manifest tag %s, source tag %s", m.Tag, want)
	}
	if got := mem.meta["labs/lab-one/a/c/run.sh"]["mode"]; got != "755" {
		t.Fatalf("mode metadata of run.sh = %q, want 755", got)
	}
	if err := s.Materialize(context.Background(), "lab-one"); err != nil {
		t.Fatal(err)
	}
	got, err := docker.ContextTag(filepath.Join(s.Root(), "lab-one"))
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("materialised tag %s, source tag %s", got, want)
	}
	if fi, _ := os.Stat(filepath.Join(s.Root(), "lab-one", "z", "secret")); fi.Mode().Perm() != 0o700 {
		t.Fatalf("nested directory mode %v, want 0700", fi.Mode().Perm())
	}
	// Second publish of the same tree: nothing uploaded.
	if _, changed, err := s.PublishDir(context.Background(), "lab-one", src, true); err != nil || changed {
		t.Fatalf("republish unchanged: changed=%v err=%v", changed, err)
	}
}

func TestMaterializeReplacesChangedTreeAndRemovedFiles(t *testing.T) {
	s, mem := newStore(t)
	ctx := context.Background()
	src := t.TempDir()
	writeTree(t, src)
	if _, _, err := s.PublishDir(ctx, "lab", src, true); err != nil {
		t.Fatal(err)
	}
	if err := s.Materialize(ctx, "lab"); err != nil {
		t.Fatal(err)
	}
	// The lab changes: one file removed (inside a read-only directory), one edited.
	if err := os.Chmod(filepath.Join(src, "z", "secret"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(filepath.Join(src, "z")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "a.txt"), []byte("new"), 0o644); err != nil {
		t.Fatal(err)
	}
	m, changed, err := s.PublishDir(ctx, "lab", src, true)
	if err != nil || !changed {
		t.Fatalf("republish: changed=%v err=%v", changed, err)
	}
	if _, ok := mem.objs["labs/lab/z/secret/key"]; ok {
		t.Fatal("object of a removed file is still in the store")
	}
	if err := s.Materialize(ctx, "lab"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(s.Root(), "lab", "z")); !os.IsNotExist(err) {
		t.Fatal("removed directory is still in the cache")
	}
	if tag, _ := docker.ContextTag(filepath.Join(s.Root(), "lab")); tag != m.Tag {
		t.Fatalf("cache tag %s, manifest %s", tag, m.Tag)
	}
}

func TestPublishUploadDefaultsAndRefusesOverwrite(t *testing.T) {
	s, _ := newStore(t)
	ctx := context.Background()
	files := []File{{Path: "Dockerfile", Data: []byte("FROM x")}, {Path: "app/main.py", Data: []byte("print(1)")},
		{Path: "start.sh", Data: []byte("#!/bin/sh"), Mode: 0o755}}
	m, err := s.Publish(ctx, "reviewed-x-1234", files)
	if err != nil {
		t.Fatal(err)
	}
	modes := map[string]os.FileMode{}
	for _, e := range m.Entries {
		modes[e.Path] = os.FileMode(e.Mode)
	}
	if modes["Dockerfile"] != 0o644 || modes["start.sh"] != 0o755 || modes["app"] != os.ModeDir|0o755 {
		t.Fatalf("modes: %v", modes)
	}
	if _, err := s.Publish(ctx, "reviewed-x-1234", files); !errors.Is(err, ErrExists) {
		t.Fatalf("second upload: err=%v, want ErrExists", err)
	}
	// Nothing left in the staging area, and no staging tree is a top-level directory.
	if labs := s.LocalLabs(); len(labs) != 0 {
		t.Fatalf("staging leaked into the cache: %v", labs)
	}
}

func TestRejectsBadPaths(t *testing.T) {
	s, mem := newStore(t)
	ctx := context.Background()
	for _, p := range []string{"../evil", "/etc/passwd", "a/../../b", ManifestName, ""} {
		if _, err := s.Publish(ctx, "lab", []File{{Path: p, Data: []byte("x")}}); err == nil {
			t.Fatalf("path %q accepted", p)
		}
	}
	for _, name := range []string{"../x", ".hidden", "Upper", "a/b", ""} {
		if _, err := s.Publish(ctx, name, nil); err == nil {
			t.Fatalf("context %q accepted", name)
		}
	}
	// A tampered manifest in the object store is refused when materialising.
	bad, _ := json.Marshal(Manifest{Context: "lab", Tag: "abc", Entries: []Entry{{Path: "../../escape", Mode: 0o644, Size: 1}}})
	mem.objs["labs/lab/.manifest.json"] = bad
	mem.objs["labs/lab/../../escape"] = []byte("x")
	if err := s.Materialize(ctx, "lab"); err == nil {
		t.Fatal("manifest with a traversal path was materialised")
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(s.Root()), "escape")); err == nil {
		t.Fatal("file written outside the cache")
	}
}

func TestSyncAllRemovesExtrasKeepsInternal(t *testing.T) {
	s, _ := newStore(t)
	ctx := context.Background()
	src := t.TempDir()
	writeTree(t, src)
	if _, _, err := s.PublishDir(ctx, "kept", src, true); err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{"gone-lab", ".labstore/other", "_template"} {
		if err := os.MkdirAll(filepath.Join(s.Root(), d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(s.Root(), "gone-lab", "Dockerfile"), []byte("FROM x"), 0o644); err != nil {
		t.Fatal(err)
	}
	st, err := s.SyncAll(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if st.Labs != 1 || st.Written != 1 || st.Removed != 1 || len(st.Failed) != 0 {
		t.Fatalf("stats %+v", st)
	}
	if _, err := os.Stat(filepath.Join(s.Root(), "gone-lab")); !os.IsNotExist(err) {
		t.Fatal("unpublished lab still in the cache")
	}
	if _, err := os.Stat(filepath.Join(s.Root(), ".labstore", "other")); err != nil {
		t.Fatal("internal directory was removed")
	}
	if _, err := os.Stat(filepath.Join(s.Root(), "_template")); err != nil {
		t.Fatal("_template (not a lab name) was removed")
	}
	// Second run: nothing to write.
	if st, err := s.SyncAll(ctx); err != nil || st.Unchanged != 1 || st.Written != 0 {
		t.Fatalf("second sync: %+v %v", st, err)
	}
}

func TestSyncAllDeletesNothingWhenStoreEmptyOrDown(t *testing.T) {
	s, mem := newStore(t)
	ctx := context.Background()
	if err := os.MkdirAll(filepath.Join(s.Root(), "local-lab"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(s.Root(), "local-lab", "Dockerfile"), []byte("FROM x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SyncAll(ctx); !errors.Is(err, ErrEmpty) {
		t.Fatalf("empty store: err=%v, want ErrEmpty", err)
	}
	mem.fail = true
	if _, err := s.SyncAll(ctx); err == nil {
		t.Fatal("store down: no error")
	}
	if len(s.LocalLabs()) != 1 {
		t.Fatal("local lab removed although the store was empty or down")
	}
	// Store down, local copy present: Materialize keeps the copy.
	if err := s.Materialize(ctx, "local-lab"); err != nil {
		t.Fatalf("materialize with store down and a local copy: %v", err)
	}
	// Store down, no local copy: error.
	if err := s.Materialize(ctx, "missing-lab"); err == nil {
		t.Fatal("materialize of a missing lab with the store down: no error")
	}
}

func TestRemove(t *testing.T) {
	s, mem := newStore(t)
	ctx := context.Background()
	src := t.TempDir()
	writeTree(t, src)
	if _, _, err := s.PublishDir(ctx, "doomed", src, true); err != nil {
		t.Fatal(err)
	}
	if err := s.Materialize(ctx, "doomed"); err != nil {
		t.Fatal(err)
	}
	if err := s.Remove(ctx, "doomed"); err != nil {
		t.Fatal(err)
	}
	if len(mem.objs) != 0 {
		t.Fatalf("objects left: %d", len(mem.objs))
	}
	if _, err := os.Stat(filepath.Join(s.Root(), "doomed")); !os.IsNotExist(err) {
		t.Fatal("cache directory left (it had a read-only subdirectory)")
	}
	if ok, err := s.Exists(ctx, "doomed"); ok || err != nil {
		t.Fatalf("exists after remove: %v %v", ok, err)
	}
}

func TestRemovePrefixOnlyTouchesThatChallenge(t *testing.T) {
	s, mem := newStore(t)
	ctx := context.Background()
	for _, k := range []string{"challenges/foo/a.zip", "challenges/foo/sub/b.txt", "challenges/foo-2/c.zip", "labs/foo/Dockerfile"} {
		mem.objs[k] = []byte("x")
	}
	n, err := s.RemovePrefix(ctx, "challenges/foo/")
	if err != nil || n != 2 {
		t.Fatalf("removed %d, err %v; want 2", n, err)
	}
	for _, k := range []string{"challenges/foo-2/c.zip", "labs/foo/Dockerfile"} {
		if _, ok := mem.objs[k]; !ok {
			t.Errorf("%s must survive", k)
		}
	}
	for _, bad := range []string{"challenges/foo", "challenges/", "labs/foo/", "/challenges/foo/", "challenges/../labs/"} {
		if _, err := s.RemovePrefix(ctx, bad); err == nil {
			t.Errorf("prefix %q must be refused", bad)
		}
	}
}
