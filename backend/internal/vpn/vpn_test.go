package vpn

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/docker/docker/client"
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

// RNF-05 criterio 4: los nodos no montan la PKI completa; la CRL les llega por PublishCRL.
func TestPublishCRLCopiesToEveryNodeDir(t *testing.T) {
	pkiDir := pki(t, true)
	os.WriteFile(filepath.Join(pkiDir, "crl.pem"), []byte("CRL-V1\n"), 0o600)
	n1, n2 := t.TempDir(), t.TempDir()
	s := New(nil, pkiDir, "tcp://x:1194").WithNodeCRLDirs([]string{n1, " " + n2 + " ", ""})
	if len(s.nodePKIDirs) != 2 {
		t.Fatalf("dirs = %v, quería 2 (sin vacíos ni espacios)", s.nodePKIDirs)
	}
	if err := s.PublishCRL(); err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{n1, n2} {
		got, err := os.ReadFile(filepath.Join(d, "crl.pem"))
		if err != nil || string(got) != "CRL-V1\n" {
			t.Fatalf("%s: %q %v", d, got, err)
		}
		if st, _ := os.Stat(filepath.Join(d, "crl.pem")); st.Mode().Perm() != 0o644 {
			t.Fatalf("%s: permisos %v, quería 0644 (el nodo corre como openvpn tras arrancar)", d, st.Mode().Perm())
		}
	}
	// Una CRL nueva sustituye a la anterior y no deja temporales.
	os.WriteFile(filepath.Join(pkiDir, "crl.pem"), []byte("CRL-V2\n"), 0o600)
	if err := s.PublishCRL(); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(filepath.Join(n1, "crl.pem"))
	if string(got) != "CRL-V2\n" {
		t.Fatalf("no se actualizó: %q", got)
	}
	if ents, _ := os.ReadDir(n1); len(ents) != 1 {
		t.Fatalf("quedaron archivos temporales: %v", ents)
	}
}

func TestPublishCRLWithoutDirsDoesNothing(t *testing.T) {
	if err := New(nil, t.TempDir(), "tcp://x:1194").PublishCRL(); err != nil {
		t.Fatalf("sin carpetas no debe fallar ni exigir crl.pem: %v", err)
	}
}

func TestPublishCRLReportsFailuresButKeepsGoing(t *testing.T) {
	pkiDir := pki(t, true)
	os.WriteFile(filepath.Join(pkiDir, "crl.pem"), []byte("CRL\n"), 0o600)
	ok := t.TempDir()
	s := New(nil, pkiDir, "tcp://x:1194").WithNodeCRLDirs([]string{filepath.Join(ok, "no-existe"), ok})
	err := s.PublishCRL()
	if err == nil {
		t.Fatal("una carpeta inexistente debe devolver error: el nodo se quedaría sin la CRL nueva")
	}
	if got, _ := os.ReadFile(filepath.Join(ok, "crl.pem")); string(got) != "CRL\n" {
		t.Fatalf("las demás carpetas deben recibirla igualmente: %q", got)
	}
	// Sin crl.pem en la PKI también es un error, no una copia vacía.
	if err := New(nil, t.TempDir(), "x").WithNodeCRLDirs([]string{ok}).PublishCRL(); err == nil {
		t.Fatal("sin crl.pem de origen debe fallar")
	}
}

// Toda revocacion debe dejar la CRL nueva en el volumen de cada nodo: es lo unico que la mantiene
// al dia ahora que los nodos no montan la PKI. easyrsa es un script falso y el daemon de Docker un
// servidor que responde 404 (KillSessions lo tolera: un nodo caido no tiene sesion que cortar).
func TestRevokeCertPublishesTheNewCRLToEveryNode(t *testing.T) {
	bin := t.TempDir()
	fake := "#!/bin/sh\ncase \"$*\" in *gen-crl*) echo CRL-TRAS-REVOCAR > \"$EASYRSA_PKI/crl.pem\";; esac\nexit 0\n"
	if err := os.WriteFile(filepath.Join(bin, "easyrsa"), []byte(fake), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	daemon := httptest.NewServer(http.NotFoundHandler())
	defer daemon.Close()
	cli, err := client.NewClientWithOpts(client.WithHost("tcp://"+strings.TrimPrefix(daemon.URL, "http://")), client.WithVersion("1.45"))
	if err != nil {
		t.Fatal(err)
	}
	pkiDir := pki(t, true)
	os.WriteFile(filepath.Join(pkiDir, "crl.pem"), []byte("CRL-ANTIGUA\n"), 0o600)
	n1, n2, n3 := t.TempDir(), t.TempDir(), t.TempDir()
	for _, d := range []string{n1, n2, n3} {
		os.WriteFile(filepath.Join(d, "crl.pem"), []byte("CRL-ANTIGUA\n"), 0o644)
	}
	s := New(cli, pkiDir, "tcp://x:1194").WithNodeCRLDirs([]string{n1, n2, n3})

	s.RevokeCert(context.Background(), "0a1b2c3d-0000-4000-8000-000000000001")

	for _, d := range []string{n1, n2, n3} {
		got, _ := os.ReadFile(filepath.Join(d, "crl.pem"))
		if string(got) != "CRL-TRAS-REVOCAR\n" {
			t.Fatalf("%s sigue con %q: un nodo aceptaria al usuario revocado", d, got)
		}
	}
}

// The management interface answers with a banner and CRLF line ends before the same rows as the status file;
// the reply is complete only when its END line arrives.
func TestLiveStatusReplyFromManagementInterface(t *testing.T) {
	live := ">INFO:OpenVPN Management Interface Version 5 -- type 'help' for more info\r\n" +
		"TITLE\tOpenVPN 2.6.20\r\n" +
		"CLIENT_LIST\tuser-a\t203.0.113.7:51000\t10.8.1.2\t\t1000\r\n" +
		"END\r\n"
	if !statusEnd.MatchString(live) {
		t.Fatal("a complete reply must be recognised by its END line")
	}
	if got := ParseStatus(live); len(got) != 1 || got["user-a"] != "10.8.1.2" {
		t.Errorf("unexpected sessions: %+v", got)
	}
	banner := ">INFO:OpenVPN Management Interface Version 5 -- type 'help' for more info\r\n"
	if statusEnd.MatchString(banner) {
		t.Fatal("a reply with only the banner is incomplete and must fall back to the status file")
	}
}

