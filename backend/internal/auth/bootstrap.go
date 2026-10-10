package auth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"strconv"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/models"
)

func itoa(n int64) string { return strconv.FormatInt(n, 10) }

// BootstrapAdmin creates (or promotes) the admin user from ADMIN_EMAIL/ADMIN_PASSWORD.
func BootstrapAdmin(ctx context.Context, db *sqlx.DB, cfg *config.Config, l *logto.Service) error {
	email, password := cfg.AdminEmail, cfg.AdminPassword
	if email == "" || password == "" {
		slog.Info("Admin bootstrap skipped: ADMIN_EMAIL/ADMIN_PASSWORD not set.")
		return nil
	}
	var existing models.User
	err := db.GetContext(ctx, &existing, `SELECT * FROM users WHERE email = $1`, email)
	if errors.Is(err, sql.ErrNoRows) {
		logtoID, lerr := l.CreateUser(ctx, email, password)
		if lerr != nil {
			slog.Error("Admin bootstrap could not create Logto identity", "email", email, "err", lerr)
			return lerr
		}
		_, err = db.ExecContext(ctx,
			`INSERT INTO users (email, password_hash, logto_id, role, is_active) VALUES ($1, NULL, $2, 'admin', true)`,
			email, logtoID)
		if err == nil {
			slog.Info("Admin bootstrap created user", "email", email)
		}
		return err
	}
	if err != nil {
		return err
	}
	if existing.Role != models.RoleAdmin {
		if _, err := db.ExecContext(ctx, `UPDATE users SET role = 'admin' WHERE id = $1`, existing.ID); err != nil {
			return err
		}
		slog.Info("Admin bootstrap promoted user to admin", "email", email)
		return nil
	}
	slog.Info("Admin bootstrap found existing admin user", "email", email)
	return nil
}
