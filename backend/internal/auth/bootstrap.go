package auth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/models"
)

// BootstrapAdmin creates (or promotes) the admin user from ADMIN_EMAIL/ADMIN_PASSWORD. ADMIN_EMAIL must be an
// @uchm.com address (the reserved staff domain); any other address is refused and nothing is created.
// The identity is created in Logto (Management API, M2M); the password lives
// only there, the local row just carries the role.
func BootstrapAdmin(ctx context.Context, db *sqlx.DB, cfg *config.Config, l *logto.Service) error {
	email, password := cfg.AdminEmail, cfg.AdminPassword
	if email == "" || password == "" {
		slog.Info("Admin bootstrap skipped: ADMIN_EMAIL/ADMIN_PASSWORD not set.")
		return nil
	}
	// Staff accounts (moderador and admin) live in the reserved domain, and nobody else can register in it
	// (staffpolicy.go): an admin outside it would not be told apart from a player.
	if !IsStaffEmail(email) {
		slog.Error("Admin bootstrap refused: ADMIN_EMAIL must be in the reserved staff domain "+StaffEmailDomain, "email", email)
		return nil
	}

	var existing models.User
	err := db.GetContext(ctx, &existing, `SELECT * FROM users WHERE email = $1`, email)
	if errors.Is(err, sql.ErrNoRows) {
		logtoID, lerr := l.CreateUser(ctx, email, password)
		if lerr != nil {
			return lerr
		}
		_, err = db.ExecContext(ctx,
			`INSERT INTO users (email, password_hash, logto_id, auth_provider, role, is_active) VALUES ($1, NULL, $2, 'logto', 'admin', true)`,
			email, logtoID)
		if err == nil {
			slog.Info("Admin bootstrap created user", "email", email)
		}
		return err
	}
	if err != nil {
		return err
	}

	// A row that already has a Logto identity but is not an admin was created
	// by someone else (e.g. public registration with this address before the
	// bootstrap ran). Never promote it: that would hand admin to whoever
	// registered ADMIN_EMAIL first. The operator must promote it by hand.
	if existing.LogtoID != nil && *existing.LogtoID != "" && existing.Role != "admin" {
		slog.Error("Admin bootstrap refused: ADMIN_EMAIL already belongs to a non-admin account with a Logto identity; promote it manually if it is yours", "email", email)
		return nil
	}

	// Existing row: make sure it is an active admin, and give it a Logto identity if it has none.
	if existing.LogtoID == nil || *existing.LogtoID == "" {
		logtoID, lerr := l.CreateUser(ctx, email, password)
		if lerr != nil {
			slog.Warn("Admin has no Logto identity and it could not be created", "email", email, "err", lerr)
		} else if _, err = db.ExecContext(ctx, `UPDATE users SET logto_id = $1 WHERE id = $2`, logtoID, existing.ID); err != nil {
			return err
		}
	}
	if _, err = db.ExecContext(ctx, `UPDATE users SET role = 'admin', is_active = true WHERE id = $1`, existing.ID); err != nil {
		return err
	}
	slog.Info("Admin bootstrap ensured admin role", "email", email)
	return nil
}
