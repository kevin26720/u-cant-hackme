package vpn

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestRenewCRLRegeneratesAndPublishesToEveryNode(t *testing.T) {
	log := fakeEasyrsa(t, "")
	pki, n1, n2 := t.TempDir(), t.TempDir(), t.TempDir()
	if err := os.WriteFile(filepath.Join(pki, "crl.pem"), []byte("CRL"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := svcNoNodes(pki).WithNodeCRLDirs([]string{n1, n2})
	if err := s.RenewCRL(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := calls(t, log); len(got) != 1 || !strings.HasPrefix(got[0], "gen-crl |") {
		t.Fatalf("easyrsa calls = %v, want only gen-crl", got)
	}
	for _, d := range []string{n1, n2} {
		if b, err := os.ReadFile(filepath.Join(d, "crl.pem")); err != nil || string(b) != "CRL" {
			t.Errorf("node CRL = %q, %v", b, err)
		}
	}
}

func TestRenewCRLDoesNotPublishWhenEasyrsaFails(t *testing.T) {
	fakeEasyrsa(t, "gen-crl")
	pki, node := t.TempDir(), t.TempDir()
	if err := os.WriteFile(filepath.Join(pki, "crl.pem"), []byte("OLD"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := svcNoNodes(pki).WithNodeCRLDirs([]string{node}).RenewCRL(context.Background()); err == nil {
		t.Fatal("want an error")
	}
	if _, err := os.Stat(filepath.Join(node, "crl.pem")); err == nil {
		t.Error("CRL published after a failed gen-crl")
	}
}

func TestRunCRLRenewalRenewsAtStartAndRepeatsUntilCancelled(t *testing.T) {
	log := fakeEasyrsa(t, "")
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { svcNoNodes(t.TempDir()).runCRLRenewal(ctx, 10*time.Millisecond); close(done) }()
	deadline := time.Now().Add(5 * time.Second)
	for len(calls(t, log)) < 2 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("did not stop after cancel")
	}
	if n := len(calls(t, log)); n < 2 {
		t.Fatalf("gen-crl ran %d times, want at start and again", n)
	}
}
