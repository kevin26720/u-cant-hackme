package vpn

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// writeCert writes a self-signed certificate valid in [notBefore, notAfter] and its key, as easyrsa
// would lay them out under issued/ and private/.
func writeCert(t *testing.T, pki, cn string, notBefore, notAfter time.Time) []byte {
	t.Helper()
	for _, d := range []string{"issued", "private"} {
		if err := os.MkdirAll(filepath.Join(pki, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: cn}, NotBefore: notBefore, NotAfter: notAfter}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &k.PublicKey, k)
	if err != nil {
		t.Fatal(err)
	}
	crt := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	kb, _ := x509.MarshalECPrivateKey(k)
	key := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kb})
	if err := os.WriteFile(filepath.Join(pki, "issued", cn+".crt"), append([]byte("Certificate:\n    Data: (text dump)\n"), crt...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pki, "private", cn+".key"), key, 0o600); err != nil {
		t.Fatal(err)
	}
	return crt
}

func TestCertExpired(t *testing.T) {
	dir := t.TempDir()
	now := time.Now()
	writeCert(t, dir, "old", now.AddDate(-2, 0, 0), now.AddDate(-1, 0, 0))
	writeCert(t, dir, "new", now.AddDate(0, 0, -1), now.AddDate(1, 0, 0))
	if !certExpired(filepath.Join(dir, "issued", "old.crt"), now) {
		t.Error("an expired certificate must be reported as expired")
	}
	if certExpired(filepath.Join(dir, "issued", "new.crt"), now) {
		t.Error("a valid certificate must not be reported as expired")
	}
	if certExpired(filepath.Join(dir, "issued", "missing.crt"), now) {
		t.Error("a missing file must not count as expired")
	}
	bad := filepath.Join(dir, "issued", "bad.crt")
	_ = os.WriteFile(bad, []byte("not a certificate"), 0o644)
	if certExpired(bad, now) {
		t.Error("an unparsable file must be left alone")
	}
}

// A valid certificate is returned as it is: GenerateClientCert must not touch it (nor need easyrsa).
func TestGenerateClientCertKeepsValidCert(t *testing.T) {
	dir := t.TempDir()
	now := time.Now()
	writeCert(t, dir, "u1", now.AddDate(0, 0, -1), now.AddDate(1, 0, 0))
	path := filepath.Join(dir, "issued", "u1.crt")
	before, _ := os.ReadFile(path)
	s := New(nil, dir, "tcp://localhost:1194")
	if err := s.GenerateClientCert(context.Background(), "u1"); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	after, _ := os.ReadFile(path)
	if !bytes.Equal(before, after) {
		t.Error("a valid certificate was modified")
	}
}

// An expired certificate is dropped before issuing a new one. Without easyrsa in the test environment
// the issuance itself fails, but the old files must already be gone (so easyrsa would not refuse).
func TestGenerateClientCertDropsExpiredCert(t *testing.T) {
	dir := t.TempDir()
	now := time.Now()
	writeCert(t, dir, "u2", now.AddDate(-2, 0, 0), now.AddDate(-1, 0, 0))
	s := New(nil, dir, "tcp://localhost:1194")
	_ = s.GenerateClientCert(context.Background(), "u2") // easyrsa may not exist here
	for _, f := range []string{filepath.Join(dir, "issued", "u2.crt"), filepath.Join(dir, "private", "u2.key")} {
		if _, err := os.Stat(f); err == nil {
			t.Errorf("%s still exists: the expired certificate was not dropped", f)
		}
	}
}

// Simultaneous calls for the same user must not corrupt the certificate: the first one drops the expired
// files and the others see the new state (here easyrsa is missing, so none can finish issuing, but the
// run must not panic or race; `go test -race` checks the lock).
func TestGenerateClientCertConcurrent(t *testing.T) {
	dir := t.TempDir()
	now := time.Now()
	writeCert(t, dir, "u3", now.AddDate(-2, 0, 0), now.AddDate(-1, 0, 0))
	s := New(nil, dir, "tcp://localhost:1194")
	done := make(chan struct{})
	for i := 0; i < 8; i++ {
		go func() { _ = s.GenerateClientCert(context.Background(), "u3"); done <- struct{}{} }()
	}
	for i := 0; i < 8; i++ {
		<-done
	}
}
