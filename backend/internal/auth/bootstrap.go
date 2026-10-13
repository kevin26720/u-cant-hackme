package auth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"strconv"

	"github.com/jmoiron/sqlx"
	"golang.org/x/crypto/bcrypt"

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
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	hashStr := string(hash)

	var existing models.User
	err = db.GetContext(ctx, &existing, `SELECT * FROM users WHERE email = $1`, email)
	if errors.Is(err, sql.ErrNoRows) {
		logtoID, lerr := l.CreateUser(ctx, email, password)
		if lerr != nil {
			slog.Warn("Logto unavailable during admin creation, using local bcrypt auth", "email", email, "err", lerr)
			_, err = db.ExecContext(ctx,
				`INSERT INTO users (email, password_hash, role, is_active) VALUES ($1, $2, 'admin', true)`,
				email, hashStr)
			return err
		}
		_, err = db.ExecContext(ctx,
			`INSERT INTO users (email, password_hash, logto_id, role, is_active) VALUES ($1, $2, $3, 'admin', true)`,
			email, hashStr, logtoID)
		if err == nil {
			slog.Info("Admin bootstrap created user", "email", email)
		}
		return err
	}
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `UPDATE users SET password_hash = $1, role = 'admin', is_active = true WHERE id = $2`, hashStr, existing.ID)
	if err != nil {
		return err
	}
	slog.Info("Admin bootstrap updated admin credentials", "email", email)
	return nil
}
