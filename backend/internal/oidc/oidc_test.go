package oidc

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	testIssuer   = "http://localhost:3001/oidc"
	testAudience = "https://api.ctf.test"
)

type fixture struct {
	srv   *httptest.Server
	key   *ecdsa.PrivateKey
	fetch *atomic.Int32
	v     *Verifier
}

func jwkFor(kid string, k *ecdsa.PublicKey) map[string]string {
	pad := func(b []byte) string {
		out := make([]byte, 48)
		copy(out[48-len(b):], b)
		return base64.RawURLEncoding.EncodeToString(out)
	}
	return map[string]string{"kty": "EC", "crv": "P-384", "kid": kid, "use": "sig", "alg": "ES384",
		"x": pad(k.X.Bytes()), "y": pad(k.Y.Bytes())}
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{key: key, fetch: &atomic.Int32{}}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.fetch.Add(1)
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": []any{jwkFor("k1", &key.PublicKey)}})
	}))
	t.Cleanup(f.srv.Close)
	f.v = New(Config{Issuer: testIssuer, Audience: testAudience, JWKSURI: f.srv.URL})
	return f
}

func (f *fixture) sign(t *testing.T, kid string, key *ecdsa.PrivateKey, mod func(*Claims)) string {
	t.Helper()
	c := &Claims{RegisteredClaims: jwt.RegisteredClaims{
		Issuer: testIssuer, Subject: "logto-user-1", Audience: jwt.ClaimStrings{testAudience},
		IssuedAt: jwt.NewNumericDate(time.Now()), ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
	}}
	if mod != nil {
		mod(c)
	}
	tok := jwt.NewWithClaims(jwt.SigningMethodES384, c)
	tok.Header["kid"] = kid
	s, err := tok.SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestVerifyAcceptsValidToken(t *testing.T) {
	f := newFixture(t)
	c, err := f.v.Verify(context.Background(), f.sign(t, "k1", f.key, nil))
	if err != nil || c.Subject != "logto-user-1" {
		t.Fatalf("%+v %v", c, err)
	}
}

func TestVerifyRejects(t *testing.T) {
	f := newFixture(t)
	other, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	cases := map[string]string{
		"wrong issuer":   f.sign(t, "k1", f.key, func(c *Claims) { c.Issuer = "http://evil/oidc" }),
		"wrong audience": f.sign(t, "k1", f.key, func(c *Claims) { c.Audience = jwt.ClaimStrings{"https://other"} }),
		"expired":        f.sign(t, "k1", f.key, func(c *Claims) { c.ExpiresAt = jwt.NewNumericDate(time.Now().Add(-time.Hour)) }),
		"no exp":         f.sign(t, "k1", f.key, func(c *Claims) { c.ExpiresAt = nil }),
		"no subject":     f.sign(t, "k1", f.key, func(c *Claims) { c.Subject = "" }),
		"foreign key":    f.sign(t, "k1", other, nil),
		"unknown kid":    f.sign(t, "nope", f.key, nil),
		"garbage":        "not.a.jwt",
	}
	for name, tok := range cases {
		if _, err := f.v.Verify(context.Background(), tok); err == nil {
			t.Errorf("%s must be rejected", name)
		}
	}
}

func TestVerifyRejectsNoneAndHMACConfusion(t *testing.T) {
	f := newFixture(t)
	claims := jwt.MapClaims{"iss": testIssuer, "aud": testAudience, "sub": "x", "exp": time.Now().Add(time.Hour).Unix()}

	none, _ := jwt.NewWithClaims(jwt.SigningMethodNone, claims).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := f.v.Verify(context.Background(), none); err == nil {
		t.Fatal("alg=none must be rejected")
	}

	// HS256 signed with the (public) key bytes as the secret.
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	tok.Header["kid"] = "k1"
	hs, _ := tok.SignedString(f.key.X.Bytes())
	if _, err := f.v.Verify(context.Background(), hs); err == nil {
		t.Fatal("HS256 must be rejected")
	}
}

func TestVerifyFailsClosedWhenUnconfigured(t *testing.T) {
	f := newFixture(t)
	v := New(Config{JWKSURI: f.srv.URL})
	if _, err := v.Verify(context.Background(), f.sign(t, "k1", f.key, nil)); err == nil {
		t.Fatal("unconfigured verifier must reject everything")
	}
}

func TestJWKSIsCachedAndRefetchIsRateLimited(t *testing.T) {
	f := newFixture(t)
	for i := 0; i < 5; i++ {
		if _, err := f.v.Verify(context.Background(), f.sign(t, "k1", f.key, nil)); err != nil {
			t.Fatal(err)
		}
	}
	if n := f.fetch.Load(); n != 1 {
		t.Fatalf("JWKS fetched %d times, want 1", n)
	}
	for i := 0; i < 5; i++ {
		_, _ = f.v.Verify(context.Background(), f.sign(t, "rotated", f.key, nil))
	}
	if n := f.fetch.Load(); n != 1 {
		t.Fatalf("unknown kid must not trigger refetch storm, fetched %d times", n)
	}
}

func TestParseJWKSSkipsBadKeys(t *testing.T) {
	if _, err := ParseJWKS([]byte(`{"keys":[{"kty":"oct","kid":"a"}]}`)); err == nil {
		t.Fatal("symmetric keys must not be usable")
	}
	if _, err := ParseJWKS([]byte(`{"keys":[{"kty":"EC","crv":"P-384","kid":"a","x":"AQ","y":"AQ"}]}`)); err == nil {
		t.Fatal("off-curve point must be rejected")
	}
}
