package labs

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"sort"
)

// skillTreeJSON is the structure of the skill tree (Phase 8H): per branch, each node's lab key (labKey:
// the docker image of a container lab, the MinIO folder of a download) and the keys of its
// prerequisites. Generated from the frontend's tree (frontend/src/components/skill-tree/data.ts) by
// scripts/infra-tests/export-skilltree.sh; the jest test skilltree-sync.test.ts keeps both equal.
//
//go:embed skilltree.json
var skillTreeJSON []byte

// skillTree is the parsed skilltree.json: which labs are on the tree and what each one requires.
type skillTree struct {
	// requires maps every node's key to its prerequisites' keys (empty for a branch root).
	requires map[string][]string
	// branch maps every node's key to its branch.
	branch map[string]string
	// extra holds the keys of the "retos extras": secret challenges that a chest gives (or a manual
	// grant); the tree never opens them, whatever their prerequisites (which stay as a recommendation).
	extra map[string]bool
}

type skillTreeFile struct {
	Branches map[string][]struct {
		Key      string   `json:"key"`
		Requires []string `json:"requires"`
		Extra    bool     `json:"extra,omitempty"`
	} `json:"branches"`
}

// parseSkillTree reads a skilltree.json and checks it: non-empty unique keys, prerequisites that are
// nodes of the same branch, one root per branch and no cycles.
func parseSkillTree(b []byte) (*skillTree, error) {
	var f skillTreeFile
	if err := json.Unmarshal(b, &f); err != nil {
		return nil, fmt.Errorf("skilltree.json: %w", err)
	}
	if len(f.Branches) == 0 {
		return nil, fmt.Errorf("skilltree.json: no branches")
	}
	t := &skillTree{requires: map[string][]string{}, branch: map[string]string{}, extra: map[string]bool{}}
	for br, nodes := range f.Branches {
		roots := 0
		for _, n := range nodes {
			if n.Key == "" {
				return nil, fmt.Errorf("skilltree.json: a node of %s has no key", br)
			}
			if _, dup := t.branch[n.Key]; dup {
				return nil, fmt.Errorf("skilltree.json: %s appears twice", n.Key)
			}
			t.branch[n.Key] = br
			t.requires[n.Key] = append([]string{}, n.Requires...)
			if n.Extra {
				t.extra[n.Key] = true
			}
			if len(n.Requires) == 0 {
				roots++
			}
		}
		if roots != 1 {
			return nil, fmt.Errorf("skilltree.json: branch %s has %d roots, want 1", br, roots)
		}
	}
	for k, reqs := range t.requires {
		for _, r := range reqs {
			if t.branch[r] != t.branch[k] {
				return nil, fmt.Errorf("skilltree.json: %s requires %s, which is not a node of its branch", k, r)
			}
		}
	}
	if c := t.cycle(); c != "" {
		return nil, fmt.Errorf("skilltree.json: cycle through %s", c)
	}
	return t, nil
}

// cycle returns a key on a prerequisite cycle, or "" when there is none.
func (t *skillTree) cycle() string {
	const (
		visiting = 1
		done     = 2
	)
	state := map[string]int{}
	var visit func(k string) bool
	visit = func(k string) bool {
		switch state[k] {
		case visiting:
			return true
		case done:
			return false
		}
		state[k] = visiting
		for _, r := range t.requires[k] {
			if visit(r) {
				return true
			}
		}
		state[k] = done
		return false
	}
	keys := make([]string, 0, len(t.requires))
	for k := range t.requires {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		if visit(k) {
			return k
		}
	}
	return ""
}

// has reports whether key is a node of the tree.
func (t *skillTree) has(key string) bool {
	_, ok := t.branch[key]
	return ok
}

// isExtra reports whether key is a "reto extra" (see skillTree.extra).
func (t *skillTree) isExtra(key string) bool {
	return t.extra[key]
}

// defaultSkillTree is the embedded tree. A broken skilltree.json stops the backend at start (and fails
// TestEmbeddedSkillTree) rather than silently unlocking or locking the wrong labs.
var defaultSkillTree = func() *skillTree {
	t, err := parseSkillTree(skillTreeJSON)
	if err != nil {
		panic(err)
	}
	return t
}()
