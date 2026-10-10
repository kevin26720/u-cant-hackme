// Package vpn manages OpenVPN client certificates (via easyrsa) and attaches
// lab networks to the VPN cluster containers.
package vpn

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/docker/docker/client"
)

type Service struct {
	cli       *client.Client
	pkiPath   string
	serverURL string
	vpnNodes  []string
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
			"cibersistema-haproxy-lb",
		},
	}
}

func fileNonEmpty(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Size() > 0
}

func (s *Service) easyrsa(ctx context.Context, args ...string) error {
	cmd := exec.CommandContext(ctx, "easyrsa", args...)
	cmd.Env = append(os.Environ(), "EASYRSA_PKI="+s.pkiPath)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("easyrsa %s: %w: %s", strings.Join(args, " "), err, strings.TrimSpace(string(out)))
	}
	return nil
}

// GenerateClientCert issues a client certificate for userID (idempotent).
func (s *Service) GenerateClientCert(ctx context.Context, userID string) error {
	slog.Info("generating VPN cert", "user", userID)
	cert := filepath.Join(s.pkiPath, "issued", userID+".crt")
	key := filepath.Join(s.pkiPath, "private", userID+".key")
	if fileNonEmpty(cert) && fileNonEmpty(key) {
		slog.Info("VPN cert already exists", "user", userID)
		return nil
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
	tlsCrypt, _ := read(filepath.Join(s.pkiPath, "tls-crypt.key"), false)
	ta, _ := read(filepath.Join(s.pkiPath, "ta.key"), false)

	proto, host, port := "tcp", "localhost", "1194"
	if parts := strings.SplitN(s.serverURL, "://", 2); len(parts) == 2 {
		proto = parts[0]
		hp := strings.SplitN(parts[1], ":", 2)
		host = hp[0]
		if len(hp) == 2 && hp[1] != "" {
			port = hp[1]
		}
	}
	var b strings.Builder
	fmt.Fprintf(&b, `client
dev tun
proto %s
remote %s %s
resolv-retry infinite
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
`, proto, host, port, strings.TrimSpace(ca), strings.TrimSpace(cert), strings.TrimSpace(key))
	if tlsCrypt != "" {
		fmt.Fprintf(&b, "<tls-crypt>\n%s\n</tls-crypt>\n", strings.TrimSpace(tlsCrypt))
	} else if ta != "" {
		fmt.Fprintf(&b, "<tls-auth>\n%s\n</tls-auth>\nkey-direction 1\n", strings.TrimSpace(ta))
	}
	return b.String(), nil
}

func (s *Service) RevokeCert(ctx context.Context, userID string) {
	slog.Info("revoking VPN cert", "user", userID)
	if err := s.easyrsa(ctx, "--batch", "revoke", userID); err != nil {
		slog.Warn("failed to revoke VPN cert", "user", userID, "err", err)
		return
	}
	if err := s.easyrsa(ctx, "gen-crl"); err != nil {
		slog.Warn("failed to regenerate CRL", "err", err)
	}
}

// ConnectNetwork attaches every VPN node to a lab network (best effort).
func (s *Service) ConnectNetwork(ctx context.Context, networkID string) {
	for _, n := range s.vpnNodes {
		if err := s.cli.NetworkConnect(ctx, networkID, n, nil); err == nil {
			slog.Info("connected VPN node to network", "node", n, "network", networkID)
		}
	}
}

func (s *Service) DisconnectNetwork(ctx context.Context, networkID string) {
	for _, n := range s.vpnNodes {
		_ = s.cli.NetworkDisconnect(ctx, networkID, n, false)
	}
}

func (s *Service) IsAvailable() bool { return true }
