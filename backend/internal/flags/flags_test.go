package flags

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func TestHashTrimsWhitespace(t *testing.T) {
	if Hash("  CTF{x}\n") != Hash("CTF{x}") {
		t.Fatal("hash must ignore surrounding whitespace")
	}
	if Hash("CTF{x}") == Hash("CTF{y}") {
		t.Fatal("different flags must hash differently")
	}
}

func TestSubmitFlow(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	user := testutil.User(t, conn, "user", true, 0)
	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := s.Create(ctx, tpl, "CTF{ok}", 75); err != nil {
		t.Fatal(err)
	}
	status := func(err error) int {
		var he *httpx.Error
		if errors.As(err, &he) {
			return he.Status
		}
		return 0
	}

	_, err := s.Submit(ctx, user, SubmitRequest{TemplateID: tpl, Flag: "CTF{wrong}"})
	if status(err) != http.StatusBadRequest {
		t.Fatalf("wrong flag: want 400, got %v", err)
	}
	res, err := s.Submit(ctx, user, SubmitRequest{TemplateID: tpl, Flag: " CTF{ok} "})
	if err != nil || res.Points != 75 {
		t.Fatalf("correct flag: %+v %v", res, err)
	}
	_, err = s.Submit(ctx, user, SubmitRequest{TemplateID: tpl, Flag: "CTF{ok}"})
	if status(err) != http.StatusBadRequest {
		t.Fatalf("duplicate: want 400, got %v", err)
	}
	p, err := s.Progress(ctx, user)
	if err != nil || p.TotalPoints != 75 || p.SolvedCount != 1 {
		t.Fatalf("progress %+v %v", p, err)
	}
	var n int
	if err := conn.Get(&n, `SELECT COUNT(*) FROM bitacora_entries WHERE user_id = $1 AND entry_type = 'flag_captured'`, user); err != nil || n != 1 {
		t.Fatalf("bitácora auto-log count=%d err=%v", n, err)
	}
}
