package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"log/slog"
	"strings"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/models"
)

// Password recovery WITHOUT e-mail (the platform has no mail server).
//
// At sign-up the player gets a one-time recovery code, shown once; only an HMAC of it is stored. With the
// code (plus the account's e-mail) /forgot-password sets a new password, closes every session and issues a
// NEW code (the used one is dead). Lost the code? A report goes to the administrators, who reset the
// password from Logto. Administrator accounts and accounts without a known password (Google/GitHub) never
// use this path.

// ResetFailedMessage is the ONE answer for every failed reset: unknown e-mail, wrong code, no code, admin
// account or social account look the same, so the form cannot be used to find out who is registered.
const ResetFailedMessage = "El correo o el código de recuperación no son correctos. Si no tienes tu código, pide ayuda a soporte."

// codeAlphabet has 32 symbols (no 0/O/1/I) so a random byte maps to one with no bias.
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

// RecoveryIdentity is the part of Logto the recovery and password flows use. *logto.Service implements it.
type RecoveryIdentity interface {
	FindUserByEmail(ctx context.Context, email string) (*logto.User, error)
	GetUser(ctx context.Context, id string) (*logto.User, error)
	SetPassword(ctx context.Context, id, password string) error
	VerifyPassword(ctx context.Context, id, password string) (bool, error)
	RevokeSessions(ctx context.Context, id string) error
}

// Recovery holds the recovery codes and the password changes.
type Recovery struct {
	svc   *Service
	db    *sqlx.DB
	ident RecoveryIdentity
	key   []byte
}

// NewRecovery wires the recovery flow. `secret` signs the codes (derived, like the social tickets).
func NewRecovery(svc *Service, conn *sqlx.DB, ident RecoveryIdentity, secret string) *Recovery {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("ctf-platform/recovery-code/v1"))
	return &Recovery{svc: svc, db: conn, ident: ident, key: mac.Sum(nil)}
}

// newCode returns a fresh code shaped XXXX-XXXX-XXXX-XXXX (80 bits).
func newCode() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	var sb strings.Builder
	for i, x := range b {
		if i > 0 && i%4 == 0 {
			sb.WriteByte('-')
		}
		sb.WriteByte(codeAlphabet[int(x)&31])
	}
	return sb.String()
}

// normalizeCode forgives case, spaces and dashes.
func normalizeCode(in string) string {
	var sb strings.Builder
	for _, r := range strings.ToUpper(in) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			sb.WriteRune(r)
		}
	}
	return sb.String()
}

func (r *Recovery) hash(code string) string {
	mac := hmac.New(sha256.New, r.key)
	mac.Write([]byte(normalizeCode(code)))
	return hex.EncodeToString(mac.Sum(nil))
}

// Issue creates (or replaces) the recovery code of an identity and returns it. It is the only moment the
// code exists in clear text.
func (r *Recovery) Issue(ctx context.Context, logtoID string) (string, error) {
	code := newCode()
	_, err := r.db.ExecContext(ctx,
		`INSERT INTO account_security (logto_id, recovery_hash, recovery_created_at) VALUES ($1, $2, now())
		 ON CONFLICT (logto_id) DO UPDATE SET recovery_hash = EXCLUDED.recovery_hash, recovery_created_at = now()`,
		logtoID, r.hash(code))
	if err != nil {
		return "", err
	}
	return code, nil
}

// security is what the profile and the flows need to know about an identity.
type security struct {
	PasswordKnown bool
	Hash          string
}

func (r *Recovery) security(ctx context.Context, logtoID string) (security, error) {
	var row struct {
		PasswordKnown bool           `db:"password_known"`
		Hash          sql.NullString `db:"recovery_hash"`
	}
	err := r.db.GetContext(ctx, &row, `SELECT password_known, recovery_hash FROM account_security WHERE logto_id = $1`, logtoID)
	if errors.Is(err, sql.ErrNoRows) {
		// Accounts that predate this feature: a known password, no code yet.
		return security{PasswordKnown: true}, nil
	}
	return security{PasswordKnown: row.PasswordKnown, Hash: row.Hash.String}, err
}

// MarkSocialOnly records that nobody knows the password of this identity (created through Google/GitHub).
func markSocialOnly(ctx context.Context, conn *sqlx.DB, logtoID string) error {
	_, err := conn.ExecContext(ctx,
		`INSERT INTO account_security (logto_id, password_known) VALUES ($1, false)
		 ON CONFLICT (logto_id) DO UPDATE SET password_known = false`, logtoID)
	return err
}

// passwordKnown tells whether the identity has a password a person knows.
func passwordKnown(ctx context.Context, conn *sqlx.DB, logtoID string) (bool, error) {
	var known bool
	err := conn.GetContext(ctx, &known, `SELECT password_known FROM account_security WHERE logto_id = $1`, logtoID)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	return known, err
}

// audit writes one audit_logs row for an action done WITHOUT a session (the audit middleware only sees
// signed-in users). `userID` may be empty.
func (r *Recovery) audit(ctx context.Context, userID, role, action string, status int, meta map[string]any) {
	var uid, rl any
	if userID != "" {
		uid = userID
	}
	if role != "" {
		rl = role
	}
	if _, err := r.db.ExecContext(context.WithoutCancel(ctx),
		`INSERT INTO audit_logs (user_id, action, metadata, actor_role, module, status) VALUES ($1,$2,$3,$4,'ajustes',$5)`,
		uid, action, db.NewJSON(meta), rl, status); err != nil {
		slog.Error("audit log failed", "action", action, "err", err)
	}
}

var errResetFailed = httpx.BadRequest(ResetFailedMessage)

// Reset sets a new password for the account with `email` when `code` is its valid recovery code. It returns
// the NEW recovery code ("" if it could not be stored: the player can generate one from Settings).
func (r *Recovery) Reset(ctx context.Context, email, code, newPassword string) (string, error) {
	ident, err := r.ident.FindUserByEmail(ctx, email)
	if err != nil {
		return "", err
	}
	if ident == nil {
		// Same work as a real attempt, so the answer does not take noticeably less.
		_ = subtle.ConstantTimeCompare([]byte(r.hash(code)), []byte(r.hash("x")))
		return "", errResetFailed
	}
	local, err := r.svc.userByLogtoID(ctx, ident.ID)
	if err != nil {
		return "", err
	}
	role, userID := "", ""
	if local != nil {
		role, userID = local.Role, local.ID
	}
	sec, err := r.security(ctx, ident.ID)
	if err != nil {
		return "", err
	}
	ok := subtle.ConstantTimeCompare([]byte(r.hash(code)), []byte(sec.Hash)) == 1 && sec.Hash != ""
	if !ok || !sec.PasswordKnown || models.IsStaff(role) || (local != nil && !local.IsActive) {
		r.audit(ctx, userID, role, "auth.password_reset_failed", 400, map[string]any{"reason": "recovery_code"})
		return "", errResetFailed
	}
	if err := r.ident.SetPassword(ctx, ident.ID, newPassword); err != nil {
		return "", err
	}
	if err := r.ident.RevokeSessions(ctx, ident.ID); err != nil {
		slog.Warn("could not close every session after a password reset", "user", userID, "err", err)
	}
	next, err := r.Issue(ctx, ident.ID)
	if err != nil {
		// The password IS changed; the used code must not stay valid.
		slog.Error("could not store the new recovery code", "user", userID, "err", err)
		_, _ = r.db.ExecContext(ctx, `UPDATE account_security SET recovery_hash = NULL WHERE logto_id = $1`, ident.ID)
		next = ""
	}
	r.audit(ctx, userID, role, "auth.password_reset", 200, map[string]any{"method": "recovery_code"})
	return next, nil
}

// SessionOwner is what a signed-in password action needs.
type accountRef struct {
	logtoID string
	email   string
	role    string
}

func (r *Recovery) account(ctx context.Context, userID string) (*accountRef, error) {
	lid, err := r.svc.logtoIDOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	u, err := r.svc.userByID(ctx, userID)
	if err != nil || u == nil {
		return nil, httpx.Unauthorized("Unauthorized")
	}
	return &accountRef{logtoID: lid, email: u.Email, role: u.Role}, nil
}

// needsOwnPassword refuses the accounts that have no password a person knows.
func (r *Recovery) needsOwnPassword(ctx context.Context, a *accountRef) error {
	known, err := passwordKnown(ctx, r.db, a.logtoID)
	if err != nil {
		return err
	}
	if !known {
		return httpx.BadRequest("Tu cuenta entra con Google o GitHub y no tiene contraseña propia.")
	}
	return nil
}

var errWrongCurrent = httpx.BadRequest("La contraseña actual no es correcta")

// ChangePassword changes the password of a signed-in user after checking the current one, closes every
// other session and returns the account's e-mail so the caller can open a fresh session with the new password.
func (r *Recovery) ChangePassword(ctx context.Context, userID, current, next string) (email string, err error) {
	a, err := r.account(ctx, userID)
	if err != nil {
		return "", err
	}
	if isModerador(a.role) {
		return "", errModeradorRestricted("cambiar su contraseña")
	}
	if err := r.needsOwnPassword(ctx, a); err != nil {
		return "", err
	}
	ok, err := r.ident.VerifyPassword(ctx, a.logtoID, current)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", errWrongCurrent
	}
	if current == next {
		return "", httpx.BadRequest("La contraseña nueva debe ser distinta de la actual")
	}
	if err := r.ident.SetPassword(ctx, a.logtoID, next); err != nil {
		return "", err
	}
	if err := r.ident.RevokeSessions(ctx, a.logtoID); err != nil {
		slog.Warn("could not close every session after a password change", "user", userID, "err", err)
	}
	return a.email, nil
}

// Regenerate issues a new recovery code after checking the password. The previous code stops working.
func (r *Recovery) Regenerate(ctx context.Context, userID, password string) (string, error) {
	a, err := r.account(ctx, userID)
	if err != nil {
		return "", err
	}
	if models.IsStaff(a.role) {
		return "", httpx.Forbidden("Las cuentas de administrador no usan código de recuperación: se restablecen con soporte.")
	}
	if err := r.needsOwnPassword(ctx, a); err != nil {
		return "", err
	}
	ok, err := r.ident.VerifyPassword(ctx, a.logtoID, password)
	if err != nil {
		return "", err
	}
	if !ok {
		return "", errWrongCurrent
	}
	return r.Issue(ctx, a.logtoID)
}
