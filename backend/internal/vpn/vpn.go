// Package vpn manages OpenVPN client certificates (via easyrsa) and attaches
// lab networks to the VPN cluster containers.
package vpn

import (
	"context"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"log/slog"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/docker/docker/client"

	"ctf-platform/backend/internal/docker"
)

type Service struct {
	cli       *client.Client
	pkiPath   string
	serverURL string
	altURL    string // VPN_SERVER_URL_ALT: segundo extremo explícito, o "off" para desactivarlo
	altPort   string // VPN_ALT_HOST_PORT: puerto del segundo extremo en el mismo host (por defecto 443)
	vpnNodes  []string
	// nodePKIDirs: carpetas (volúmenes) donde cada nodo lee su material público, incluida la CRL.
	// Vacío = los nodos leen la CRL directamente del volumen de la PKI (despliegue de un solo volumen).
	nodePKIDirs []string
	// issueMu serialises GenerateClientCert: two requests for the same user (the background issuance at
	// sign-up and the profile download) used to race inside easyrsa and one of them failed.
	issueMu sync.Mutex
	// mgmtMu serialises every use of the nodes' management interface: OpenVPN serves one client at a time,
	// so concurrent reads fell back to the stale status file and a "kill" could be lost.
	mgmtMu  sync.Mutex
	replies []nodeReply // last read of every node, in node order, reused for sessionsTTL
	readAt  time.Time
	// orphaned reports whether an account was deleted or disabled (see WithOrphanCheck).
	orphaned func(ctx context.Context, userID string) bool
}

// sessionsTTL bounds how often the nodes are asked, however many browsers poll the VPN status or the
// administrator's session list.
const sessionsTTL = 2 * time.Second

// execTimeout bounds each command run inside a node, so that one hung command cannot hold mgmtMu (and with it
// every session read and kill) or stop the ACL sync. The slowest command waits 3 s by itself (nc -w 3).
var execTimeout = 5 * time.Second

func (s *Service) exec(ctx context.Context, node string, cmd []string, stdin string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, execTimeout)
	defer cancel()
	return docker.Exec(ctx, s.cli, node, cmd, stdin)
}

type nodeReply struct {
	content string
	err     error
}

// WithOrphanCheck sets how the handler learns that an account was deleted or disabled while its
// certificate was being issued, so that the new certificate is revoked.
func (s *Service) WithOrphanCheck(f func(ctx context.Context, userID string) bool) *Service {
	s.orphaned = f
	return s
}

// WithAlt configura el segundo extremo (`remote`) del perfil: otra vía de entrada al clúster
// (RNF-04 criterio 2 y RNF-11). Con altURL vacío se usa el mismo host que serverURL y el puerto
// altPort; con altURL "off" se desactiva. Sin llamar a WithAlt el perfil tiene un solo extremo.
func (s *Service) WithAlt(altURL, altPort string) *Service {
	s.altURL, s.altPort = strings.TrimSpace(altURL), strings.TrimSpace(altPort)
	return s
}

// WithNodeCRLDirs indica las carpetas de los nodos a las que hay que copiar la CRL cada vez que
// cambia. Los nodos no montan el volumen de la PKI (ahí está la llave privada de la CA, RNF-05
// criterio 4): cada uno monta solo su propio volumen, y esta copia es lo único que lo mantiene al
// día. Sin carpetas no hace nada.
func (s *Service) WithNodeCRLDirs(dirs []string) *Service {
	s.nodePKIDirs = nil
	for _, d := range dirs {
		if d = strings.TrimSpace(d); d != "" {
			s.nodePKIDirs = append(s.nodePKIDirs, d)
		}
	}
	return s
}

// PublishCRL copia crl.pem de la PKI a cada carpeta de nodo. La copia es atómica (archivo
// temporal en la misma carpeta y rename), de modo que un nodo nunca lee una CRL a medias. Intenta
// con todas las carpetas y devuelve el error de las que fallen: una CRL que no llega a un nodo
// deja entrar a un usuario revocado.
func (s *Service) PublishCRL() error {
	if len(s.nodePKIDirs) == 0 {
		return nil
	}
	data, err := os.ReadFile(filepath.Join(s.pkiPath, "crl.pem"))
	if err != nil {
		return fmt.Errorf("leer crl.pem: %w", err)
	}
	var errs []error
	for _, dir := range s.nodePKIDirs {
		if err := writeFileAtomic(filepath.Join(dir, "crl.pem"), data, 0o644); err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", dir, err))
		}
	}
	return errors.Join(errs...)
}

func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".crl-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // no-op si el rename ya lo movió
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(perm); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// parseServerURL separa "proto://host:port" con los valores por defecto del perfil.
func parseServerURL(u string) (proto, host, port string) {
	proto, host, port = "tcp", "localhost", "1194"
	if parts := strings.SplitN(u, "://", 2); len(parts) == 2 {
		proto = parts[0]
		hp := strings.SplitN(parts[1], ":", 2)
		host = hp[0]
		if len(hp) == 2 && hp[1] != "" {
			port = hp[1]
		}
	}
	return proto, host, port
}

// altRemote devuelve el segundo extremo del perfil, o ok=false si no hay (desactivado,
// sin configurar o igual al principal).
func (s *Service) altRemote(mainHost, mainPort string) (host, port string, ok bool) {
	switch strings.ToLower(s.altURL) {
	case "off", "none", "false", "0":
		return "", "", false
	}
	if s.altURL != "" {
		_, host, port = parseServerURL(s.altURL)
	} else if s.altPort != "" {
		host, port = mainHost, s.altPort
	} else {
		return "", "", false
	}
	if host == mainHost && port == mainPort {
		return "", "", false
	}
	return host, port, true
}

func New(cli *client.Client, pkiPath, serverURL string) *Service {
	return &Service{
		cli:       cli,
		pkiPath:   pkiPath,
		serverURL: serverURL,
		// Must match docker-compose.yml's explicit `container_name:` values.
		vpnNodes: []string{
			"cibersistema-openvpn-node1",
			"cibersistema-openvpn-node2",
			"cibersistema-openvpn-node3",
		},
	}
}

func fileNonEmpty(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Size() > 0
}

// clientCertDays is the validity of issued client certificates.
const clientCertDays = "365"

func (s *Service) easyrsa(ctx context.Context, args ...string) error {
	cmd := exec.CommandContext(ctx, "easyrsa", args...)
	// Client certificates last at most one year (RF-02, criterion 4); easyrsa's default is 825 days.
	cmd.Env = append(os.Environ(), "EASYRSA_PKI="+s.pkiPath, "EASYRSA_CERT_EXPIRE="+clientCertDays)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("easyrsa %s: %w: %s", strings.Join(args, " "), err, strings.TrimSpace(string(out)))
	}
	return nil
}

// certExpired reports whether the PEM certificate at path is past its NotAfter. A file that cannot be
// read or parsed counts as not expired: it is left alone rather than replaced on a guess.
func certExpired(path string, now time.Time) bool {
	data, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	block, _ := pem.Decode(data) // easyrsa writes a text dump before the PEM block; Decode skips it
	if block == nil {
		return false
	}
	c, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return false
	}
	return now.After(c.NotAfter)
}

// dropExpiredClientCert removes the files of an expired client certificate so easyrsa can issue a new one
// for the same CN (it refuses while issued/, private/ or reqs/ still hold the old files). Nothing is
// revoked: an expired certificate is rejected by OpenVPN on its own, and the old entry in index.txt is
// harmless (easyrsa allows several entries per CN).
func (s *Service) dropExpiredClientCert(userID string) {
	for _, f := range []string{
		filepath.Join(s.pkiPath, "issued", userID+".crt"),
		filepath.Join(s.pkiPath, "private", userID+".key"),
		filepath.Join(s.pkiPath, "reqs", userID+".req"),
		filepath.Join(s.pkiPath, "inline", userID+".inline"),
	} {
		if err := os.Remove(f); err != nil && !errors.Is(err, os.ErrNotExist) {
			slog.Warn("could not remove the expired VPN cert file", "file", f, "err", err)
		}
	}
}

// GenerateClientCert issues a client certificate for userID (idempotent). A certificate that already
// expired is replaced by a new one; a valid one is returned as it is.
func (s *Service) GenerateClientCert(ctx context.Context, userID string) error {
	s.issueMu.Lock()
	defer s.issueMu.Unlock()
	slog.Info("generating VPN cert", "user", userID)
	cert := filepath.Join(s.pkiPath, "issued", userID+".crt")
	key := filepath.Join(s.pkiPath, "private", userID+".key")
	if fileNonEmpty(cert) && fileNonEmpty(key) {
		if !certExpired(cert, time.Now()) {
			slog.Info("VPN cert already exists", "user", userID)
			return nil
		}
		slog.Info("VPN cert expired: issuing a new one", "user", userID)
		s.dropExpiredClientCert(userID)
	}
	for _, d := range []string{"issued", "private", "reqs", "certs_by_serial"} {
		if err := os.MkdirAll(filepath.Join(s.pkiPath, d), 0o755); err != nil {
			return err
		}
	}
	caKeyPrivate := filepath.Join(s.pkiPath, "private", "ca.key")
	caKeyRoot := filepath.Join(s.pkiPath, "ca.key")
	if _, err := os.Stat(caKeyPrivate); err != nil {
		if data, rerr := os.ReadFile(caKeyRoot); rerr == nil {
			_ = os.WriteFile(caKeyPrivate, data, 0o600)
		}
	}
	index := filepath.Join(s.pkiPath, "index.txt")
	if _, err := os.Stat(index); err != nil {
		_ = os.WriteFile(index, nil, 0o644)
	}
	serial := filepath.Join(s.pkiPath, "serial")
	if _, err := os.Stat(serial); err != nil {
		_ = os.WriteFile(serial, []byte("1000\n"), 0o644)
	}
	if err := s.easyrsa(ctx, "--batch", "build-client-full", userID, "nopass"); err != nil {
		slog.Error("failed to generate VPN cert", "user", userID, "err", err)
		return err
	}
	return nil
}

// OvpnConfig renders the inline .ovpn profile for a user.
func (s *Service) OvpnConfig(userID string) (string, error) {
	read := func(p string, required bool) (string, error) {
		b, err := os.ReadFile(p)
		if err != nil && required {
			return "", err
		}
		return string(b), nil
	}
	ca, err := read(filepath.Join(s.pkiPath, "ca.crt"), true)
	if err != nil {
		return "", errors.New("invalid .ovpn output or missing certificates")
	}
	cert, err := read(filepath.Join(s.pkiPath, "issued", userID+".crt"), true)
	if err != nil {
		return "", errors.New("invalid .ovpn output or missing certificates")
	}
	key, err := read(filepath.Join(s.pkiPath, "private", userID+".key"), true)
	if err != nil {
		return "", errors.New("invalid .ovpn output or missing certificates")
	}
	// Si la llave tls-crypt existe pero no se puede leer (p. ej. permisos), no se emite un perfil sin ella:
	// los nodos lo rechazarían y el usuario no sabría por qué. Que no exista sí es válido (se usa ta.key).
	tlsCryptB, terr := os.ReadFile(filepath.Join(s.pkiPath, "tls-crypt.key"))
	if terr != nil && !os.IsNotExist(terr) {
		return "", errors.New("invalid .ovpn output or missing certificates")
	}
	tlsCrypt := string(tlsCryptB)
	ta, _ := read(filepath.Join(s.pkiPath, "ta.key"), false)

	proto, host, port := parseServerURL(s.serverURL)
	remotes := fmt.Sprintf("remote %s %s", host, port)
	if ah, ap, ok := s.altRemote(host, port); ok {
		remotes += fmt.Sprintf("\nremote %s %s", ah, ap)
	}
	var b strings.Builder
	fmt.Fprintf(&b, `client
dev tun
proto %s
%s
resolv-retry infinite
# Reintento de conexión acotado: sin esto OpenVPN 2.6 duplica la espera (1, 2, 4... hasta 300 s) y,
# con varios nodos caídos, una reconexión tardó 123,7 s. Con 1 s inicial y tope de 5 s no pasa de ~5 s por intento.
connect-retry 1 5
# Si un puerto no responde (cortafuegos que descarta, balanceador colgado) pasar pronto al siguiente remote:
# por defecto OpenVPN espera 120 s al conectar y 60 s en el saludo TLS.
connect-timeout 10
hand-window 15
nobind
persist-key
persist-tun
remote-cert-tls server
cipher AES-256-GCM
tls-version-min 1.2
tls-cipher TLS-ECDHE-RSA-WITH-AES-256-GCM-SHA384:TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384:TLS-DHE-RSA-WITH-AES-256-GCM-SHA384
verb 3
<ca>
%s
</ca>
<cert>
%s
</cert>
<key>
%s
</key>
`, proto, remotes, strings.TrimSpace(ca), strings.TrimSpace(cert), strings.TrimSpace(key))
	if tlsCrypt != "" {
		fmt.Fprintf(&b, "<tls-crypt>\n%s\n</tls-crypt>\n", strings.TrimSpace(tlsCrypt))
	} else if ta != "" {
		fmt.Fprintf(&b, "<tls-auth>\n%s\n</tls-auth>\nkey-direction 1\n", strings.TrimSpace(ta))
	}
	return b.String(), nil
}

func (s *Service) RevokeCert(ctx context.Context, userID string) {
	slog.Info("revoking VPN cert", "user", userID)
	s.revokeAndPublish(ctx, userID)
	// Always drop the live tunnels, even if the revocation failed: the CRL only stops new handshakes.
	s.KillSessions(ctx, userID)
}

// revokeAndPublish shares issueMu with GenerateClientCert: a revocation waits for an issuance in flight
// (and revokes what it produced), and two easyrsa runs never write index.txt at once.
func (s *Service) revokeAndPublish(ctx context.Context, userID string) {
	s.issueMu.Lock()
	defer s.issueMu.Unlock()
	if err := s.easyrsa(ctx, "--batch", "revoke", userID); err != nil {
		slog.Warn("failed to revoke VPN cert", "user", userID, "err", err)
		return
	}
	if err := s.easyrsa(ctx, "gen-crl"); err != nil {
		slog.Warn("failed to regenerate CRL", "err", err)
	} else if err := s.PublishCRL(); err != nil {
		slog.Error("CRL not published to every node: a revoked user could still open new tunnels there", "err", err)
	}
}

// crlRenewEvery: the CRL expires 180 days after it is generated (easyrsa's default) and an expired one
// makes every node reject every user. Without this it was only regenerated when someone was revoked.
const crlRenewEvery = 24 * time.Hour

// RenewCRL regenerates the CRL and copies it to the nodes. They read it on each new connection, so
// nothing restarts and no session drops.
func (s *Service) RenewCRL(ctx context.Context) error {
	s.issueMu.Lock() // one easyrsa run at a time
	defer s.issueMu.Unlock()
	if err := s.easyrsa(ctx, "gen-crl"); err != nil {
		return err
	}
	return s.PublishCRL()
}

// RunCRLRenewal renews the CRL at start-up and then daily, until ctx is cancelled.
func (s *Service) RunCRLRenewal(ctx context.Context) { s.runCRLRenewal(ctx, crlRenewEvery) }

func (s *Service) runCRLRenewal(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		if err := s.RenewCRL(ctx); err != nil && ctx.Err() == nil {
			slog.Error("CRL not renewed: if it expires, the VPN rejects every user", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// KillSessions disconnects every live tunnel of userID (client cert CN) through
// each node's loopback-only management interface. Best effort: a node that is
// down simply has no session to kill.
func (s *Service) KillSessions(ctx context.Context, userID string) {
	if !validCN(userID) {
		return
	}
	s.mgmtMu.Lock()
	defer s.mgmtMu.Unlock()
	s.readAt = time.Time{} // the cached list is about to be wrong
	for _, n := range s.vpnNodes {
		out, err := s.exec(ctx, n, []string{"nc", "-w", "2", "127.0.0.1", "7505"}, "kill "+userID+"\nquit\n")
		if err != nil {
			slog.Warn("VPN kill failed", "node", n, "err", err)
			continue
		}
		if strings.Contains(out, "SUCCESS") {
			slog.Info("killed VPN session", "user", userID, "node", n)
		}
	}
}

// validCN accepts only the characters of a user ID (UUID), so the value can
// never inject extra management commands.
func validCN(cn string) bool {
	if cn == "" || len(cn) > 64 {
		return false
	}
	for _, r := range cn {
		if !(r == '-' || r >= '0' && r <= '9' || r >= 'a' && r <= 'f' || r >= 'A' && r <= 'F') {
			return false
		}
	}
	return true
}

// ConnectNetwork attaches every VPN node to a lab network (best effort).
func (s *Service) ConnectNetwork(ctx context.Context, networkID string) {
	for _, n := range s.vpnNodes {
		if err := s.cli.NetworkConnect(ctx, networkID, n, nil); err == nil {
			slog.Info("connected VPN node to network", "node", n, "network", networkID)
		}
	}
}

// EnsureNetworks re-attaches any node that is missing one of these lab networks: a recreated node
// comes back on the platform network only, and the labs already running would stay unreachable.
func (s *Service) EnsureNetworks(ctx context.Context, networkIDs []string) {
	if len(networkIDs) == 0 {
		return
	}
	for _, n := range s.vpnNodes {
		info, err := s.cli.ContainerInspect(ctx, n)
		if err != nil || info.NetworkSettings == nil {
			continue
		}
		attached := map[string]bool{}
		for _, e := range info.NetworkSettings.Networks {
			attached[e.NetworkID] = true
		}
		for _, id := range networkIDs {
			if attached[id] {
				continue
			}
			if err := s.cli.NetworkConnect(ctx, id, n, nil); err != nil {
				slog.Debug("could not reconnect VPN node to lab network", "node", n, "network", id, "err", err)
				continue
			}
			slog.Info("reconnected VPN node to lab network", "node", n, "network", id)
		}
	}
}

func (s *Service) DisconnectNetwork(ctx context.Context, networkID string) {
	for _, n := range s.vpnNodes {
		_ = s.cli.NetworkDisconnect(ctx, networkID, n, false)
	}
}

// statusFile is where each node writes its client list (status-version 3). server-node*.conf asks for a
// rewrite every 5 s, but OpenVPN only does it when its event loop wakes up: 5 to 10 s between writes were
// measured (up to 12 s with no clients). Sessions and SessionDetails therefore read live from the management
// interface and the file is only their fallback.
const statusFile = "/run/openvpn-status.log"

// liveStatusCmd asks a node's loopback-only management interface (127.0.0.1:7505) for its current client
// list. The pauses are needed: closing the connection right after the command drops the reply.
const liveStatusCmd = `(sleep 0.1; echo "status 3"; sleep 0.4; echo quit) | nc -w 3 127.0.0.1 7505`

var statusEnd = regexp.MustCompile(`(?m)^END\r?$`)

// nodeStatus returns the client list of node n: live from the management interface, or from the status
// file when that reply is missing or incomplete.
func (s *Service) nodeStatus(ctx context.Context, n string) (string, error) {
	if out, err := s.exec(ctx, n, []string{"sh", "-c", liveStatusCmd}, ""); err == nil && statusEnd.MatchString(out) {
		return out, nil
	}
	return s.exec(ctx, n, []string{"cat", statusFile}, "")
}

// Session is one connected VPN client: which node holds it and the tunnel IP
// OpenVPN assigned it. The client cert CN is the user ID.
type Session struct {
	Node     string `json:"node"`
	TunnelIP string `json:"tunnel_ip"`
}

// Grant lets a user's VPN session reach one lab target.
type Grant struct {
	UserID   string `db:"user_id"`
	TargetIP string `db:"target_ip"`
}

// ParseStatus extracts CN -> tunnel IP from a status-version 3 file
// (tab-separated "CLIENT_LIST\tCN\treal\tvirtual\t..." rows). Clients still
// authenticating (CN "UNDEF") or without an address yet are skipped.
func ParseStatus(content string) map[string]string {
	out := map[string]string{}
	for _, line := range strings.Split(content, "\n") {
		f := strings.Split(strings.TrimRight(line, "\r"), "\t")
		if len(f) < 4 || f[0] != "CLIENT_LIST" {
			continue
		}
		cn, ip := f[1], f[3]
		if cn == "" || cn == "UNDEF" || ip == "" {
			continue
		}
		out[cn] = ip
	}
	return out
}

// Sessions returns every connected client across the cluster, keyed by user
// ID. Nodes that are down or unreadable are skipped.
func (s *Service) Sessions(ctx context.Context) map[string][]Session {
	s.mgmtMu.Lock()
	defer s.mgmtMu.Unlock()
	out := map[string][]Session{}
	s.readNodes(ctx, func(n, content string) {
		for cn, ip := range ParseStatus(content) {
			out[cn] = append(out[cn], Session{Node: n, TunnelIP: ip})
		}
	})
	return out
}

// readNodes reads the client list of every node (see nodeStatus) and hands each one to use, in node order.
// Nodes that are down or unreadable are skipped. The replies are reused for sessionsTTL. The caller must hold
// mgmtMu.
func (s *Service) readNodes(ctx context.Context, use func(node, content string)) {
	if time.Since(s.readAt) >= sessionsTTL {
		s.replies = s.askNodes(ctx)
		s.readAt = time.Now()
	}
	for i, n := range s.vpnNodes {
		if err := s.replies[i].err; err != nil {
			slog.Debug("VPN node status unavailable", "node", n, "err", err)
			continue
		}
		use(n, s.replies[i].content)
	}
}

// forgetFailedRead makes the next read ask the nodes again if any of them failed in the last one.
func (s *Service) forgetFailedRead() {
	s.mgmtMu.Lock()
	defer s.mgmtMu.Unlock()
	for _, r := range s.replies {
		if r.err != nil {
			s.readAt = time.Time{}
			return
		}
	}
}

func (s *Service) askNodes(ctx context.Context) []nodeReply {
	// Not cancelled with the request: the replies are shared with the callers waiting on the lock, and
	// the lock must not be released while a node's management interface may still be busy with this read.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	// One goroutine per node (each live read takes ~0.5 s); the answers are merged in node order so the
	// result does not depend on which node answered first.
	replies := make([]nodeReply, len(s.vpnNodes))
	var wg sync.WaitGroup
	for i, n := range s.vpnNodes {
		wg.Add(1)
		go func(i int, n string) {
			defer wg.Done()
			c, err := s.nodeStatus(ctx, n)
			replies[i] = nodeReply{c, err}
		}(i, n)
	}
	wg.Wait()
	return replies
}

// ActiveSession reports whether userID has a live VPN tunnel.
func (s *Service) ActiveSession(ctx context.Context, userID string) (*Session, bool) {
	if ss := s.Sessions(ctx)[userID]; len(ss) > 0 {
		return &ss[0], true
	}
	return nil, false
}

// ACLRules builds, per node, the LAB_ACL allow rules: one per (session of the
// grant's owner on that node) -> grant target. Every node gets an entry, even
// with no rules, so stale rules on it are flushed. Addresses are validated because the tunnel IP is reported
// by the node and the rules are applied there as root.
func ACLRules(nodes []string, sessions map[string][]Session, grants []Grant) map[string][]string {
	out := make(map[string][]string, len(nodes))
	for _, n := range nodes {
		out[n] = nil
	}
	for _, g := range grants {
		if !isIPv4(g.TargetIP) {
			continue
		}
		for _, sess := range sessions[g.UserID] {
			if _, ok := out[sess.Node]; !ok || !isIPv4(sess.TunnelIP) {
				continue
			}
			out[sess.Node] = append(out[sess.Node],
				fmt.Sprintf("-A LAB_ACL -s %s/32 -d %s/32 -j ACCEPT", sess.TunnelIP, g.TargetIP))
		}
	}
	return out
}

func isIPv4(s string) bool {
	a, err := netip.ParseAddr(s)
	return err == nil && a.Is4()
}

// RestorePayload is the iptables-restore input that atomically replaces the
// LAB_ACL chain with rules (--noflush leaves every other chain alone).
func RestorePayload(rules []string) string {
	var b strings.Builder
	b.WriteString("*filter\n:LAB_ACL - [0:0]\n-F LAB_ACL\n")
	for _, r := range rules {
		b.WriteString(r + "\n")
	}
	b.WriteString("COMMIT\n")
	return b.String()
}

// SyncACL rewrites every node's LAB_ACL so each grant's owner can reach their
// lab only through their own current tunnel IP. Anything not granted is
// dropped by the chain's fall-through in entrypoint.sh. A node that cannot be
// read gets no rules (its tunnel IPs may already belong to someone else), but
// only after a fresh attempt: a remembered failure is not enough.
func (s *Service) SyncACL(ctx context.Context, grants []Grant) {
	s.forgetFailedRead()
	sessions := s.Sessions(ctx)
	for node, rules := range ACLRules(s.vpnNodes, sessions, grants) {
		if _, err := s.exec(ctx, node, []string{"iptables-restore", "--noflush"}, RestorePayload(rules)); err != nil {
			slog.Warn("failed to sync VPN lab ACL", "node", node, "err", err)
		}
	}
}

// IsAvailable reports whether at least one VPN node is answering.
func (s *Service) IsAvailable(ctx context.Context) bool {
	for _, n := range s.vpnNodes {
		if _, err := s.exec(ctx, n, []string{"true"}, ""); err == nil {
			return true
		}
	}
	return false
}

// ParseTraffic extracts CN -> total bytes (received + sent) from a
// status-version 3 file. Columns: CLIENT_LIST, CN, real addr, virtual addr,
// virtual IPv6, bytes received, bytes sent, ...
func ParseTraffic(content string) map[string]int64 {
	out := map[string]int64{}
	for _, line := range strings.Split(content, "\n") {
		f := strings.Split(strings.TrimRight(line, "\r"), "\t")
		if len(f) < 7 || f[0] != "CLIENT_LIST" || f[1] == "" || f[1] == "UNDEF" {
			continue
		}
		rx, err1 := strconv.ParseInt(f[5], 10, 64)
		tx, err2 := strconv.ParseInt(f[6], 10, 64)
		if err1 != nil || err2 != nil {
			continue
		}
		out[f[1]] += rx + tx
	}
	return out
}

// Traffic returns, for every user currently connected, the bytes their tunnel
// has moved (summed over the nodes holding it). A user absent from the map has
// no live tunnel.
func (s *Service) Traffic(ctx context.Context) map[string]int64 {
	out := map[string]int64{}
	for _, n := range s.vpnNodes {
		content, err := s.exec(ctx, n, []string{"cat", statusFile}, "")
		if err != nil {
			continue
		}
		for cn, b := range ParseTraffic(content) {
			out[cn] += b
		}
	}
	return out
}

// SessionDetail is one live tunnel as the administrator sees it (RNF-10.1): who (CN = user ID),
// where it is held, its VPN address, the bytes moved and since when. The "real address" column of the
// node's client list is deliberately left out: behind HAProxy it is always the proxy's address, not the client's.
type SessionDetail struct {
	UserID         string `json:"user_id"`
	Node           string `json:"node"`
	TunnelIP       string `json:"tunnel_ip"`
	BytesReceived  int64  `json:"bytes_received"`
	BytesSent      int64  `json:"bytes_sent"`
	ConnectedSince int64  `json:"connected_since"` // Unix seconds; 0 if the node did not report it
}

// ParseSessionDetails reads every CLIENT_LIST row of a status-version 3 client list, be it the status file or
// the management interface's `status 3` reply (tab-separated: CLIENT_LIST, CN, real addr, virtual addr,
// virtual IPv6, bytes received, bytes sent, connected since, connected since time_t, ...). Every other line
// (">INFO", HEADER, "END", ...) is ignored, and so are clients still authenticating (CN "UNDEF") or without
// a tunnel address.
func ParseSessionDetails(node, content string) []SessionDetail {
	var out []SessionDetail
	for _, line := range strings.Split(content, "\n") {
		f := strings.Split(strings.TrimRight(line, "\r"), "\t")
		if len(f) < 7 || f[0] != "CLIENT_LIST" || f[1] == "" || f[1] == "UNDEF" || f[3] == "" {
			continue
		}
		rx, _ := strconv.ParseInt(f[5], 10, 64)
		tx, _ := strconv.ParseInt(f[6], 10, 64)
		var since int64
		if len(f) > 8 {
			since, _ = strconv.ParseInt(f[8], 10, 64)
		}
		out = append(out, SessionDetail{UserID: f[1], Node: node, TunnelIP: f[3], BytesReceived: rx, BytesSent: tx, ConnectedSince: since})
	}
	return out
}

// SessionDetails returns every live tunnel across the cluster, from the same read as Sessions. Nodes
// that are down or unreadable are skipped.
func (s *Service) SessionDetails(ctx context.Context) []SessionDetail {
	s.mgmtMu.Lock()
	defer s.mgmtMu.Unlock()
	out := []SessionDetail{}
	s.readNodes(ctx, func(n, content string) {
		out = append(out, ParseSessionDetails(n, content)...)
	})
	return out
}
