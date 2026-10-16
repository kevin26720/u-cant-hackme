// Package oidc verifies Logto-issued access tokens (JWTs) against the
// provider's JWKS: signature, issuer, audience (the API resource) and expiry.
package oidc

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	jwksTTL        = time.Hour
	jwksMinRefetch = 30 * time.Second
	clockLeeway    = 30 * time.Second
)

// Asymmetric algorithms only: an HMAC alg (or "none") can never be accepted,
// which closes the classic alg-confusion attack.
var allowedAlgs = []string{"ES256", "ES384", "ES512", "RS256", "RS384", "RS512", "PS256", "PS384", "PS512"}

// Claims are the access-token claims the backend cares about.
type Claims struct {
	Scope string `json:"scope"`
	jwt.RegisteredClaims
}

// Config describes the trusted issuer.
type Config struct {
	// Issuer is the exact `iss` the tokens carry (Logto: <public endpoint>/oidc).
	Issuer string
	// Audience is the API resource indicator the tokens must be issued for.
	Audience string
	// JWKSURI is where the signing keys are fetched from; it may be an
	// internal address that differs from the public issuer.
	JWKSURI string
	// Host overrides the Host header on JWKS requests (Logto validates it
	// against its configured ENDPOINT). Empty keeps the URL's host.
	Host string
}

type Verifier struct {
	cfg  Config
	http *http.Client

	mu        sync.Mutex
	keys      map[string]crypto.PublicKey
	fetchedAt time.Time
	lastTry   time.Time
}

func New(cfg Config) *Verifier {
	return &Verifier{cfg: cfg, http: &http.Client{Timeout: 10 * time.Second}}
}

// Verify validates the raw JWT and returns its claims.
func (v *Verifier) Verify(ctx context.Context, raw string) (*Claims, error) {
	if v.cfg.Issuer == "" || v.cfg.Audience == "" || v.cfg.JWKSURI == "" {
		// Fail closed: never accept tokens when the trust anchor isn't configured.
		return nil, errors.New("oidc: issuer, audience and JWKS URI must be configured")
	}
	claims := &Claims{}
	tok, err := jwt.ParseWithClaims(raw, claims, func(t *jwt.Token) (any, error) {
		kid, _ := t.Header["kid"].(string)
		return v.key(ctx, kid)
	},
		jwt.WithValidMethods(allowedAlgs),
		jwt.WithIssuer(v.cfg.Issuer),
		jwt.WithAudience(v.cfg.Audience),
		jwt.WithExpirationRequired(),
		jwt.WithLeeway(clockLeeway),
	)
	if err != nil {
		return nil, fmt.Errorf("oidc: invalid token: %w", err)
	}
	if !tok.Valid || claims.Subject == "" {
		return nil, errors.New("oidc: invalid token")
	}
	return claims, nil
}

func (v *Verifier) key(ctx context.Context, kid string) (crypto.PublicKey, error) {
	v.mu.Lock()
	defer v.mu.Unlock()

	fresh := time.Since(v.fetchedAt) < jwksTTL
	if k, ok := v.keys[kid]; ok && fresh {
		return k, nil
	}
	// Unknown kid (key rotation) or stale cache: refetch, but not more than
	// once per jwksMinRefetch so garbage tokens can't hammer the provider.
	if time.Since(v.lastTry) >= jwksMinRefetch {
		v.lastTry = time.Now()
		keys, err := v.fetch(ctx)
		if err != nil {
			if k, ok := v.keys[kid]; ok { // serve the stale key rather than lock everyone out
				return k, nil
			}
			return nil, err
		}
		v.keys, v.fetchedAt = keys, time.Now()
	}
	if k, ok := v.keys[kid]; ok {
		return k, nil
	}
	return nil, fmt.Errorf("oidc: unknown signing key %q", kid)
}

type jwk struct {
	Kty string `json:"kty"`
	Kid string `json:"kid"`
	Use string `json:"use"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
	N   string `json:"n"`
	E   string `json:"e"`
}

func (v *Verifier) fetch(ctx context.Context) (map[string]crypto.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.cfg.JWKSURI, nil)
	if err != nil {
		return nil, err
	}
	if v.cfg.Host != "" {
		req.Host = v.cfg.Host
	}
	resp, err := v.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("oidc: fetching JWKS: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("oidc: JWKS endpoint returned %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	return ParseJWKS(body)
}

// ParseJWKS turns a JWKS document into a kid → public key map. Keys that are
// not usable for signature verification are skipped.
func ParseJWKS(data []byte) (map[string]crypto.PublicKey, error) {
	var doc struct {
		Keys []jwk `json:"keys"`
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("oidc: malformed JWKS: %w", err)
	}
	keys := make(map[string]crypto.PublicKey, len(doc.Keys))
	for _, k := range doc.Keys {
		if k.Use != "" && k.Use != "sig" {
			continue
		}
		pub, err := k.publicKey()
		if err != nil {
			continue
		}
		keys[k.Kid] = pub
	}
	if len(keys) == 0 {
		return nil, errors.New("oidc: JWKS contains no usable keys")
	}
	return keys, nil
}

func b64(s string) (*big.Int, error) {
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(s, "="))
	if err != nil || len(b) == 0 {
		return nil, errors.New("bad base64url")
	}
	return new(big.Int).SetBytes(b), nil
}

func (k jwk) publicKey() (crypto.PublicKey, error) {
	switch k.Kty {
	case "EC":
		var curve elliptic.Curve
		switch k.Crv {
		case "P-256":
			curve = elliptic.P256()
		case "P-384":
			curve = elliptic.P384()
		case "P-521":
			curve = elliptic.P521()
		default:
			return nil, fmt.Errorf("unsupported curve %q", k.Crv)
		}
		x, err := b64(k.X)
		if err != nil {
			return nil, err
		}
		y, err := b64(k.Y)
		if err != nil {
			return nil, err
		}
		if !curve.IsOnCurve(x, y) {
			return nil, errors.New("EC point is not on the curve")
		}
		return &ecdsa.PublicKey{Curve: curve, X: x, Y: y}, nil
	case "RSA":
		n, err := b64(k.N)
		if err != nil {
			return nil, err
		}
		e, err := b64(k.E)
		if err != nil || !e.IsInt64() || e.Int64() < 3 || e.Int64() > 1<<31-1 {
			return nil, errors.New("bad RSA exponent")
		}
		if n.BitLen() < 2048 {
			return nil, errors.New("RSA key too small")
		}
		return &rsa.PublicKey{N: n, E: int(e.Int64())}, nil
	}
	return nil, fmt.Errorf("unsupported key type %q", k.Kty)
}
