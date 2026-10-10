package httpx

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type dto struct {
	Email string `json:"email" validate:"required,email"`
	Pass  string `json:"password" validate:"required,min=8"`
}

func decode(body string) error {
	r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	var d dto
	return Decode(r, &d)
}

func msgs(t *testing.T, err error) []string {
	t.Helper()
	var he *Error
	if !errors.As(err, &he) || he.Status != 400 {
		t.Fatalf("want 400, got %v", err)
	}
	m, _ := he.Message.([]string)
	return m
}

func TestDecodeRejectsUnknownFieldsAndInvalidValues(t *testing.T) {
	if err := decode(`{"email":"a@b.co","password":"12345678"}`); err != nil {
		t.Fatal(err)
	}
	if m := msgs(t, decode(`{"email":"a@b.co","password":"12345678","admin":true}`)); !strings.Contains(m[0], "admin") {
		t.Errorf("unknown field message: %v", m)
	}
	m := msgs(t, decode(`{"email":"nope","password":"x"}`))
	if len(m) != 2 {
		t.Errorf("want 2 validation messages, got %v", m)
	}
	msgs(t, decode(`{bad json`))
	msgs(t, decode(``))
}

func TestErrorEnvelopeMatchesNestShape(t *testing.T) {
	rec := httptest.NewRecorder()
	WriteError(rec, NotFound("Post not found"))
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	if rec.Code != 404 || body["statusCode"] != float64(404) || body["message"] != "Post not found" || body["error"] != "Not Found" || body["timestamp"] == nil {
		t.Fatalf("%d %v", rec.Code, body)
	}
	rec = httptest.NewRecorder()
	WriteError(rec, errors.New("db exploded: secret detail"))
	if rec.Code != 500 || strings.Contains(rec.Body.String(), "secret detail") {
		t.Fatalf("internal errors must not leak details: %d %s", rec.Code, rec.Body)
	}
}

func TestNilBodyIsJSONNull(t *testing.T) {
	rec := httptest.NewRecorder()
	_ = OK(rec, nil)
	if strings.TrimSpace(rec.Body.String()) != "null" {
		t.Fatalf("got %q", rec.Body)
	}
}
