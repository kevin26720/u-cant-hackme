package vpn

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

const testUID = "b8ab47d9-7ddd-4ce1-909c-628049d3170d"

// fakeEasyrsa puts an `easyrsa` stub first in PATH. It appends "<args> | PKI=<EASYRSA_PKI>" to a log
// and exits 1 when the first non-flag argument equals failOn ("" = never fail). Returns the log path.
func fakeEasyrsa(t *testing.T, failOn string) string {
	t.Helper()
	dir := t.TempDir()
	log := filepath.Join(dir, "calls.log")
	script := "#!/bin/sh\n" +
		"echo \"$* | PKI=$EASYRSA_PKI\" >> \"" + log + "\"\n" +
		"for a in \"$@\"; do [ \"$a\" = \"" + failOn + "\" ] && [ -n \"" + failOn + "\" ] && exit 1; done\n" +
		"exit 0\n"
	if err := os.WriteFile(filepath.Join(dir, "easyrsa"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	return log
}

func calls(t *testing.T, log string) []string {
	t.Helper()
	b, err := os.ReadFile(log)
	if err != nil {
		return nil
	}
	return strings.Split(strings.TrimSpace(string(b)), "\n")
}

// A Service with no nodes: KillSessions iterates nothing, so no Docker client is needed.
func svcNoNodes(pki string) *Service { return &Service{pkiPath: pki} }

func TestRevokeCertRevokesThenRegeneratesCRL(t *testing.T) {
	log := fakeEasyrsa(t, "")
	pki := t.TempDir()
	svcNoNodes(pki).RevokeCert(context.Background(), testUID)
	got := calls(t, log)
	if len(got) != 2 {
		t.Fatalf("easyrsa calls = %v, want revoke then gen-crl", got)
	}
	if want := "--batch revoke " + testUID + " | PKI=" + pki; got[0] != want {
		t.Errorf("call 1 = %q, want %q", got[0], want)
	}
	if want := "gen-crl | PKI=" + pki; got[1] != want {
		t.Errorf("call 2 = %q, want %q", got[1], want)
	}
}

func TestRevokeCertStopsWhenRevokeFails(t *testing.T) {
	log := fakeEasyrsa(t, "revoke")
	svcNoNodes(t.TempDir()).RevokeCert(context.Background(), testUID)
	got := calls(t, log)
	if len(got) != 1 || !strings.Contains(got[0], "revoke") {
		t.Fatalf("easyrsa calls = %v, want only the failed revoke (no CRL)", got)
	}
}

func TestRevokeCertContinuesAfterCRLFailure(t *testing.T) {
	// gen-crl failure is only logged and must not abort the flow (the session kill itself needs real nodes: see the integration test).
	log := fakeEasyrsa(t, "gen-crl")
	svcNoNodes(t.TempDir()).RevokeCert(context.Background(), testUID)
	if got := calls(t, log); len(got) != 2 {
		t.Fatalf("easyrsa calls = %v, want revoke and gen-crl attempted", got)
	}
}

func TestKillSessionsIgnoresInvalidCNWithoutTouchingNodes(t *testing.T) {
	// cli is nil: if validCN did not stop the call, docker.Exec would dereference it and panic.
	s := &Service{vpnNodes: []string{"cibersistema-openvpn-node1"}}
	for _, cn := range []string{"", "a\nkill b", "x; kill all", "../etc", strings.Repeat("a", 65)} {
		s.KillSessions(context.Background(), cn)
	}
}

// ---- handlers ----

func asUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(httpx.WithUser(r.Context(), httpx.User{ID: testUID, Email: "u@x", Role: "user"})))
	})
}

func do(h http.Handler, method, path string) *httptest.ResponseRecorder {
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, httptest.NewRequest(method, path, nil))
	return rr
}

func router(s *Service, auth func(http.Handler) http.Handler) http.Handler {
	r := chi.NewRouter()
	r.Route("/vpn", NewHandler(s, auth).Routes)
	return r
}

func TestRoutesApplyAuthToEveryEndpoint(t *testing.T) {
	deny := func(http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusForbidden) })
	}
	h := router(svcNoNodes(t.TempDir()), deny)
	for _, c := range [][2]string{{"GET", "/vpn/config"}, {"POST", "/vpn/generate"}, {"GET", "/vpn/status"}} {
		if rr := do(h, c[0], c[1]); rr.Code != http.StatusForbidden {
			t.Errorf("%s %s = %d, want 403 from the auth middleware", c[0], c[1], rr.Code)
		}
	}
}

func TestHandlersRejectRequestsWithoutUser(t *testing.T) {
	passthrough := func(next http.Handler) http.Handler { return next }
	h := router(svcNoNodes(t.TempDir()), passthrough)
	for _, c := range [][2]string{{"GET", "/vpn/config"}, {"POST", "/vpn/generate"}, {"GET", "/vpn/status"}} {
		if rr := do(h, c[0], c[1]); rr.Code != http.StatusUnauthorized {
			t.Errorf("%s %s = %d, want 401", c[0], c[1], rr.Code)
		}
	}
}

func TestConfigHandlerServesOnlyTheCallersProfile(t *testing.T) {
	pkiDir := pki(t, false)
	// The caller is testUID: another user's cert must never be served.
	other := "11111111-2222-3333-4444-555555555555"
	os.WriteFile(filepath.Join(pkiDir, "issued", other+".crt"), []byte("OTHER-CERT\n"), 0o644)
	os.WriteFile(filepath.Join(pkiDir, "private", other+".key"), []byte("OTHER-KEY\n"), 0o644)
	os.WriteFile(filepath.Join(pkiDir, "issued", testUID+".crt"), []byte("MY-CERT\n"), 0o644)
	os.WriteFile(filepath.Join(pkiDir, "private", testUID+".key"), []byte("MY-KEY\n"), 0o644)

	rr := do(router(New(nil, pkiDir, "tcp://vpn.example.com:1194"), asUser), "GET", "/vpn/config")
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", rr.Code, rr.Body)
	}
	if ct := rr.Header().Get("Content-Type"); ct != "application/x-openvpn-profile" {
		t.Errorf("Content-Type = %q", ct)
	}
	if cd := rr.Header().Get("Content-Disposition"); cd != `attachment; filename="ctf-b8ab47d9.ovpn"` {
		t.Errorf("Content-Disposition = %q", cd)
	}
	body := rr.Body.String()
	if !strings.Contains(body, "MY-CERT") || !strings.Contains(body, "MY-KEY") {
		t.Errorf("profile lacks the caller's credentials:\n%s", body)
	}
	if strings.Contains(body, "OTHER-") {
		t.Errorf("profile leaks another user's credentials:\n%s", body)
	}
}

func TestConfigHandlerWithoutCertIs500(t *testing.T) {
	rr := do(router(New(nil, pki(t, false), ""), asUser), "GET", "/vpn/config") // pki() only has u1
	if rr.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", rr.Code)
	}
	if !strings.Contains(rr.Body.String(), "certificate has been generated") {
		t.Errorf("unexpected message: %s", rr.Body)
	}
}

func TestGenerateHandlerIsIdempotentAndReports201(t *testing.T) {
	log := fakeEasyrsa(t, "")
	pkiDir := t.TempDir()
	os.MkdirAll(filepath.Join(pkiDir, "issued"), 0o755)
	os.MkdirAll(filepath.Join(pkiDir, "private"), 0o755)
	os.WriteFile(filepath.Join(pkiDir, "issued", testUID+".crt"), []byte("C"), 0o644)
	os.WriteFile(filepath.Join(pkiDir, "private", testUID+".key"), []byte("K"), 0o644)

	rr := do(router(svcNoNodes(pkiDir), asUser), "POST", "/vpn/generate")
	if rr.Code != http.StatusCreated {
		t.Fatalf("status = %d, body %s", rr.Code, rr.Body)
	}
	if got := calls(t, log); len(got) != 0 {
		t.Errorf("easyrsa ran for an existing cert: %v", got)
	}
}

func TestGenerateHandlerIssuesCertForTheCaller(t *testing.T) {
	log := fakeEasyrsa(t, "")
	rr := do(router(svcNoNodes(t.TempDir()), asUser), "POST", "/vpn/generate")
	if rr.Code != http.StatusCreated {
		t.Fatalf("status = %d, body %s", rr.Code, rr.Body)
	}
	got := calls(t, log)
	if len(got) != 1 || !strings.HasPrefix(got[0], "--batch build-client-full "+testUID+" nopass") {
		t.Errorf("easyrsa calls = %v, want build-client-full for the caller only", got)
	}
}

func TestGenerateHandlerReports500WhenEasyrsaFails(t *testing.T) {
	fakeEasyrsa(t, "build-client-full")
	rr := do(router(svcNoNodes(t.TempDir()), asUser), "POST", "/vpn/generate")
	if rr.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", rr.Code)
	}
}

func TestStatusHandlerWithNoNodesReportsUnavailableAndDisconnected(t *testing.T) {
	rr := do(router(svcNoNodes(t.TempDir()), asUser), "GET", "/vpn/status")
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", rr.Code, rr.Body)
	}
	var res StatusResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &res); err != nil {
		t.Fatalf("body is not a StatusResponse: %v: %s", err, rr.Body)
	}
	if res.Available || res.Connected || res.TunnelIP != nil {
		t.Errorf("got %+v, want all false/nil", res)
	}
}

// ---- with a fake Docker daemon: the session kill and the status/ACL paths really run ----

var threeNodes = []string{"cibersistema-openvpn-node1", "cibersistema-openvpn-node2", "cibersistema-openvpn-node3"}

func TestKillSessionsSendsKillToEveryNodeAndSurvivesADownNode(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	d.down[threeNodes[1]] = true // node2 down: must not stop node3
	s.KillSessions(context.Background(), testUID)
	for _, n := range []string{threeNodes[0], threeNodes[2]} {
		c := d.callsTo(n)
		if len(c) != 1 {
			t.Fatalf("%s got %d exec calls, want 1", n, len(c))
		}
		if got := strings.Join(c[0].Cmd, " "); got != "nc -w 2 127.0.0.1 7505" {
			t.Errorf("%s cmd = %q (management must be reached on the node's loopback only)", n, got)
		}
		if want := "kill " + testUID + "\nquit\n"; c[0].Stdin != want {
			t.Errorf("%s stdin = %q, want %q", n, c[0].Stdin, want)
		}
	}
	if c := d.callsTo(threeNodes[1]); len(c) != 0 {
		t.Errorf("down node recorded calls: %v", c)
	}
}

func TestKillSessionsWithInvalidCNSendsNothing(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	s.KillSessions(context.Background(), "a\nkill other-user")
	if len(d.calls) != 0 {
		t.Errorf("an injected CN reached the nodes: %v", d.calls)
	}
}

func TestRevokeCertAlwaysKillsSessions(t *testing.T) {
	cases := []struct {
		name, failOn string
	}{
		{"revoke ok", ""},
		{"gen-crl fails but the kill still happens", "gen-crl"},
		{"revoke fails but the live tunnel is still cut", "revoke"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			fakeEasyrsa(t, c.failOn)
			s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
			s.RevokeCert(context.Background(), testUID)
			for _, n := range threeNodes {
				if got := len(d.callsTo(n)); got != 1 {
					t.Errorf("%s: %d kill calls, want 1", n, got)
				}
			}
		})
	}
}

func TestSessionsReusesARecentRead(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	s.Sessions(context.Background())
	s.Sessions(context.Background())
	s.SessionDetails(context.Background())
	if got := len(d.callsTo(threeNodes[0])); got != 2 { // one live read plus its file fallback
		t.Errorf("%d commands on the node, want 2: later calls must use the cached replies", got)
	}
}

func TestGenerateRevokesTheCertOfAnOrphanedAccount(t *testing.T) {
	log := fakeEasyrsa(t, "")
	s, _ := svcWithDaemon(t, t.TempDir(), threeNodes...)
	s.WithOrphanCheck(func(context.Context, string) bool { return true })
	rr := do(router(s, asUser), "POST", "/vpn/generate")
	if rr.Code < 400 {
		t.Errorf("status %d, want an error for a disabled account", rr.Code)
	}
	if got := strings.Join(calls(t, log), ";"); !strings.Contains(got, "--batch revoke "+testUID) {
		t.Errorf("easyrsa calls = %q, want a revoke", got)
	}
}

func TestEnsureNetworksReconnectsOnlyWhatANodeIsMissing(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	d.attached = map[string][]string{
		threeNodes[0]: {"lab-a", "lab-b"}, // complete
		threeNodes[1]: {"lab-a"},          // missing one
		// threeNodes[2] was just recreated: it has neither
	}
	s.EnsureNetworks(context.Background(), []string{"lab-a", "lab-b"})
	want := []string{"lab-b>" + threeNodes[1], "lab-a>" + threeNodes[2], "lab-b>" + threeNodes[2]}
	if got := strings.Join(d.connects, ","); got != strings.Join(want, ",") {
		t.Errorf("connects = %q, want %q", got, strings.Join(want, ","))
	}
}

func statusFor(cn, ip string) string {
	return "TITLE\tOpenVPN\nCLIENT_LIST\t" + cn + "\t172.30.0.9:5555\t" + ip + "\t\t100\t200\tx\t1\t" + cn + "\t0\t0\n"
}

func TestStatusHandlerReportsTheCallersOwnTunnel(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	other := "11111111-2222-3333-4444-555555555555"
	d.stdout[threeNodes[0]] = statusFor(other, "10.8.1.5")
	d.stdout[threeNodes[2]] = statusFor(testUID, "10.8.3.7")
	rr := do(router(s, asUser), "GET", "/vpn/status")
	var res StatusResponse
	if err := json.Unmarshal(rr.Body.Bytes(), &res); err != nil {
		t.Fatalf("%v: %s", err, rr.Body)
	}
	if !res.Available || !res.Connected || res.TunnelIP == nil || *res.TunnelIP != "10.8.3.7" {
		t.Errorf("got %+v, want available+connected with the caller's own IP 10.8.3.7 (not %s's)", res, other)
	}
}

func TestSyncACLWritesEachGrantOnlyOnTheNodeHoldingTheOwnersTunnel(t *testing.T) {
	s, d := svcWithDaemon(t, t.TempDir(), threeNodes...)
	d.stdout[threeNodes[0]] = statusFor(testUID, "10.8.1.4")
	s.SyncACL(context.Background(), []Grant{{UserID: testUID, TargetIP: "172.20.5.9"}})
	rule := "-A LAB_ACL -s 10.8.1.4/32 -d 172.20.5.9/32 -j ACCEPT"
	find := func(n string) (execCall, bool) {
		for _, c := range d.callsTo(n) {
			if strings.HasPrefix(strings.Join(c.Cmd, " "), "iptables-restore") {
				return c, true
			}
		}
		return execCall{}, false
	}
	c1, ok := find(threeNodes[0])
	if !ok || !strings.Contains(c1.Stdin, rule) {
		t.Errorf("node1 payload lacks %q: %+v", rule, c1)
	}
	for _, n := range threeNodes[1:] {
		c, ok := find(n)
		if !ok {
			t.Errorf("%s never got its chain rewritten (stale rules would survive)", n)
		} else if strings.Contains(c.Stdin, "ACCEPT") {
			t.Errorf("%s got an ACCEPT rule it must not have: %q", n, c.Stdin)
		}
	}
}
