package httpx

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestBadInputDBErrorIs400(t *testing.T) {
	for _, code := range []string{"22P02", "22021"} {
		w := httptest.NewRecorder()
		WriteError(w, fmt.Errorf("query: %w", &pgconn.PgError{Code: code}))
		if w.Code != http.StatusBadRequest {
			t.Errorf("code %s: status %d, want 400", code, w.Code)
		}
	}
	w := httptest.NewRecorder()
	WriteError(w, errors.New("boom"))
	if w.Code != http.StatusInternalServerError {
		t.Errorf("generic error: status %d, want 500", w.Code)
	}
}
