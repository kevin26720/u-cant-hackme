package cosmetics

import (
	"context"
	"math/rand/v2"
	"testing"

	"ctf-platform/backend/internal/testutil"
)

func TestChestOddsAreTheOnesOfTheOwnerAndSumTo100(t *testing.T) {
	if err := ValidateOdds(); err != nil {
		t.Fatal(err)
	}
	want := map[string]map[string]int{
		"common":  {Avatar: 20, Banner: 20, Badge: 20, Nickname: 30, ExtraChallenge: 10},
		"special": {Avatar: 15, Banner: 15, Badge: 15, Nickname: 25, ExtraChallenge: 30},
	}
	for kind, odds := range want {
		sum := 0
		for cat, w := range odds {
			if ChestOdds[kind][cat] != w {
				t.Errorf("%s/%s = %d, want %d", kind, cat, ChestOdds[kind][cat], w)
			}
			sum += ChestOdds[kind][cat]
		}
		if sum != 100 {
			t.Errorf("%s sums %d, want 100", kind, sum)
		}
	}
}

func allCategories() map[string]bool {
	m := map[string]bool{}
	for _, c := range CategoryOrder {
		m[c] = true
	}
	return m
}

// Walking every possible roll 0..99 once must land on each category exactly as many times as its percentage.
func TestRollCategoryIsExactOverTheWholeRange(t *testing.T) {
	for kind, odds := range ChestOdds {
		got := map[string]int{}
		for r := 0; r < 100; r++ {
			r := r
			got[RollCategory(kind, allCategories(), func(int) int { return r })]++
		}
		for cat, w := range odds {
			if got[cat] != w {
				t.Errorf("%s/%s: %d of 100 rolls, want %d", kind, cat, got[cat], w)
			}
		}
	}
}

func frequencies(kind string, n int, intn Intn) map[string]float64 {
	counts := map[string]int{}
	for i := 0; i < n; i++ {
		counts[RollCategory(kind, allCategories(), intn)]++
	}
	out := map[string]float64{}
	for c, k := range counts {
		out[c] = 100 * float64(k) / float64(n)
	}
	return out
}

func TestRollCategoryDistributionMatchesTheOdds(t *testing.T) {
	seeded := rand.New(rand.NewPCG(1, 2))
	cases := []struct {
		name string
		n    int
		intn Intn
		tol  float64
	}{
		{"seeded", 200000, seeded.IntN, 0.7},
		{"crypto/rand", 40000, SecureIntn, 1.5},
	}
	for _, c := range cases {
		for kind, odds := range ChestOdds {
			f := frequencies(kind, c.n, c.intn)
			for cat, w := range odds {
				if d := f[cat] - float64(w); d > c.tol || d < -c.tol {
					t.Errorf("%s %s/%s: %.2f%%, want %d%% ±%.1f", c.name, kind, cat, f[cat], w, c.tol)
				}
			}
		}
	}
}

func TestRollCategorySkipsAnExhaustedCategoryAndRespreadsItsShare(t *testing.T) {
	avail := allCategories()
	avail[Nickname] = false
	seeded := rand.New(rand.NewPCG(3, 4))
	counts := map[string]int{}
	const n = 100000
	for i := 0; i < n; i++ {
		counts[RollCategory("common", avail, seeded.IntN)]++
	}
	if counts[Nickname] != 0 || counts[""] != 0 {
		t.Fatalf("an exhausted category was drawn: %v", counts)
	}
	// Avatar keeps 20 out of the remaining 70.
	if got := 100 * float64(counts[Avatar]) / n; got < 27.5 || got > 29.5 {
		t.Errorf("avatar share = %.2f%%, want about 28.57%%", got)
	}
}

func TestRollCategoryWithNothingToGive(t *testing.T) {
	if RollCategory("common", map[string]bool{}, SecureIntn) != "" {
		t.Error("nothing available must give no category")
	}
	if RollCategory("legendary", allCategories(), SecureIntn) != "" {
		t.Error("an unknown chest kind must give no category")
	}
}

func TestSecureIntnStaysInRange(t *testing.T) {
	for i := 0; i < 2000; i++ {
		if v := SecureIntn(7); v < 0 || v >= 7 {
			t.Fatalf("out of range: %d", v)
		}
	}
	if SecureIntn(1) != 0 || SecureIntn(0) != 0 {
		t.Error("n <= 1 must return 0")
	}
}

func TestPickByRarityFavoursTheCommon(t *testing.T) {
	seeded := rand.New(rand.NewPCG(5, 6))
	counts := [2]int{}
	for i := 0; i < 20000; i++ {
		counts[pickByRarity([]string{RarityCommon, RarityLegendary}, seeded.IntN)]++
	}
	if counts[0] < 9*counts[1]-3000 || counts[1] == 0 {
		t.Errorf("common vs legendary = %v, want about 50:5", counts)
	}
}

func TestSeedItemsAreConsistent(t *testing.T) {
	seen := map[string]bool{}
	perCategory := map[string]int{}
	for _, it := range SeedItems() {
		if seen[it.Slug] {
			t.Errorf("duplicate slug %s", it.Slug)
		}
		seen[it.Slug] = true
		if _, ok := RarityWeight[it.Rarity]; !ok {
			t.Errorf("%s has rarity %q", it.Slug, it.Rarity)
		}
		if it.Name == "" || len(it.Slug) > 40 {
			t.Errorf("%s: empty name or slug over 40 chars (user_cosmetics.cosmetic_id)", it.Slug)
		}
		switch it.Category {
		case Avatar, Banner:
			if it.Asset == "" {
				t.Errorf("%s has no asset", it.Slug)
			}
		case Badge, Nickname:
		default:
			t.Errorf("%s: category %q", it.Slug, it.Category)
		}
		if it.Droppable {
			perCategory[it.Category]++
		}
		if CategoryOf(it.Slug) != it.Category {
			t.Errorf("%s is not in the equip catalog", it.Slug)
		}
	}
	for cat, want := range map[string]int{Avatar: 11, Banner: 11, Badge: 11, Nickname: 14} {
		if perCategory[cat] != want {
			t.Errorf("droppable %s = %d, want %d", cat, perCategory[cat], want)
		}
	}
	if CategoryOf(DefaultNicknameID) != Nickname || CategoryOf(CreatorBadgeID) != Badge {
		t.Error("the derived cosmetics must stay in the catalog")
	}
}

// ---- database ----

func TestSeedCatalogIsIdempotentAndKeepsIsActive(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	if err := SeedCatalog(ctx, conn); err != nil {
		t.Fatal(err)
	}
	if err := SeedCatalog(ctx, conn); err != nil {
		t.Fatalf("a second seed must not fail: %v", err)
	}
	for _, it := range SeedItems() {
		var n int
		if err := conn.Get(&n, `SELECT count(*) FROM cosmetic_catalog WHERE slug = $1`, it.Slug); err != nil || n != 1 {
			t.Fatalf("%s: %d rows (%v), want 1", it.Slug, n, err)
		}
	}
	// An admin switches an item off; a restart (re-seed) does not switch it back on.
	t.Cleanup(func() { conn.Exec(`UPDATE cosmetic_catalog SET is_active = true WHERE slug = 'av-m01'`) })
	if _, err := conn.Exec(`UPDATE cosmetic_catalog SET is_active = false WHERE slug = 'av-m01'`); err != nil {
		t.Fatal(err)
	}
	if err := SeedCatalog(ctx, conn); err != nil {
		t.Fatal(err)
	}
	var active bool
	if err := conn.Get(&active, `SELECT is_active FROM cosmetic_catalog WHERE slug = 'av-m01'`); err != nil || active {
		t.Fatalf("re-seeding must keep is_active: active=%v err=%v", active, err)
	}
}

func TestSeedCatalogSwitchesOffWhatTheCodeNoLongerHasAndDropsLegacyExtras(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	t.Cleanup(func() { conn.Exec(`DELETE FROM cosmetic_catalog WHERE slug IN ('av-retired', 'ex-legacy')`) })
	// A row an older build wrote and the code no longer lists, and an extra_challenge row of the first version.
	if _, err := conn.Exec(`INSERT INTO cosmetic_catalog (slug, category, name, rarity) VALUES ('av-retired', 'avatar', 'Retirado', 'common')
		ON CONFLICT (slug) DO UPDATE SET is_active = true`); err != nil {
		t.Fatal(err)
	}
	// The CHECK of a database created by the first version still allows extra_challenge; a fresh one does not.
	_, legacyErr := conn.Exec(`INSERT INTO cosmetic_catalog (slug, category, name) VALUES ('ex-legacy', 'extra_challenge', 'Legado') ON CONFLICT DO NOTHING`)
	if err := SeedCatalog(ctx, conn); err != nil {
		t.Fatal(err)
	}
	var active bool
	if err := conn.Get(&active, `SELECT is_active FROM cosmetic_catalog WHERE slug = 'av-retired'`); err != nil || active {
		t.Fatalf("a retired item must be switched off: active=%v err=%v", active, err)
	}
	if legacyErr == nil {
		var n int
		if err := conn.Get(&n, `SELECT count(*) FROM cosmetic_catalog WHERE category = 'extra_challenge'`); err != nil || n != 0 {
			t.Fatalf("legacy extra rows must be removed: %d (%v)", n, err)
		}
	}
	// What the code lists stays active.
	var on int
	if err := conn.Get(&on, `SELECT count(*) FROM cosmetic_catalog WHERE slug = 'av-m03' AND is_active`); err != nil || on != 1 {
		t.Fatalf("an item in the code must stay active: %d (%v)", on, err)
	}
}

func TestDrawItemNeverRepeatsAndExhaustsTheCategory(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	if err := SeedCatalog(ctx, conn); err != nil {
		t.Fatal(err)
	}
	user := testutil.User(t, conn, "user", true, 0)
	var droppable int
	if err := conn.Get(&droppable, `SELECT count(*) FROM cosmetic_catalog WHERE category = 'badge' AND droppable AND is_active`); err != nil {
		t.Fatal(err)
	}
	tx, err := conn.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	got := map[string]bool{}
	for i := 0; i < droppable; i++ {
		r, err := DrawItem(ctx, tx, user, Badge, SecureIntn)
		if err != nil || r == nil {
			t.Fatalf("draw %d of %d: %v %v", i+1, droppable, r, err)
		}
		if got[r.ID] || r.Category != Badge || r.ID == CreatorBadgeID {
			t.Fatalf("bad or repeated reward %+v", r)
		}
		got[r.ID] = true
	}
	if r, err := DrawItem(ctx, tx, user, Badge, SecureIntn); r != nil || err != nil {
		t.Fatalf("an exhausted category must give nil, got %v %v", r, err)
	}
	avail, err := AvailableCategories(ctx, tx, user)
	if err != nil || avail[Badge] || !avail[Avatar] || !avail[Banner] || !avail[Nickname] {
		t.Fatalf("available categories after exhausting badges: %v %v", avail, err)
	}
}

func TestDrawItemIsPartOfTheCallersTransaction(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	if err := SeedCatalog(ctx, conn); err != nil {
		t.Fatal(err)
	}
	user := testutil.User(t, conn, "user", true, 0)
	tx, err := conn.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if r, err := DrawItem(ctx, tx, user, Avatar, SecureIntn); err != nil || r == nil {
		t.Fatalf("draw: %v %v", r, err)
	}
	tx.Rollback()
	var n int
	if err := conn.Get(&n, `SELECT count(*) FROM user_cosmetics WHERE user_id = $1`, user); err != nil || n != 0 {
		t.Fatalf("a rolled-back draw must leave nothing: %d %v", n, err)
	}
}
