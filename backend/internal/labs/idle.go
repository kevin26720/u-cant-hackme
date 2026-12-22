package labs

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"

	"ctf-platform/backend/internal/models"
)

// trafficNoiseBytes is how many bytes a tunnel moves per check on keepalives
// alone (OpenVPN pings every 10 s). Anything above it means the user is
// really using the lab (browsing it, scanning it, downloading from it).
const trafficNoiseBytes = 8 * 1024

// Heartbeat marks userID's running lab as in use. The frontend calls it every
// minute while the challenge page is visible.
func (s *Service) Heartbeat(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE lab_instances SET last_activity_at = now() WHERE user_id::text = $1 AND status = 'running'`, userID)
	return err
}

// ReleaseIdle frees the lab of every user who stopped using it. A user is idle
// when, for LAB_IDLE_MINUTES, none of these happened: VPN traffic above the
// keepalive noise, a frontend heartbeat, a flag submission. A user whose VPN
// stays disconnected for VPN_DOWN_GRACE_MINUTES is released too, since the lab
// cannot be reached without the tunnel. Only that user's lease ends: a shared
// container keeps running while anyone else is on it.
func (s *Service) ReleaseIdle(ctx context.Context) {
	if s.vpn == nil || s.cfg == nil {
		return
	}
	var leases []models.LabInstance
	if err := s.db.SelectContext(ctx, &leases, `SELECT * FROM lab_instances WHERE status = 'running'`); err != nil {
		slog.Warn("idle check: could not load running labs", "err", err)
		return
	}
	traffic := s.vpn.Traffic(ctx)
	idle := time.Duration(s.cfg.LabIdleMinutes) * time.Minute
	down := time.Duration(s.cfg.VPNDownGraceMinutes) * time.Minute
	now := time.Now()

	for i := range leases {
		l := &leases[i]
		bytes, connected := traffic[l.UserID]

		s.mu.Lock()
		if !connected {
			since, ok := s.vpnDownSince[l.UserID]
			if !ok {
				since = now
				s.vpnDownSince[l.UserID] = since
			}
			s.mu.Unlock()
			if now.Sub(since) >= down {
				slog.Info("releasing lab: VPN disconnected", "user", l.UserID, "lease", l.ID)
				s.releaseLease(ctx, l, models.LabExpired)
			}
			continue
		}
		delete(s.vpnDownSince, l.UserID)
		prev, seen := s.lastBytes[l.UserID]
		s.lastBytes[l.UserID] = bytes
		s.mu.Unlock()

		// A counter that went down means a reconnect, which is activity as well.
		if seen && (bytes < prev || bytes-prev > trafficNoiseBytes) {
			_ = s.Heartbeat(ctx, l.UserID)
			continue
		}
		if now.Sub(l.LastActivityAt) >= idle {
			slog.Info("releasing lab: idle", "user", l.UserID, "lease", l.ID, "idle_for", now.Sub(l.LastActivityAt).Round(time.Second))
			s.releaseLease(ctx, l, models.LabExpired)
		}
	}
}

// releaseLease ends one user's lease (Destroy: a shared container stays while others are on it, and the
// last one out parks it for SHARED_EMPTY_GRACE_SECONDS) and forgets that user's idle bookkeeping.
func (s *Service) releaseLease(ctx context.Context, l *models.LabInstance, status string) {
	if err := s.Destroy(ctx, l, status); err != nil {
		slog.Warn("release failed", "lease", l.ID, "err", err)
		return
	}
	s.mu.Lock()
	delete(s.vpnDownSince, l.UserID)
	delete(s.lastBytes, l.UserID)
	s.mu.Unlock()
}

// ReleaseSolved closes userID's lab on templateID after a correct flag (flags.SetLabRelease), so the user
// can open the next challenge (only one lab runs at a time). The running lease is looked up now; ending it
// (Destroy, the same path as the idle release) runs in the background, because removing a container takes
// seconds and the flag is already counted. A failure there is only logged. It reports whether there was a
// lease to release: a download challenge has none, and then nothing happens.
func (s *Service) ReleaseSolved(ctx context.Context, userID, templateID string) (bool, error) {
	var inst models.LabInstance
	err := s.db.GetContext(ctx, &inst, `SELECT * FROM lab_instances
		WHERE user_id::text = $1 AND template_id::text = $2 AND status = 'running' LIMIT 1`, userID, templateID)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	bctx := context.WithoutCancel(ctx) // the request ends before the container is gone
	run := s.async
	if run == nil {
		run = func(f func()) { go f() }
	}
	run(func() {
		slog.Info("releasing lab: challenge solved", "user", userID, "lease", inst.ID)
		s.releaseLease(bctx, &inst, models.LabStopped)
	})
	return true, nil
}
