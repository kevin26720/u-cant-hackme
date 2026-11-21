// Package labstore keeps the files of every container challenge in MinIO (the source of truth) and
// materialises them into LABS_PATH (a local cache, the `labs_data` volume) where the scanner reads the
// labels and Docker builds the images.
//
// Layout in the bucket:
//
//	labs/<context>/<path>          one object per regular file (user metadata "mode", octal)
//	labs/<context>/.manifest.json  every entry (files and directories) with its mode, and the
//	                               docker.TreeHash of the tree
//
// The mode of every entry is kept because it is part of docker.TreeHash and docker.ContextTag (the image cache key):
// a materialised tree hashes exactly like the tree that was published, so moving the platform to a
// new volume rebuilds no image. The manifest is written last: a context without a manifest does not
// exist for readers.
package labstore

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"ctf-platform/backend/internal/docker"
)

const (
	// Prefix of every lab object in the bucket.
	Prefix = "labs/"
	// ManifestName is the manifest object of a context (labs/<context>/.manifest.json).
	ManifestName = ".manifest.json"
	// internalDir under the cache root holds staging/temporary trees. It is nested one level down
	// (.labstore/tmp/<x>) so that no temporary tree is a direct child of the root: the scanner treats
	// any top-level directory with a Dockerfile as a lab.
	internalDir = ".labstore"
)

var (
	// ErrNotFound: the context has no manifest in the bucket.
	ErrNotFound = errors.New("labstore: lab not found in the object store")
	// ErrExists: Publish without overwrite on a context that already exists.
	ErrExists = errors.New("labstore: lab already exists in the object store")
	// ErrEmpty: SyncAll found no lab in the bucket (nothing is deleted from the cache then).
	ErrEmpty = errors.New("labstore: the object store holds no lab")

	contextRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,127}$`)
)

// ObjectStore is the part of storage.Minio that labstore uses (a fake in the tests).
type ObjectStore interface {
	Get(ctx context.Context, key string) ([]byte, error)
	Put(ctx context.Context, key string, data []byte, contentType string, meta map[string]string) error
	List(ctx context.Context, prefix string, recursive bool) ([]string, error)
	Remove(ctx context.Context, key string) error
}

// Entry is one file or directory of a lab. Mode is the os.FileMode as Go reports it (the directory
// bit included), the same value docker.TreeHash hashes.
type Entry struct {
	Path string `json:"path"`
	Mode uint32 `json:"mode"`
	Size int64  `json:"size,omitempty"`
}

func (e Entry) dir() bool { return os.FileMode(e.Mode).IsDir() }

// Manifest describes one published lab.
type Manifest struct {
	Context string  `json:"context"`
	Tag     string  `json:"tag"` // docker.TreeHash of the tree
	Entries []Entry `json:"entries"`
}

// File is one file of an upload (review, admin, generator). Mode 0 means 0644.
type File struct {
	Path string
	Data []byte
	Mode os.FileMode
}

// Store publishes labs to the object store and materialises them under root.
type Store struct {
	objects  ObjectStore
	root     string
	notFound func(error) bool

	mu    sync.Mutex
	locks map[string]*sync.Mutex
}

// New returns a Store. notFound tells a "no such object" error apart from any other error.
func New(objects ObjectStore, root string, notFound func(error) bool) *Store {
	return &Store{objects: objects, root: root, notFound: notFound, locks: map[string]*sync.Mutex{}}
}

// Root is the cache directory (LABS_PATH).
func (s *Store) Root() string { return s.root }

// ValidContext reports whether name can be a lab context (lower-case slug, no dot, no slash).
func ValidContext(name string) bool { return contextRe.MatchString(name) }

func (s *Store) lock(name string) func() {
	s.mu.Lock()
	l, ok := s.locks[name]
	if !ok {
		l = &sync.Mutex{}
		s.locks[name] = l
	}
	s.mu.Unlock()
	l.Lock()
	return l.Unlock
}

func objectKey(name, rel string) string { return Prefix + name + "/" + rel }
func manifestKey(name string) string    { return objectKey(name, ManifestName) }

// cleanRel validates a relative, slash-separated path inside a lab.
func cleanRel(p string) (string, error) {
	p = strings.ReplaceAll(p, "\\", "/")
	if p == "" || strings.ContainsRune(p, 0) || strings.HasPrefix(p, "/") {
		return "", fmt.Errorf("invalid path %q", p)
	}
	c := path.Clean(p)
	if c == "." || c == ".." || strings.HasPrefix(c, "../") || c != strings.TrimSuffix(p, "/") {
		return "", fmt.Errorf("invalid path %q", p)
	}
	return c, nil
}

// Manifest returns the manifest of a lab, or ErrNotFound.
func (s *Store) Manifest(ctx context.Context, name string) (*Manifest, error) {
	if !ValidContext(name) {
		return nil, fmt.Errorf("invalid lab context %q", name)
	}
	b, err := s.objects.Get(ctx, manifestKey(name))
	if err != nil {
		if s.notFound(err) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var m Manifest
	if err := json.Unmarshal(b, &m); err != nil {
		return nil, fmt.Errorf("lab %s: bad manifest: %w", name, err)
	}
	if m.Context != name || m.Tag == "" {
		return nil, fmt.Errorf("lab %s: manifest does not match its key", name)
	}
	return &m, nil
}

// Exists reports whether the lab has a manifest in the object store.
func (s *Store) Exists(ctx context.Context, name string) (bool, error) {
	_, err := s.Manifest(ctx, name)
	if errors.Is(err, ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}

// Names lists the labs that have a manifest in the object store.
func (s *Store) Names(ctx context.Context) ([]string, error) {
	keys, err := s.objects.List(ctx, Prefix, false)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, k := range keys {
		name := strings.TrimSuffix(strings.TrimPrefix(k, Prefix), "/")
		if !ValidContext(name) || !strings.HasSuffix(k, "/") {
			continue
		}
		ok, err := s.Exists(ctx, name)
		if err != nil {
			return nil, err
		}
		if ok {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	return names, nil
}

// Publish stores an uploaded lab (review, admin upload, generator). Files are written to a staging
// tree first, so the published modes and tag are exactly those of a real directory. Fails with
// ErrExists when the lab already exists (uploads never overwrite).
func (s *Store) Publish(ctx context.Context, name string, files []File) (*Manifest, error) {
	if !ValidContext(name) {
		return nil, fmt.Errorf("invalid lab context %q", name)
	}
	stage, err := s.tempDir(name)
	if err != nil {
		return nil, err
	}
	defer removeTree(stage)
	for _, f := range files {
		rel, err := cleanRel(f.Path)
		if err != nil {
			return nil, err
		}
		target := filepath.Join(stage, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return nil, err
		}
		if err := os.WriteFile(target, f.Data, 0o600); err != nil {
			return nil, err
		}
		mode := f.Mode.Perm()
		if mode == 0 {
			mode = 0o644
		}
		if err := os.Chmod(target, mode); err != nil {
			return nil, err
		}
	}
	// Directories created above: 0755 whatever the umask.
	err = filepath.Walk(stage, func(p string, info os.FileInfo, err error) error {
		if err != nil || p == stage || !info.IsDir() {
			return err
		}
		return os.Chmod(p, 0o755)
	})
	if err != nil {
		return nil, err
	}
	m, _, err := s.PublishDir(ctx, name, stage, false)
	return m, err
}

// PublishDir stores the tree at dir as lab name. With overwrite, an existing lab is replaced (objects
// that are no longer part of it are deleted); an unchanged lab is not uploaded again (changed=false).
func (s *Store) PublishDir(ctx context.Context, name, dir string, overwrite bool) (m *Manifest, changed bool, err error) {
	if !ValidContext(name) {
		return nil, false, fmt.Errorf("invalid lab context %q", name)
	}
	unlock := s.lock(name)
	defer unlock()

	var entries []Entry
	err = filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil || rel == "." {
			return err
		}
		rel = filepath.ToSlash(rel)
		if rel == ManifestName {
			return fmt.Errorf("%s: a lab may not contain a file named %s", name, ManifestName)
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return fmt.Errorf("%s: %s is not a regular file or directory", name, rel)
		}
		e := Entry{Path: rel, Mode: uint32(info.Mode())}
		if info.Mode().IsRegular() {
			e.Size = info.Size()
		}
		entries = append(entries, e)
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	tag, err := docker.TreeHash(dir)
	if err != nil {
		return nil, false, err
	}
	m = &Manifest{Context: name, Tag: tag, Entries: entries}

	old, err := s.Manifest(ctx, name)
	switch {
	case errors.Is(err, ErrNotFound):
		old = nil
	case err != nil:
		return nil, false, err
	case !overwrite:
		return nil, false, fmt.Errorf("%w: %s", ErrExists, name)
	case old.Tag == m.Tag && sameEntries(old.Entries, m.Entries):
		return old, false, nil
	}

	keep := map[string]bool{manifestKey(name): true}
	for _, e := range entries {
		if e.dir() {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(e.Path)))
		if err != nil {
			return nil, false, err
		}
		key := objectKey(name, e.Path)
		keep[key] = true
		meta := map[string]string{"mode": fmt.Sprintf("%o", os.FileMode(e.Mode).Perm())}
		if err := s.objects.Put(ctx, key, data, "", meta); err != nil {
			return nil, false, err
		}
	}
	b, _ := json.MarshalIndent(m, "", "  ")
	if err := s.objects.Put(ctx, manifestKey(name), b, "application/json", nil); err != nil {
		return nil, false, err
	}
	if old != nil {
		keys, err := s.objects.List(ctx, Prefix+name+"/", true)
		if err != nil {
			return nil, false, err
		}
		for _, k := range keys {
			if !keep[k] {
				if err := s.objects.Remove(ctx, k); err != nil {
					return nil, false, err
				}
			}
		}
	}
	return m, true, nil
}

func sameEntries(a, b []Entry) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// Materialize makes root/<name> hold the published tree. It does nothing when the local tree
// already hashes like the manifest. When the object store cannot be read but a local copy exists,
// it logs a warning and keeps the local copy (the cache keeps the platform working).
func (s *Store) Materialize(ctx context.Context, name string) error {
	_, err := s.materialize(ctx, name)
	return err
}

func (s *Store) materialize(ctx context.Context, name string) (written bool, err error) {
	if !ValidContext(name) {
		return false, fmt.Errorf("invalid lab context %q", name)
	}
	unlock := s.lock(name)
	defer unlock()

	local := filepath.Join(s.root, name)
	_, statErr := os.Stat(filepath.Join(local, "Dockerfile"))
	haveLocal := statErr == nil

	m, err := s.Manifest(ctx, name)
	if err != nil {
		if haveLocal {
			slog.Warn("lab files not readable from the object store; using the local copy", "lab", name, "err", err)
			return false, nil
		}
		return false, fmt.Errorf("lab %s: %w", name, err)
	}
	if haveLocal {
		if tag, err := docker.TreeHash(local); err == nil && tag == m.Tag {
			return false, nil
		}
	}

	tmp, err := s.tempDir(name)
	if err != nil {
		return false, err
	}
	defer removeTree(tmp) // no-op once renamed

	// 1. Contents, everything owner-writable while writing.
	for _, e := range m.Entries {
		rel, err := cleanRel(e.Path)
		if err != nil || rel == ManifestName {
			return false, fmt.Errorf("lab %s: manifest has an invalid path %q", name, e.Path)
		}
		target := filepath.Join(tmp, filepath.FromSlash(rel))
		if e.dir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return false, err
			}
			continue
		}
		if !os.FileMode(e.Mode).IsRegular() {
			return false, fmt.Errorf("lab %s: %s is not a regular file", name, rel)
		}
		data, err := s.objects.Get(ctx, objectKey(name, rel))
		if err != nil {
			return false, fmt.Errorf("lab %s: %s: %w", name, rel, err)
		}
		if int64(len(data)) != e.Size {
			return false, fmt.Errorf("lab %s: %s has %d bytes, the manifest says %d", name, rel, len(data), e.Size)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return false, err
		}
		if err := os.WriteFile(target, data, 0o600); err != nil {
			return false, err
		}
	}
	// 2. Modes: files, then directories deepest first (a read-only directory is closed last).
	// Explicit chmod: the umask must not change what the image cache key sees.
	dirs := []Entry{}
	for _, e := range m.Entries {
		if e.dir() {
			dirs = append(dirs, e)
			continue
		}
		if err := os.Chmod(filepath.Join(tmp, filepath.FromSlash(e.Path)), chmodBits(e.Mode)); err != nil {
			return false, err
		}
	}
	sort.SliceStable(dirs, func(i, j int) bool {
		return strings.Count(dirs[i].Path, "/") > strings.Count(dirs[j].Path, "/")
	})
	for _, e := range dirs {
		if err := os.Chmod(filepath.Join(tmp, filepath.FromSlash(e.Path)), chmodBits(e.Mode)); err != nil {
			return false, err
		}
	}
	// 3. The tree must hash like the published one, or the image cache would miss.
	tag, err := docker.TreeHash(tmp)
	if err != nil {
		return false, err
	}
	if tag != m.Tag {
		return false, fmt.Errorf("lab %s: materialised tree hashes to %s, the manifest says %s", name, tag, m.Tag)
	}
	// 4. Swap.
	if _, err := os.Stat(local); err == nil {
		if err := removeTree(local); err != nil {
			return false, err
		}
	}
	if err := os.Rename(tmp, local); err != nil {
		return false, err
	}
	slog.Info("lab materialised", "lab", name, "tag", m.Tag, "entries", len(m.Entries))
	return true, nil
}

// SyncStats summarises a SyncAll run.
type SyncStats struct {
	Labs, Written, Unchanged, Removed int
	Failed                            []string
}

// SyncAll materialises every published lab and removes from the cache the directories that are no
// longer published. If the object store cannot be listed or holds no lab, nothing is removed.
func (s *Store) SyncAll(ctx context.Context) (SyncStats, error) {
	var st SyncStats
	names, err := s.Names(ctx)
	if err != nil {
		return st, err
	}
	if len(names) == 0 {
		return st, ErrEmpty
	}
	st.Labs = len(names)
	published := map[string]bool{}
	for _, n := range names {
		published[n] = true
		written, err := s.materialize(ctx, n)
		switch {
		case err != nil:
			slog.Error("lab materialisation failed", "lab", n, "err", err)
			st.Failed = append(st.Failed, n)
		case written:
			st.Written++
		default:
			st.Unchanged++
		}
	}
	entries, err := os.ReadDir(s.root)
	if err != nil {
		return st, err
	}
	for _, e := range entries {
		// Only lab-shaped names: never a dot directory (.labstore) or a repo helper such as _template.
		if !e.IsDir() || !ValidContext(e.Name()) || published[e.Name()] {
			continue
		}
		slog.Info("removing lab no longer in the object store", "lab", e.Name())
		if err := removeTree(filepath.Join(s.root, e.Name())); err != nil {
			return st, err
		}
		st.Removed++
	}
	_ = removeTree(filepath.Join(s.root, internalDir, "tmp"))
	return st, nil
}

// Remove deletes a lab from the object store (manifest first) and from the cache.
func (s *Store) Remove(ctx context.Context, name string) error {
	if !ValidContext(name) {
		return fmt.Errorf("invalid lab context %q", name)
	}
	unlock := s.lock(name)
	defer unlock()
	if err := s.objects.Remove(ctx, manifestKey(name)); err != nil && !s.notFound(err) {
		return err
	}
	keys, err := s.objects.List(ctx, Prefix+name+"/", true)
	if err != nil {
		return err
	}
	for _, k := range keys {
		if err := s.objects.Remove(ctx, k); err != nil && !s.notFound(err) {
			return err
		}
	}
	return removeTree(filepath.Join(s.root, name))
}

// RemovePrefix deletes every object under prefix and returns how many it removed. Used for the files of
// download challenges (challenges/<key>/), which live outside labs/. The prefix must end in "/" so that
// "challenges/foo" never also matches "challenges/foo-2", and must not be a lab prefix (use Remove).
func (s *Store) RemovePrefix(ctx context.Context, prefix string) (int, error) {
	if !strings.HasSuffix(prefix, "/") || strings.Count(prefix, "/") < 2 || strings.HasPrefix(prefix, Prefix) ||
		strings.Contains(prefix, "..") || strings.HasPrefix(prefix, "/") {
		return 0, fmt.Errorf("refusing to remove prefix %q", prefix)
	}
	keys, err := s.objects.List(ctx, prefix, true)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, k := range keys {
		if err := s.objects.Remove(ctx, k); err != nil && !s.notFound(err) {
			return n, err
		}
		n++
	}
	return n, nil
}

// LocalLabs lists the cache directories that hold a Dockerfile (what the scanner would see).
func (s *Store) LocalLabs() []string {
	entries, err := os.ReadDir(s.root)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		if _, err := os.Stat(filepath.Join(s.root, e.Name(), "Dockerfile")); err == nil {
			out = append(out, e.Name())
		}
	}
	return out
}

func (s *Store) tempDir(name string) (string, error) {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	dir := filepath.Join(s.root, internalDir, "tmp", name+"-"+hex.EncodeToString(b))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	return dir, nil
}

// removeTree deletes dir even when some directories in it are not owner-writable (the backend runs
// without CAP_DAC_OVERRIDE, so mode bits apply to it).
func removeTree(dir string) error {
	if _, err := os.Lstat(dir); err != nil {
		return nil
	}
	_ = filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err == nil && info.IsDir() {
			_ = os.Chmod(p, info.Mode().Perm()|0o700)
		}
		return nil
	})
	return os.RemoveAll(dir)
}

// chmodBits keeps everything os.Chmod can set (permissions, setuid, setgid, sticky): all of it is
// part of the mode that docker.TreeHash hashes.
func chmodBits(mode uint32) os.FileMode {
	return os.FileMode(mode) & (os.ModePerm | os.ModeSetuid | os.ModeSetgid | os.ModeSticky)
}
