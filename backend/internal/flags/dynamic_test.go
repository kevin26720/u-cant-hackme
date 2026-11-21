package flags

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"testing"
	"time"

	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

func TestGenerateAddsRandomSuffixInsideBraces(t *testing.T) {
	re := regexp.MustCompile(`^CTF\{c0mm4nd_1nj3ct10n_pwn3d_[0-9a-f]{16}\}$`)
	a, err := Generate("CTF{c0mm4nd_1nj3ct10n_pwn3d}")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := Generate(" CTF{c0mm4nd_1nj3ct10n_pwn3d} ")
	if !re.MatchString(a) || !re.MatchString(b) {
		t.Fatalf("unexpected format: %q %q", a, b)
	}
	if a == b {
		t.Fatal("two generated flags must differ")
	}
	if c, _ := Generate("plainbase"); !regexp.MustCompile(`^plainbase_[0-9a-f]{16}$`).MatchString(c) {
		t.Fatalf("base without braces: %q", c)
	}
}

func TestGenerateIsUniqueOverManyRuns(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 2000; i++ {
		f, err := Generate("CTF{x}")
		if err != nil {
			t.Fatal(err)
		}
		if seen[f] {
			t.Fatalf("duplicate flag after %d draws", i)
		}
		seen[f] = true
	}
}

// dynamicEnv: a dynamic template with a registered (static, public) flag and two users who each
// had a lease with their own container flag.
type dynamicEnv struct {
	s                  *Service
	tpl, alice, bob    string
	aliceFlag, bobFlag string
}

func newDynamicEnv(t *testing.T) *dynamicEnv {
	t.Helper()
	conn := testutil.DB(t)
	e := &dynamicEnv{s: NewService(conn, bitacora.NewService(conn)), tpl: testutil.Template(t, conn, "easy", 15),
		alice: testutil.User(t, conn, "user", true, 0), bob: testutil.User(t, conn, "user", true, 0)}
	if _, err := conn.Exec(`UPDATE lab_templates SET flag_mode = 'dynamic', flag_base = 'CTF{base}' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.Create(context.Background(), e.tpl, "CTF{base}", 120); err != nil {
		t.Fatal(err)
	}
	e.aliceFlag, _ = Generate("CTF{base}")
	e.bobFlag, _ = Generate("CTF{base}")
	for user, flag := range map[string]string{e.alice: e.aliceFlag, e.bob: e.bobFlag} {
		if _, err := conn.Exec(`INSERT INTO lab_instances (user_id, template_id, expires_at, status, flag_hash)
			VALUES ($1,$2,$3,'stopped',$4)`, user, e.tpl, time.Now().Add(time.Hour), Hash(flag)); err != nil {
			t.Fatal(err)
		}
	}
	return e
}

func httpStatus(err error) int {
	var he *httpx.Error
	if errors.As(err, &he) {
		return he.Status
	}
	return 0
}

func TestDynamicSubmitAcceptsOnlyOwnContainerFlag(t *testing.T) {
	e := newDynamicEnv(t)
	ctx := context.Background()
	submit := func(user, flag string) (*SubmitResponse, error) {
		return e.s.Submit(ctx, user, "user", SubmitRequest{TemplateID: e.tpl, Flag: flag})
	}

	// Rejections all look the same: 400 "Incorrect flag".
	for name, flag := range map[string]string{
		"another user's flag":           e.bobFlag,
		"the static flag (public)":      "CTF{base}",
		"a wrong flag":                  "CTF{base_0000000000000000}",
		"own flag with a changed digit": e.aliceFlag[:len(e.aliceFlag)-2] + "x}",
	} {
		_, err := submit(e.alice, flag)
		var he *httpx.Error
		if !errors.As(err, &he) || he.Status != http.StatusBadRequest || he.Message != "Incorrect flag" {
			t.Errorf("%s: want 400 Incorrect flag, got %v", name, err)
		}
	}

	res, err := submit(e.alice, " "+e.aliceFlag+"\n")
	if err != nil || res.Points != 120 {
		t.Fatalf("own flag must be accepted with the template's points: %+v %v", res, err)
	}
	if _, err := submit(e.alice, e.aliceFlag); httpStatus(err) != http.StatusBadRequest {
		t.Fatalf("second submission must be rejected, got %v", err)
	}
	if res, err := submit(e.bob, e.bobFlag); err != nil || res.Points != 120 {
		t.Fatalf("bob's own flag: %+v %v", res, err)
	}
}

func TestDynamicSubmitUnknownTemplate(t *testing.T) {
	e := newDynamicEnv(t)
	_, err := e.s.Submit(context.Background(), e.alice, "user", SubmitRequest{TemplateID: "00000000-0000-0000-0000-000000000000", Flag: e.aliceFlag})
	if httpStatus(err) != http.StatusBadRequest {
		t.Fatalf("unknown template: want 400, got %v", err)
	}
}

func TestStaticTemplateIgnoresInstanceFlags(t *testing.T) {
	e := newDynamicEnv(t)
	if _, err := e.s.db.Exec(`UPDATE lab_templates SET flag_mode = 'static' WHERE id = $1`, e.tpl); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err := e.s.Submit(ctx, e.alice, "user", SubmitRequest{TemplateID: e.tpl, Flag: e.aliceFlag}); httpStatus(err) != http.StatusBadRequest {
		t.Fatalf("a static template only accepts its registered flag, got %v", err)
	}
	if _, err := e.s.Submit(ctx, e.alice, "user", SubmitRequest{TemplateID: e.tpl, Flag: "CTF{base}"}); err != nil {
		t.Fatalf("registered flag on a static template: %v", err)
	}
}
