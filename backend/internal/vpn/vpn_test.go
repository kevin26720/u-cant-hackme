package vpn

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func pki(t *testing.T, withTLS bool) string {
	t.Helper()
	dir := t.TempDir()
	for _, d := range []string{"issued", "private"} {
		os.MkdirAll(filepath.Join(dir, d), 0o755)
	}
	w := func(p, c string) { os.WriteFile(filepath.Join(dir, p), []byte(c), 0o644) }
	w("ca.crt", "CA-DATA\n")
	w("issued/u1.crt", "CERT-DATA\n")
	w("private/u1.key", "KEY-DATA\n")
	if withTLS {
		w("tls-crypt.key", "TLS-DATA\n")
	}
	return dir
}

func TestOvpnConfigContent(t *testing.T) {
	s := New(nil, pki(t, true), "tcp://vpn.example.com:443")
	cfg, err := s.OvpnConfig("u1")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"client", "proto tcp", "remote vpn.example.com 443", "remote-cert-tls server",
		"<ca>\nCA-DATA\n</ca>", "<cert>\nCERT-DATA\n</cert>", "<key>\nKEY-DATA\n</key>", "<tls-crypt>\nTLS-DATA\n</tls-crypt>"} {
		if !strings.Contains(cfg, want) {
			t.Errorf("missing %q in:\n%s", want, cfg)
		}
	}
}

func TestOvpnConfigDefaultsAndMissingCert(t *testing.T) {
	s := New(nil, pki(t, false), "")
	cfg, err := s.OvpnConfig("u1")
	if err != nil || !strings.Contains(cfg, "remote localhost 1194") || strings.Contains(cfg, "tls-crypt") {
		t.Fatalf("%v\n%s", err, cfg)
	}
	if _, err := s.OvpnConfig("nobody"); err == nil {
		t.Fatal("missing certificate must error")
	}
}

func TestGenerateCertIsIdempotentWhenCertExists(t *testing.T) {
	// easyrsa is not invoked when both files already exist.
	s := New(nil, pki(t, false), "")
	if err := s.GenerateClientCert(context.Background(), "u1"); err != nil {
		t.Fatal(err)
	}
}
