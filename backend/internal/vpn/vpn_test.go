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
	for _, want := range []string{"client", "proto tcp", "remote vpn.example.com 443", "remote-cert-tls server", "connect-retry 1 5",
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

// remotes devuelve las líneas "remote ..." del perfil.
func remotes(cfg string) []string {
	var out []string
	for _, l := range strings.Split(cfg, "\n") {
		if strings.HasPrefix(l, "remote ") {
			out = append(out, l)
		}
	}
	return out
}

func TestOvpnConfigSecondRemote(t *testing.T) {
	cases := []struct {
		name string
		svc  func() *Service
		want []string
	}{
		{"sin WithAlt: un solo remote", func() *Service { return New(nil, pki(t, true), "tcp://vpn.example.com:1194") },
			[]string{"remote vpn.example.com 1194"}},
		{"por defecto: mismo host, puerto 443", func() *Service {
			return New(nil, pki(t, true), "tcp://vpn.example.com:1194").WithAlt("", "443")
		}, []string{"remote vpn.example.com 1194", "remote vpn.example.com 443"}},
		{"puerto alterno cambiado", func() *Service {
			return New(nil, pki(t, true), "tcp://vpn.example.com:1194").WithAlt("", "8443")
		}, []string{"remote vpn.example.com 1194", "remote vpn.example.com 8443"}},
		{"URL explícita", func() *Service {
			return New(nil, pki(t, true), "tcp://vpn.example.com:1194").WithAlt("tcp://otro.example.com:443", "443")
		}, []string{"remote vpn.example.com 1194", "remote otro.example.com 443"}},
		{"off lo desactiva", func() *Service {
			return New(nil, pki(t, true), "tcp://vpn.example.com:1194").WithAlt("off", "443")
		}, []string{"remote vpn.example.com 1194"}},
		{"sin puerto alterno configurado", func() *Service {
			return New(nil, pki(t, true), "tcp://vpn.example.com:1194").WithAlt("", "")
		}, []string{"remote vpn.example.com 1194"}},
		{"igual al principal no se repite", func() *Service {
			return New(nil, pki(t, true), "tcp://vpn.example.com:443").WithAlt("", "443")
		}, []string{"remote vpn.example.com 443"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			cfg, err := c.svc().OvpnConfig("u1")
			if err != nil {
				t.Fatal(err)
			}
			got := remotes(cfg)
			if strings.Join(got, "|") != strings.Join(c.want, "|") {
				t.Fatalf("remotes = %v, quería %v", got, c.want)
			}
		})
	}
}

func TestOvpnConfigFailsIfTLSCryptKeyExistsButIsUnreadable(t *testing.T) {
	dir := pki(t, false)
	// Un directorio con ese nombre existe pero no se puede leer como archivo (falla incluso siendo root).
	if err := os.Mkdir(filepath.Join(dir, "tls-crypt.key"), 0o755); err != nil {
		t.Fatal(err)
	}
	s := New(nil, dir, "tcp://vpn.example.com:443")
	if cfg, err := s.OvpnConfig("u1"); err == nil {
		t.Fatalf("debe fallar en vez de emitir un perfil sin tls-crypt:\n%s", cfg)
	}
}

func TestGenerateCertIsIdempotentWhenCertExists(t *testing.T) {
	// easyrsa is not invoked when both files already exist.
	s := New(nil, pki(t, false), "")
	if err := s.GenerateClientCert(context.Background(), "u1"); err != nil {
		t.Fatal(err)
	}
}

const sampleStatus = "TITLE\tOpenVPN 2.6.12\n" +
	"TIME\t2026-10-16 03:00:00\t1792116000\n" +
	"HEADER\tCLIENT_LIST\tCommon Name\tReal Address\tVirtual Address\tVirtual IPv6 Address\tBytes Received\n" +
	"CLIENT_LIST\tuser-a\t203.0.113.7:51000\t10.8.1.2\t\t1000\n" +
	"CLIENT_LIST\tuser-b\t198.51.100.9:40000\t10.8.1.3\t\t2000\n" +
	"CLIENT_LIST\tUNDEF\t192.0.2.1:1234\t\t\t0\n" +
	"HEADER\tROUTING_TABLE\tVirtual Address\tCommon Name\n" +
	"ROUTING_TABLE\t10.8.1.2\tuser-a\n" +
	"END\n"

func TestParseStatusMapsCNToTunnelIP(t *testing.T) {
	got := ParseStatus(sampleStatus)
	if len(got) != 2 || got["user-a"] != "10.8.1.2" || got["user-b"] != "10.8.1.3" {
		t.Errorf("unexpected sessions: %+v", got)
	}
}

func TestACLRulesOnlyGrantOwnersOnTheirNode(t *testing.T) {
	nodes := []string{"n1", "n2"}
	sessions := map[string][]Session{
		"user-a": {{Node: "n1", TunnelIP: "10.8.1.2"}},
		"user-b": {{Node: "n2", TunnelIP: "10.8.2.5"}},
	}
	grants := []Grant{
		{UserID: "user-a", TargetIP: "172.20.1.2"},
		{UserID: "user-c", TargetIP: "172.20.3.2"}, // not connected: no rule
	}
	got := ACLRules(nodes, sessions, grants)
	if want := []string{"-A LAB_ACL -s 10.8.1.2/32 -d 172.20.1.2/32 -j ACCEPT"}; len(got["n1"]) != 1 || got["n1"][0] != want[0] {
		t.Errorf("n1 rules = %v, want %v", got["n1"], want)
	}
	// n2 must still be present (empty) so its stale rules get flushed.
	if rules, ok := got["n2"]; !ok || len(rules) != 0 {
		t.Errorf("n2 rules = %v (present=%v), want empty", rules, ok)
	}
}

func TestRestorePayloadReplacesOnlyLabACL(t *testing.T) {
	p := RestorePayload([]string{"-A LAB_ACL -s 10.8.1.2/32 -d 172.20.1.2/32 -j ACCEPT"})
	want := "*filter\n:LAB_ACL - [0:0]\n-F LAB_ACL\n-A LAB_ACL -s 10.8.1.2/32 -d 172.20.1.2/32 -j ACCEPT\nCOMMIT\n"
	if p != want {
		t.Errorf("payload:\n%s\nwant:\n%s", p, want)
	}
}

func TestParseTrafficSumsBytesPerUser(t *testing.T) {
	status := "TITLE\tOpenVPN 2.6\n" +
		"CLIENT_LIST\tuser-a\t203.0.113.5:50000\t10.8.1.2\t\t1000\t500\t2026-10-18\t0\tUNDEF\t1\t0\tAES-256-GCM\n" +
		"CLIENT_LIST\tUNDEF\t198.51.100.9:40000\t\t\t10\t10\n" +
		"CLIENT_LIST\tuser-b\t198.51.100.9:40001\t10.8.1.3\t\t2000\t300\t2026-10-18\t0\tUNDEF\t2\t0\tAES-256-GCM\n"
	got := ParseTraffic(status)
	if got["user-a"] != 1500 || got["user-b"] != 2300 || len(got) != 2 {
		t.Fatalf("unexpected traffic map: %v", got)
	}
}
