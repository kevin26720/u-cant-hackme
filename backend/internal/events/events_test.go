package events

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

func router(t *testing.T) http.Handler {
	t.Helper()
	pass := func(next http.Handler) http.Handler { return next } // auth and admin are the middleware's own tests
	r := chi.NewRouter()
	NewHandler(testutil.DB(t), pass, pass).Routes(r)
	return r
}

func do(r http.Handler, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func decode(t *testing.T, w *httptest.ResponseRecorder, v any) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), v); err != nil {
		t.Fatalf("body %q: %v", w.Body.String(), err)
	}
}

// The calendar banner is saved with the event, comes back from the public list, and an event with no
// banner (every event made before the column existed) reads as null, which the frontend shows as the classic one.
func TestBannerIsStoredAndListed(t *testing.T) {
	r := router(t)

	w := do(r, "POST", "/", `{"title":"[test] con banner","starts_at":"2031-01-01T15:00:00Z","banner":"radar"}`)
	if w.Code != http.StatusCreated {
		t.Fatalf("create with banner: %d %s", w.Code, w.Body.String())
	}
	var withBanner models.Event
	decode(t, w, &withBanner)
	t.Cleanup(func() { do(r, "DELETE", "/"+withBanner.ID, "") })
	if withBanner.Banner == nil || *withBanner.Banner != "radar" {
		t.Fatalf("banner not stored: %+v", withBanner.Banner)
	}

	w = do(r, "POST", "/", `{"title":"[test] sin banner","starts_at":"2031-01-02T15:00:00Z"}`)
	var without models.Event
	decode(t, w, &without)
	t.Cleanup(func() { do(r, "DELETE", "/"+without.ID, "") })
	if w.Code != http.StatusCreated || without.Banner != nil {
		t.Fatalf("an event with no banner must keep it null: %d %+v", w.Code, without.Banner)
	}

	var list []models.Event
	decode(t, do(r, "GET", "/", ""), &list)
	got := map[string]*string{}
	for _, e := range list {
		got[e.ID] = e.Banner
	}
	if b := got[withBanner.ID]; b == nil || *b != "radar" {
		t.Fatalf("the list lost the banner: %v", b)
	}
	if b, ok := got[without.ID]; !ok || b != nil {
		t.Fatalf("the list must show the event with a null banner: %v %v", ok, b)
	}
}

func TestBannerCanBeChangedAndIsValidated(t *testing.T) {
	r := router(t)
	w := do(r, "POST", "/", `{"title":"[test] cambia","starts_at":"2031-02-01T15:00:00Z","banner":"radar"}`)
	var e models.Event
	decode(t, w, &e)
	t.Cleanup(func() { do(r, "DELETE", "/"+e.ID, "") })

	w = do(r, "PATCH", "/"+e.ID, `{"banner":"bandera"}`)
	var updated models.Event
	decode(t, w, &updated)
	if w.Code != http.StatusOK || updated.Banner == nil || *updated.Banner != "bandera" {
		t.Fatalf("patch banner: %d %+v", w.Code, updated.Banner)
	}
	if updated.Title != "[test] cambia" {
		t.Fatalf("a patch of the banner must not touch the rest: %q", updated.Title)
	}

	// Only letters and digits, at most 32: nothing that could be a path, a URL or markup.
	for _, bad := range []string{`""`, `"../radar"`, `"radar.svg"`, `"<img>"`, `"a b"`, `"` + strings.Repeat("a", 33) + `"`} {
		if w := do(r, "POST", "/", `{"title":"[test] malo","starts_at":"2031-03-01T15:00:00Z","banner":`+bad+`}`); w.Code != http.StatusBadRequest {
			var leaked models.Event
			_ = json.Unmarshal(w.Body.Bytes(), &leaked)
			do(r, "DELETE", "/"+leaked.ID, "")
			t.Errorf("banner %s was accepted: %d", bad, w.Code)
		}
		if w := do(r, "PATCH", "/"+e.ID, `{"banner":`+bad+`}`); w.Code != http.StatusBadRequest {
			t.Errorf("patch banner %s was accepted: %d", bad, w.Code)
		}
	}
}
