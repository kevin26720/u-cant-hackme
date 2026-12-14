package cosmetics

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func status(err error) int {
	var he *httpx.Error
	if errors.As(err, &he) {
		return he.Status
	}
	return 0
}

func str(s string) *string { return &s }

func creatorIs(v bool) CreatorChecker {
	return func(context.Context, string, string) (bool, error) { return v, nil }
}

func TestANewPlayerOwnsOnlyPanteraAndWearsNothing(t *testing.T) {
	conn := testutil.DB(t)
	u := testutil.User(t, conn, "user", true, 0)
	st, err := NewService(conn, creatorIs(false)).Get(context.Background(), u, "user")
	if err != nil {
		t.Fatal(err)
	}
	if len(st.Owned) != 1 || st.Owned[0] != DefaultNicknameID || len(st.Equipped) != 0 {
		t.Fatalf("a new player must own only the Pantera apodo and wear nothing: %+v", st)
	}
}

func TestEquipSwitchAndUnequipPersist(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	svc := NewService(conn, creatorIs(false))
	u := testutil.User(t, conn, "user", true, 0)
	st, err := svc.Equip(ctx, u, "user", Nickname, str(DefaultNicknameID))
	if err != nil || st.Equipped[Nickname] != DefaultNicknameID {
		t.Fatalf("equip Pantera: %v %+v", err, st)
	}
	// A new service (a "restart" of the API) still sees it: it is stored.
	if st, _ = NewService(conn, creatorIs(false)).Get(ctx, u, "user"); st.Equipped[Nickname] != DefaultNicknameID {
		t.Fatalf("the equipped cosmetic was not saved: %+v", st)
	}
	// Obtained cosmetics: equip one, then another of the same category replaces it.
	for _, id := range []string{"av-1", "bn-1"} {
		if err := svc.Grant(ctx, u, id, "chest"); err != nil {
			t.Fatal(err)
		}
	}
	if st, err = svc.Equip(ctx, u, "user", Avatar, str("av-1")); err != nil || st.Equipped[Avatar] != "av-1" {
		t.Fatalf("equip avatar: %v %+v", err, st)
	}
	// Unequip: null id (and an empty one) takes the category off, leaving the others.
	if st, err = svc.Equip(ctx, u, "user", Avatar, nil); err != nil {
		t.Fatal(err)
	}
	if _, ok := st.Equipped[Avatar]; ok || st.Equipped[Nickname] != DefaultNicknameID {
		t.Fatalf("unequip must remove only that category: %+v", st)
	}
	if st, err = svc.Equip(ctx, u, "user", Nickname, str("")); err != nil || len(st.Equipped) != 0 {
		t.Fatalf("an empty id unequips too: %v %+v", err, st)
	}
	// Unequipping what is not worn is fine.
	if _, err = svc.Equip(ctx, u, "user", Banner, nil); err != nil {
		t.Fatal(err)
	}
}

func TestEquipRules(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	svc := NewService(conn, creatorIs(false))
	u := testutil.User(t, conn, "user", true, 0)
	cases := []struct {
		name     string
		category string
		id       string
		want     int
	}{
		{"a cosmetic that is not owned", Avatar, "av-1", http.StatusForbidden},
		{"the Creador badge without the status", Badge, CreatorBadgeID, http.StatusForbidden},
		{"an id that is not in the catalog", Avatar, "av-999", http.StatusBadRequest},
		{"an id of another category", Banner, "av-1", http.StatusBadRequest},
		{"an unknown category", "hat", "av-1", http.StatusBadRequest},
	}
	for _, c := range cases {
		if _, err := svc.Equip(ctx, u, "user", c.category, str(c.id)); status(err) != c.want {
			t.Errorf("%s: want %d, got %v", c.name, c.want, err)
		}
	}
	// Nothing was stored by the refused attempts.
	if st, _ := svc.Get(ctx, u, "user"); len(st.Equipped) != 0 {
		t.Fatalf("refused equips must not store anything: %+v", st)
	}
}

func TestCreatorBadgeFollowsTheStatusAndCannotBeGranted(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	u := testutil.User(t, conn, "user", true, 0)
	yes := NewService(conn, creatorIs(true))
	st, _ := yes.Get(ctx, u, "user")
	found := false
	for _, id := range st.Owned {
		found = found || id == CreatorBadgeID
	}
	if !found {
		t.Fatalf("a Creador owns the badge: %+v", st)
	}
	if st, err := yes.Equip(ctx, u, "user", Badge, str(CreatorBadgeID)); err != nil || st.Equipped[Badge] != CreatorBadgeID {
		t.Fatalf("a Creador can wear it: %v %+v", err, st)
	}
	// Without the status it is not owned and, if it was stored, it is not reported as worn.
	if st, _ := NewService(conn, creatorIs(false)).Get(ctx, u, "user"); len(st.Equipped) != 0 {
		t.Fatalf("a stored badge the player no longer owns must not be reported: %+v", st)
	}
	// Neither the badge nor the default apodo are chest rewards.
	for _, id := range []string{CreatorBadgeID, DefaultNicknameID, "nope"} {
		if err := yes.Grant(ctx, u, id, "chest"); status(err) != http.StatusBadRequest {
			t.Errorf("Grant(%s) must be refused, got %v", id, err)
		}
	}
}

func TestGrantIsIdempotentAndPerPlayer(t *testing.T) {
	conn := testutil.DB(t)
	ctx := context.Background()
	svc := NewService(conn, nil)
	a, b := testutil.User(t, conn, "user", true, 0), testutil.User(t, conn, "user", true, 0)
	for i := 0; i < 2; i++ {
		if err := svc.Grant(ctx, a, "bd-1", "chest"); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	_ = conn.Get(&n, `SELECT count(*) FROM user_cosmetics WHERE user_id = $1`, a)
	if n != 1 {
		t.Fatalf("granting twice stores one row, got %d", n)
	}
	if st, _ := svc.Get(ctx, b, "user"); len(st.Owned) != 1 {
		t.Fatalf("another player must not own it: %+v", st)
	}
	if _, err := svc.Equip(ctx, b, "user", Badge, str("bd-1")); status(err) != http.StatusForbidden {
		t.Fatalf("player b cannot wear a's badge: %v", err)
	}
}

func TestHTTPEquipAndUnequip(t *testing.T) {
	conn := testutil.DB(t)
	u := testutil.User(t, conn, "user", true, 0)
	svc := NewService(conn, creatorIs(false))
	h := NewHandler(svc, func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(httpx.WithUser(r.Context(), httpx.User{ID: u, Role: "user"})))
		})
	})
	r := chi.NewRouter()
	r.Route("/cosmetics", h.Routes)
	do := func(method, path, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(rec, req)
		return rec
	}
	if rec := do(http.MethodPut, "/cosmetics/me/equipped", `{"category":"nickname","id":"nk-pantera"}`); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"nickname":"nk-pantera"`) {
		t.Fatalf("equip: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/cosmetics/me", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"nk-pantera"`) {
		t.Fatalf("get: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodPut, "/cosmetics/me/equipped", `{"category":"nickname","id":null}`); rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), `"nickname":"nk-pantera"`) {
		t.Fatalf("unequip: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodPut, "/cosmetics/me/equipped", `{"category":"hat","id":null}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("a bad category is a 400, got %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodPut, "/cosmetics/me/equipped", `{"category":"avatar","id":"av-1"}`); rec.Code != http.StatusForbidden {
		t.Fatalf("not owned is a 403, got %d %s", rec.Code, rec.Body)
	}
}
