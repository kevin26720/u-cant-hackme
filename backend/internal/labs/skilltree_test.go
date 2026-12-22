package labs

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

// The embedded skilltree.json parses, has the 52 nodes of the Phase 8F map in three branches with their
// roots, and every key is a lab of this repository: a container lab (labs/<key>/Dockerfile) or a
// download challenge of challenges/tree (key "tree-<slug>", see seed.py). That the keys are also
// active templates on a live stack is checked by challenges/e2e/tree.sh.
func TestEmbeddedSkillTree(t *testing.T) {
	tr, err := parseSkillTree(skillTreeJSON)
	if err != nil {
		t.Fatal(err)
	}
	if len(tr.requires) != 52 {
		t.Errorf("%d nodes, want 52", len(tr.requires))
	}
	count := map[string]int{}
	for _, b := range tr.branch {
		count[b]++
	}
	if count["web"] != 20 || count["forense"] != 17 || count["cripto"] != 15 {
		t.Errorf("nodes per branch %v, want web 20, forense 17, cripto 15", count)
	}
	// The 8 "retos extras": leaves of their branch (no other node requires them), so hiding them cuts nothing.
	wantExtras := []string{"test-dup-a", "test-dup-b", "tree-ecc-mal-implementada", "hackers-haven-sqli", "sqli-lab",
		"blind-sqli-dark-side", "prompt-injection-01", "ssti-template-vault"}
	if len(tr.extra) != len(wantExtras) {
		t.Errorf("%d extras, want %d", len(tr.extra), len(wantExtras))
	}
	for _, k := range wantExtras {
		if !tr.isExtra(k) {
			t.Errorf("%s is not marked extra", k)
		}
		for node, reqs := range tr.requires {
			for _, r := range reqs {
				if r == k {
					t.Errorf("%s requires the extra %s: an extra must be a leaf", node, k)
				}
			}
		}
	}
	for _, root := range []string{"basic-web", "tree-cadena-de-custodia", "tree-fundamentos-de-cifrado"} {
		if r, ok := tr.requires[root]; !ok || len(r) != 0 {
			t.Errorf("%s should be a root, requires=%v ok=%v", root, r, ok)
		}
	}
	repo := filepath.Join("..", "..", "..")
	build, err := os.ReadFile(filepath.Join(repo, "challenges", "tree", "build.py"))
	if err != nil {
		t.Fatal(err)
	}
	downloads := map[string]bool{}
	for _, m := range regexp.MustCompile(`(?m)^challenge\("[^"]+", "([^"]+)"`).FindAllStringSubmatch(string(build), -1) {
		downloads["tree-"+m[1]] = true
	}
	if len(downloads) != 25 {
		t.Errorf("%d download challenges in build.py, want 25", len(downloads))
	}
	for key := range tr.requires {
		if downloads[key] {
			continue
		}
		if _, err := os.Stat(filepath.Join(repo, "labs", key, "Dockerfile")); err != nil {
			t.Errorf("tree key %q is neither labs/%s/Dockerfile nor a challenges/tree download", key, key)
		}
	}
}

func TestParseSkillTreeRejectsBrokenTrees(t *testing.T) {
	for name, js := range map[string]string{
		"cycle":        `{"branches":{"w":[{"key":"r","requires":[]},{"key":"a","requires":["b"]},{"key":"b","requires":["a"]}]}}`,
		"unknown":      `{"branches":{"w":[{"key":"r","requires":[]},{"key":"a","requires":["zz"]}]}}`,
		"other branch": `{"branches":{"w":[{"key":"r","requires":[]}],"c":[{"key":"s","requires":[]},{"key":"a","requires":["r"]}]}}`,
		"two roots":    `{"branches":{"w":[{"key":"r","requires":[]},{"key":"s","requires":[]}]}}`,
		"duplicate":    `{"branches":{"w":[{"key":"r","requires":[]},{"key":"r","requires":["r"]}]}}`,
		"empty key":    `{"branches":{"w":[{"key":"","requires":[]}]}}`,
		"no branches":  `{}`,
		"not json":     `[`,
	} {
		if _, err := parseSkillTree([]byte(js)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

// treeEnv is a small tree on throw-away templates (their docker_image is their key):
//
//	root (easy) → mid (easy) → leaf (medium);   gone (disabled) → orphan (hard)
//
// plus loose (easy, off the tree), hardLoose (hard, off the tree) and community (hard, uploaded).
type treeEnv struct {
	s                                                          *Service
	root, mid, leaf, gone, orphan, loose, hardLoose, community string
	keys                                                       map[string]string // template id → key
}

func newTreeEnv(t *testing.T) *treeEnv {
	t.Helper()
	e := &treeEnv{s: newSvc(t), keys: map[string]string{}}
	mk := func(difficulty string) string {
		id := testutil.Template(t, e.s.db, difficulty, 15)
		var key string
		if err := e.s.db.Get(&key, `SELECT docker_image FROM lab_templates WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
		if _, err := e.s.db.Exec(`INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, $2, 100)`,
			id, flags.Hash("CTF{"+key+"}")); err != nil {
			t.Fatal(err)
		}
		e.keys[id] = key
		return id
	}
	e.root, e.mid, e.leaf = mk("easy"), mk("easy"), mk("medium")
	e.gone, e.orphan = mk("easy"), mk("hard")
	e.loose, e.hardLoose, e.community = mk("easy"), mk("hard"), mk("hard")
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET is_active = false, admin_disabled = true WHERE id = $1`, e.gone); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET generated_by = 'review' WHERE id = $1`, e.community); err != nil {
		t.Fatal(err)
	}
	k := e.keys
	tr, err := parseSkillTree([]byte(`{"branches":{"w":[
		{"key":"` + k[e.root] + `","requires":[]},
		{"key":"` + k[e.mid] + `","requires":["` + k[e.root] + `"]},
		{"key":"` + k[e.leaf] + `","requires":["` + k[e.mid] + `"]}],
		"x":[{"key":"xroot-unused","requires":[]},
		{"key":"` + k[e.gone] + `","requires":["xroot-unused"]},
		{"key":"` + k[e.orphan] + `","requires":["` + k[e.gone] + `"]}]}}`))
	if err != nil {
		t.Fatal(err)
	}
	e.s.tree = tr
	return e
}

func (e *treeEnv) sources(t *testing.T, user, role string) map[string]TemplateUnlock {
	t.Helper()
	list, err := e.s.TemplatesWithUnlocks(context.Background(), user, role)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]TemplateUnlock{}
	for _, u := range list {
		if _, ours := e.keys[u.ID]; ours {
			out[u.ID] = u
		}
	}
	return out
}

func (e *treeEnv) solve(t *testing.T, user, tpl string) {
	t.Helper()
	if _, err := e.s.db.Exec(`INSERT INTO user_flags (user_id, flag_id, points_awarded)
		SELECT $1, id, 77 FROM flags WHERE template_id = $2`, user, tpl); err != nil {
		t.Fatal(err)
	}
}

func wantSources(t *testing.T, e *treeEnv, got map[string]TemplateUnlock, want map[string]string) {
	t.Helper()
	for id, src := range want {
		u, ok := got[id]
		if !ok {
			t.Errorf("%s: not listed", e.keys[id])
			continue
		}
		if u.UnlockSource != src || u.Unlocked != (src != UnlockLocked) {
			t.Errorf("%s: source %q unlocked %v, want %q", e.keys[id], u.UnlockSource, u.Unlocked, src)
		}
	}
}

func TestUnlockRuleFollowsTheTree(t *testing.T) {
	e := newTreeEnv(t)
	ctx := context.Background()
	u := testutil.User(t, e.s.db, "user", true, 0)

	// A new player: the root, and what is off the tree as before; the easy mid is no starter any more.
	got := e.sources(t, u, models.RoleUser)
	wantSources(t, e, got, map[string]string{
		e.root: UnlockRoot, e.mid: UnlockLocked, e.leaf: UnlockLocked,
		e.orphan: UnlockRoot, // its only prerequisite is disabled: the branch is not cut
		e.loose:  UnlockStarter, e.hardLoose: UnlockLocked, e.community: UnlockCommunity,
	})
	if _, listed := got[e.gone]; listed {
		t.Error("a disabled template is listed")
	}
	if got[e.root].Solved || got[e.root].SolvedAt != nil || got[e.root].PointsAwarded != nil {
		t.Errorf("root solved before solving: %+v", got[e.root])
	}

	// Solving the root opens its child, not the grandchild.
	e.solve(t, u, e.root)
	got = e.sources(t, u, models.RoleUser)
	wantSources(t, e, got, map[string]string{e.root: UnlockRoot, e.mid: UnlockTree, e.leaf: UnlockLocked})
	if r := got[e.root]; !r.Solved || r.SolvedAt == nil || r.PointsAwarded == nil || *r.PointsAwarded != 77 {
		t.Errorf("root after solving: solved=%v at=%v points=%v", r.Solved, r.SolvedAt, r.PointsAwarded)
	}

	// A crate opens the grandchild; a manual grant (source 'starter') reads "starter".
	if _, err := e.s.db.Exec(`INSERT INTO user_lab_unlocks (user_id, template_id, source, box_type) VALUES ($1,$2,'box','common')`, u, e.leaf); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.db.Exec(`INSERT INTO user_lab_unlocks (user_id, template_id, source) VALUES ($1,$2,'starter')`, u, e.hardLoose); err != nil {
		t.Fatal(err)
	}
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.leaf: UnlockBox, e.hardLoose: UnlockStarter})

	// Solved without its prerequisite (e.g. while every easy lab was a starter): stays open as "solved".
	old := testutil.User(t, e.s.db, "user", true, 0)
	e.solve(t, old, e.mid)
	wantSources(t, e, e.sources(t, old, models.RoleUser), map[string]string{e.mid: UnlockSolved, e.leaf: UnlockTree})

	// Admins: everything, with their own progress.
	admin := testutil.User(t, e.s.db, "admin", true, 0)
	e.solve(t, admin, e.leaf)
	got = e.sources(t, admin, models.RoleAdmin)
	for id, src := range got {
		if src.UnlockSource != UnlockAdmin || !src.Unlocked {
			t.Errorf("admin: %s is %q", e.keys[id], src.UnlockSource)
		}
	}
	if !got[e.leaf].Solved || got[e.root].Solved {
		t.Errorf("admin progress: leaf solved=%v root solved=%v", got[e.leaf].Solved, got[e.root].Solved)
	}

	// CrateStatus counts the tree's locked nodes.
	st, err := e.s.CrateStatus(ctx, testutil.User(t, e.s.db, "user", true, 0))
	if err != nil || st.LockedLabs < 3 {
		t.Errorf("crate status: %+v %v (mid, leaf and hardLoose are locked for a new player)", st, err)
	}
}

// Solving a prerequisite counts even after an admin deleted it; a node that lost every live
// prerequisite behaves as a root.
func TestDeletedPrerequisiteStillCountsOnceSolved(t *testing.T) {
	e := newTreeEnv(t)
	k := e.keys
	// root → mid, root → loose, leaf requires mid OR loose.
	tr, err := parseSkillTree([]byte(`{"branches":{"w":[
		{"key":"` + k[e.root] + `","requires":[]},
		{"key":"` + k[e.mid] + `","requires":["` + k[e.root] + `"]},
		{"key":"` + k[e.loose] + `","requires":["` + k[e.root] + `"]},
		{"key":"` + k[e.leaf] + `","requires":["` + k[e.mid] + `","` + k[e.loose] + `"]}]}}`))
	if err != nil {
		t.Fatal(err)
	}
	e.s.tree = tr
	u := testutil.User(t, e.s.db, "user", true, 0)
	e.solve(t, u, e.mid)
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET deleted_at = now(), is_active = false WHERE id = $1`, e.mid); err != nil {
		t.Fatal(err)
	}
	// loose (unsolved) is still live, so leaf is open only because the deleted mid was solved.
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.leaf: UnlockTree})
	wantSources(t, e, e.sources(t, testutil.User(t, e.s.db, "user", true, 0), models.RoleUser), map[string]string{e.leaf: UnlockLocked})

	// With both of its prerequisites gone, leaf opens for everyone.
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET is_active = false, admin_disabled = true WHERE id = $1`, e.loose); err != nil {
		t.Fatal(err)
	}
	wantSources(t, e, e.sources(t, testutil.User(t, e.s.db, "user", true, 0), models.RoleUser), map[string]string{e.leaf: UnlockRoot})
}

func TestLockedTreeNodeRefusesStartHintsArtifactsAndFlags(t *testing.T) {
	e := newTreeEnv(t)
	ctx := context.Background()
	u := testutil.User(t, e.s.db, "user", true, 0)
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET hints = '["a","b"]' WHERE id = ANY($1)`, []string{e.mid, e.root}); err != nil {
		t.Fatal(err)
	}

	_, err := e.s.StartLab(ctx, u, e.mid, models.RoleUser)
	wantStatus(t, err, http.StatusForbidden, "start a locked tree node")
	// The root passes the unlock check and stops at the next one (no VPN in unit tests): 412.
	_, err = e.s.StartLab(ctx, u, e.root, models.RoleUser)
	wantStatus(t, err, http.StatusPreconditionFailed, "start the root")
	_, err = e.s.StartLab(ctx, u, e.mid, models.RoleAdmin)
	wantStatus(t, err, http.StatusPreconditionFailed, "admin starts a locked node")
	_, err = e.s.StartLab(ctx, u, e.gone, models.RoleUser)
	wantStatus(t, err, http.StatusForbidden, "start a disabled template")

	_, err = e.s.RevealNextHint(ctx, u, models.RoleUser, e.mid)
	wantStatus(t, err, http.StatusForbidden, "reveal a hint of a locked node")
	var n int
	if err := e.s.db.Get(&n, `SELECT COUNT(*) FROM user_hint_reveals WHERE user_id = $1`, u); err != nil || n != 0 {
		t.Errorf("%d reveals recorded on a locked node (err %v)", n, err)
	}
	if st, err := e.s.HintState(ctx, u, e.mid); err != nil || st.Total != 2 || len(st.Revealed) != 0 {
		t.Errorf("GET hints on a locked node: %+v %v (counts only, allowed)", st, err)
	}
	if st, err := e.s.RevealNextHint(ctx, u, models.RoleUser, e.root); err != nil || len(st.Revealed) != 1 {
		t.Errorf("reveal on the root: %+v %v", st, err)
	}

	fs := flags.NewService(e.s.db, bitacora.NewService(e.s.db))
	fs.SetLockCheck(e.s.Locked)
	_, err = fs.Submit(ctx, u, models.RoleUser, flags.SubmitRequest{TemplateID: e.mid, Flag: "CTF{" + e.keys[e.mid] + "}"})
	wantStatus(t, err, http.StatusForbidden, "flag of a locked node")
	if _, err := fs.Submit(ctx, u, models.RoleUser, flags.SubmitRequest{TemplateID: e.root, Flag: "CTF{" + e.keys[e.root] + "}"}); err != nil {
		t.Fatalf("flag of the root: %v", err)
	}
	// Now mid is open: its flag is accepted.
	if _, err := fs.Submit(ctx, u, models.RoleUser, flags.SubmitRequest{TemplateID: e.mid, Flag: "CTF{" + e.keys[e.mid] + "}"}); err != nil {
		t.Fatalf("flag of mid after solving the root: %v", err)
	}
	// A disabled template still takes the flag of whoever was on it (Phase 8C): not "locked".
	if locked, err := e.s.Locked(ctx, u, models.RoleUser, e.gone); err != nil || locked {
		t.Errorf("disabled template locked=%v err=%v", locked, err)
	}
}

// Download challenges are keyed by their storage folder, not their docker_image (found by tree.sh: the
// public views carry no prefix, so the key must come from the view's Key).
func TestDownloadNodesAreKeyedByTheirFolder(t *testing.T) {
	e := newTreeEnv(t)
	// root and mid become downloads whose folder is their key; their docker_image stops matching.
	for _, id := range []string{e.root, e.mid} {
		if _, err := e.s.db.Exec(`UPDATE lab_templates SET delivery_mode = 'download', artifact_prefix = 'challenges/' || docker_image,
			docker_image = 'other-' || docker_image WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
	}
	u := testutil.User(t, e.s.db, "user", true, 0)
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.root: UnlockRoot, e.mid: UnlockLocked, e.leaf: UnlockLocked})
	e.solve(t, u, e.root)
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.mid: UnlockTree, e.leaf: UnlockLocked})
	e.solve(t, u, e.mid)
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.leaf: UnlockTree})
}

func TestArtifactOfLockedDownloadIs403(t *testing.T) {
	e := newTreeEnv(t)
	ctx := context.Background()
	u := testutil.User(t, e.s.db, "user", true, 0)
	// Make leaf a download challenge; its key becomes its prefix's last folder.
	prefix := "challenges/" + e.keys[e.leaf]
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET delivery_mode = 'download', artifact_prefix = $2,
		artifact_manifest = '[{"name":"a.txt","size":1}]' WHERE id = $1`, e.leaf, prefix); err != nil {
		t.Fatal(err)
	}
	_, err := e.s.Artifact(ctx, u, models.RoleUser, e.leaf, 0)
	wantStatus(t, err, http.StatusForbidden, "artifact of a locked download")
	_, err = e.s.Artifact(ctx, u, models.RoleUser, e.leaf, 5)
	wantStatus(t, err, http.StatusForbidden, "any index of a locked download")
}

// "Retos extras": the tree never opens them (not by their prerequisites, not as a root); only a crate or
// a manual grant does, and from then on they stay open whatever the player solves.
func TestExtraChallengesOpenOnlyWithACrate(t *testing.T) {
	e := newTreeEnv(t)
	k := e.keys
	// root → mid → leaf, with leaf an extra.
	tr, err := parseSkillTree([]byte(`{"branches":{"w":[
		{"key":"` + k[e.root] + `","requires":[]},
		{"key":"` + k[e.mid] + `","requires":["` + k[e.root] + `"]},
		{"key":"` + k[e.leaf] + `","requires":["` + k[e.mid] + `"],"extra":true}]}}`))
	if err != nil {
		t.Fatal(err)
	}
	e.s.tree = tr

	// Solving its prerequisite does NOT open it: it is secret until a crate gives it.
	u := testutil.User(t, e.s.db, "user", true, 0)
	e.solve(t, u, e.root)
	e.solve(t, u, e.mid)
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.leaf: UnlockLocked})
	locked, err := e.s.Locked(context.Background(), u, models.RoleUser, e.leaf)
	if err != nil || !locked {
		t.Errorf("an extra not given by a crate is locked: locked=%v err=%v", locked, err)
	}

	// A crate opens it with its prerequisite UNSOLVED, and it stays "box" after that prerequisite is solved.
	v := testutil.User(t, e.s.db, "user", true, 0)
	if _, err := e.s.db.Exec(`INSERT INTO user_lab_unlocks (user_id, template_id, source, box_type) VALUES ($1,$2,'box','common')`, v, e.leaf); err != nil {
		t.Fatal(err)
	}
	wantSources(t, e, e.sources(t, v, models.RoleUser), map[string]string{e.leaf: UnlockBox})
	e.solve(t, v, e.mid)
	wantSources(t, e, e.sources(t, v, models.RoleUser), map[string]string{e.leaf: UnlockBox})
	if locked, err := e.s.Locked(context.Background(), v, models.RoleUser, e.leaf); err != nil || locked {
		t.Errorf("an extra from a crate is playable: locked=%v err=%v", locked, err)
	}

	// Solved before it became an extra: stays open as "solved"; admins still see everything.
	w := testutil.User(t, e.s.db, "user", true, 0)
	e.solve(t, w, e.leaf)
	wantSources(t, e, e.sources(t, w, models.RoleUser), map[string]string{e.leaf: UnlockSolved})
	admin := testutil.User(t, e.s.db, "admin", true, 0)
	wantSources(t, e, e.sources(t, admin, models.RoleAdmin), map[string]string{e.leaf: UnlockAdmin})
}

// An extra-challenge draw gives a locked "reto extra"; once none is left the chest gives something else.
func TestOpenCratePrefersExtraChallenges(t *testing.T) {
	e := newTreeEnv(t)
	k := e.keys
	tr, err := parseSkillTree([]byte(`{"branches":{"w":[
		{"key":"` + k[e.root] + `","requires":[]},
		{"key":"` + k[e.mid] + `","requires":["` + k[e.root] + `"]},
		{"key":"` + k[e.leaf] + `","requires":["` + k[e.mid] + `"],"extra":true}]}}`))
	if err != nil {
		t.Fatal(err)
	}
	e.s.tree = tr
	// Force the draw onto the last category with something to give: the extra challenge while one is locked.
	e.s.intn = func(n int) int { return n - 1 }
	ctx := context.Background()
	u := testutil.User(t, e.s.db, "user", true, 0)
	grantChestTo(t, e.s, u, flags.ChestCommon)
	grantChestTo(t, e.s, u, flags.ChestCommon)

	// Other locked labs exist (mid, hardLoose and whatever the shared test DB holds), yet the extra comes first.
	res, err := e.s.OpenCrate(ctx, u, flags.ChestCommon)
	if err != nil || res.Unlocked == nil || res.Unlocked.ID != e.leaf {
		t.Fatalf("first crate: %+v %v, want the extra %s", res.Unlocked, err, e.leaf)
	}
	wantSources(t, e, e.sources(t, u, models.RoleUser), map[string]string{e.leaf: UnlockBox})

	// With no extra left the second crate opens another locked lab instead of being wasted.
	res, err = e.s.OpenCrate(ctx, u, flags.ChestCommon)
	if err != nil {
		t.Fatal(err)
	}
	if res.Unlocked != nil && res.Unlocked.ID == e.leaf {
		t.Error("the same extra was given twice")
	}
}
