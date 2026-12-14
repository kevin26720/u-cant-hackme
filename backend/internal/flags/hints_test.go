package flags

import (
	"context"
	"math/big"
	"testing"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/testutil"
)

// Phase 8G formula: round(P × (1 − 0.7 × k / N)); every hint = 30 %, none = 100 %.
func TestPenalizedPoints(t *testing.T) {
	cases := []struct{ p, k, n, want int }{
		{100, 0, 1, 100}, {100, 1, 1, 30},
		{100, 0, 3, 100}, {100, 1, 3, 77}, {100, 2, 3, 53}, {100, 3, 3, 30},
		{100, 0, 5, 100}, {100, 1, 5, 86}, {100, 2, 5, 72}, {100, 3, 5, 58}, {100, 4, 5, 44}, {100, 5, 5, 30},
		{200, 1, 3, 153}, {250, 2, 3, 133}, {150, 3, 3, 45},
		// exact .5 results round half up (a float computation can land just below them)
		{5, 1, 1, 2}, {15, 1, 3, 12}, {25, 1, 5, 22},
		// k is clamped to [0, N]; no hints, no penalty
		{100, 4, 3, 30}, {100, -1, 3, 100}, {100, 2, 0, 100},
	}
	for _, c := range cases {
		if got := PenalizedPoints(c.p, c.k, c.n); got != c.want {
			t.Errorf("PenalizedPoints(%d, %d, %d) = %d, want %d", c.p, c.k, c.n, got, c.want)
		}
	}
	// Cross-check against exact rational arithmetic: floor(P·(10N−7k)/(10N) + 1/2).
	for p := 1; p <= 600; p++ {
		for n := 1; n <= 6; n++ {
			for k := 0; k <= n; k++ {
				r := new(big.Rat).SetFrac64(int64(p*(10*n-7*k)), int64(10*n))
				r.Add(r, big.NewRat(1, 2))
				want := new(big.Int).Quo(r.Num(), r.Denom()).Int64()
				if got := PenalizedPoints(p, k, n); int64(got) != want {
					t.Fatalf("PenalizedPoints(%d, %d, %d) = %d, want %d", p, k, n, got, want)
				}
			}
		}
	}
}

// The penalty is computed at submission and stored; the response and the history use it.
func TestSubmitAppliesHintPenalty(t *testing.T) {
	conn := testutil.DB(t)
	s := NewService(conn, bitacora.NewService(conn))
	ctx := context.Background()
	tpl := testutil.Template(t, conn, "easy", 15)
	if _, err := conn.Exec(`UPDATE lab_templates SET hints = $2 WHERE id = $1`, tpl, `["uno, con coma","dos","tres"]`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Create(ctx, tpl, "CTF{pistas}", 200); err != nil {
		t.Fatal(err)
	}
	helped := testutil.User(t, conn, "user", true, 0)
	if _, err := conn.Exec(`INSERT INTO user_hint_reveals (user_id, template_id, hint_index) VALUES ($1, $2, 0)`, helped, tpl); err != nil {
		t.Fatal(err)
	}
	res, err := s.Submit(ctx, helped, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{pistas}"})
	if err != nil || res.Points != 153 { // 200 × (1 − 0.7/3) = 153.3
		t.Fatalf("1 of 3 hints: %+v %v", res, err)
	}
	var stored int
	if err := conn.Get(&stored, `SELECT uf.points_awarded FROM user_flags uf JOIN flags f ON f.id = uf.flag_id
		WHERE uf.user_id = $1 AND f.template_id = $2`, helped, tpl); err != nil || stored != 153 {
		t.Fatalf("points_awarded = %d %v", stored, err)
	}
	if p, _ := s.Progress(ctx, helped); p.TotalPoints != 153 || p.Submissions[0].Points != 153 {
		t.Fatalf("history must show the penalised points: %+v", p)
	}
	clean := testutil.User(t, conn, "user", true, 0)
	if res, err := s.Submit(ctx, clean, "user", SubmitRequest{TemplateID: tpl, Flag: "CTF{pistas}"}); err != nil || res.Points != 200 {
		t.Fatalf("no hints: %+v %v", res, err)
	}
	// A submission from before 8G (points_awarded NULL) keeps the flag's points.
	legacy := testutil.User(t, conn, "user", true, 0)
	if _, err := conn.Exec(`INSERT INTO user_flags (user_id, flag_id) SELECT $1, id FROM flags WHERE template_id = $2`, legacy, tpl); err != nil {
		t.Fatal(err)
	}
	if p, _ := s.Progress(ctx, legacy); p.TotalPoints != 200 {
		t.Fatalf("legacy submission: %+v", p)
	}
}
