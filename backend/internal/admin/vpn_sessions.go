package admin

import (
	"context"
	"net/http"
	"sort"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/vpn"
)

// VPNSession is one live VPN tunnel with the user it belongs to (RNF-10.1).
type VPNSession struct {
	UserID         string `json:"user_id"`
	Email          string `json:"email"`
	Nickname       string `json:"nickname"`
	Node           string `json:"node"`
	TunnelIP       string `json:"tunnel_ip"`
	BytesReceived  int64  `json:"bytes_received"`
	BytesSent      int64  `json:"bytes_sent"`
	ConnectedSince int64  `json:"connected_since"` // Unix seconds (0 = not reported)
}

// VPNSessionsResponse lists the live tunnels. `Available` is false when no VPN node answers, so the
// panel can tell "nobody is connected" from "the VPN is down".
type VPNSessionsResponse struct {
	Available bool         `json:"available"`
	Count     int          `json:"count"`
	Sessions  []VPNSession `json:"sessions"`
}

// VPNSessions lists the live tunnels of the cluster joined with the users they belong to. The data comes
// from the nodes' status files, rewritten every 5 to 10 s (see statusFile in vpn/vpn.go), so it lags reality
// by that much.
func (s *Service) VPNSessions(ctx context.Context) (*VPNSessionsResponse, error) {
	if s.vpn == nil {
		return &VPNSessionsResponse{Sessions: []VPNSession{}}, nil
	}
	return s.joinVPNSessions(ctx, s.vpn.IsAvailable(ctx), s.vpn.SessionDetails(ctx))
}

// joinVPNSessions adds the e-mail and nickname of each tunnel's user and orders the list (oldest first).
func (s *Service) joinVPNSessions(ctx context.Context, available bool, details []vpn.SessionDetail) (*VPNSessionsResponse, error) {
	res := &VPNSessionsResponse{Available: available, Sessions: []VPNSession{}}
	ids := make([]string, 0, len(details))
	for _, d := range details {
		ids = append(ids, d.UserID)
	}
	type who struct {
		ID       string `db:"id"`
		Email    string `db:"email"`
		Nickname string `db:"nickname"`
	}
	known := map[string]who{}
	if len(ids) > 0 {
		var rows []who
		if err := s.db.SelectContext(ctx, &rows, `SELECT id::text AS id, email, COALESCE(NULLIF(trim(nickname), ''), '') AS nickname
			FROM users WHERE id::text = ANY($1)`, ids); err != nil {
			return nil, err
		}
		for _, w := range rows {
			known[w.ID] = w
		}
	}
	for _, d := range details {
		w := known[d.UserID] // a tunnel whose user no longer exists still shows, with empty name and email
		res.Sessions = append(res.Sessions, VPNSession{
			UserID: d.UserID, Email: w.Email, Nickname: w.Nickname, Node: d.Node, TunnelIP: d.TunnelIP,
			BytesReceived: d.BytesReceived, BytesSent: d.BytesSent, ConnectedSince: d.ConnectedSince,
		})
	}
	sort.Slice(res.Sessions, func(i, j int) bool {
		if res.Sessions[i].ConnectedSince != res.Sessions[j].ConnectedSince {
			return res.Sessions[i].ConnectedSince < res.Sessions[j].ConnectedSince
		}
		return res.Sessions[i].UserID < res.Sessions[j].UserID
	})
	res.Count = len(res.Sessions)
	return res, nil
}

// vpnSessions godoc
//
//	@Summary		Sesiones VPN activas (RNF-10.1)
//	@Description	Túneles VPN conectados ahora mismo en los nodos del clúster: usuario, nodo, IP del túnel, bytes recibidos y enviados y hora de conexión. Los datos se refrescan cada 5 s en los nodos. Requiere rol de staff.
//	@Tags			Admin
//	@Security		BearerAuth
//	@Produce		json
//	@Success		200	{object}	VPNSessionsResponse
//	@Router			/admin/vpn/sessions [get]
func (h *Handler) vpnSessions(w http.ResponseWriter, r *http.Request) error {
	res, err := h.svc.VPNSessions(r.Context())
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}
