package payments

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func TestCheckoutAndIdempotentConfirm(t *testing.T) {
	conn := testutil.DB(t)
	user := testutil.User(t, conn, "user", true, 400)
	stub := func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(httpx.WithUser(r.Context(), httpx.User{ID: user, Role: "user"})))
		})
	}
	r := chi.NewRouter()
	r.Route("/p", NewHandler(conn, stub).Routes)
	do := func(method, path, body string) (int, map[string]any) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		var m map[string]any
		json.Unmarshal(rec.Body.Bytes(), &m)
		return rec.Code, m
	}

	if code, _ := do("POST", "/p/checkout", `{"planId":"gold"}`); code != 400 {
		t.Fatalf("unknown plan: %d", code)
	}
	code, co := do("POST", "/p/checkout", `{"planId":"pro"}`)
	if code != 201 || co["credits"] != float64(600) || co["amountUsd"] != "9.99" {
		t.Fatalf("%d %v", code, co)
	}
	id := co["checkoutId"].(string)
	code, c1 := do("POST", "/p/checkout/"+id+"/confirm", "")
	if code != 201 || c1["creditsAdded"] != float64(600) || c1["newBalance"] != float64(1000) {
		t.Fatalf("%d %v", code, c1)
	}
	_, c2 := do("POST", "/p/checkout/"+id+"/confirm", "")
	if c2["creditsAdded"] != float64(0) {
		t.Fatalf("second confirm must not add credits again: %v", c2)
	}
	var credits int
	conn.Get(&credits, `SELECT box_credits FROM users WHERE id = $1`, user)
	if credits != 1000 {
		t.Fatalf("balance %d want 1000", credits)
	}
}
