// Package auth authenticates requests with Logto-issued access tokens (JWKS
// verified: signature, iss, aud, exp), provisions the matching local user on
// first sight, and enforces role guards. Sign-in and sign-up have their own
// endpoints (handler.go); the passwords they receive are only forwarded to Logto.
package auth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/oidc"
	"ctf-platform/backend/internal/vpn"
)

// TokenVerifier validates a raw access token. *oidc.Verifier implements it.
type TokenVerifier interface {
	Verify(ctx context.Context, raw string) (*oidc.Claims, error)
}

// IdentityDirectory resolves a Logto user id to its profile. *logto.Service implements it.
type IdentityDirectory interface {
	GetUser(ctx context.Context, id string) (*logto.User, error)
}

type Service struct {
	db       *sqlx.DB
	verifier TokenVerifier
	dir      IdentityDirectory
	vpn      *vpn.Service
}

func NewService(db *sqlx.DB, v *vpn.Service, verifier TokenVerifier, dir IdentityDirectory) *Service {
	return &Service{db: db, verifier: verifier, dir: dir, vpn: v}
}

func (s *Service) userByID(ctx context.Context, id string) (*models.User, error) {
	var u models.User
	err := s.db.GetContext(ctx, &u, `SELECT * FROM users WHERE id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

func (s *Service) userByLogtoID(ctx context.Context, logtoID string) (*models.User, error) {
	var u models.User
	err := s.db.GetContext(ctx, &u, `SELECT * FROM users WHERE logto_id = $1`, logtoID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

// logtoIDOf returns the Logto identity of a local user.
func (s *Service) logtoIDOf(ctx context.Context, userID string) (string, error) {
	var id sql.NullString
	if err := s.db.GetContext(ctx, &id, `SELECT logto_id FROM users WHERE id = $1`, userID); err != nil {
		return "", err
	}
	if !id.Valid || id.String == "" {
		return "", httpx.Unauthorized("Unauthorized")
	}
	return id.String, nil
}

func (s *Service) generateCertAsync(userID string) {
	if s.vpn == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		if err := s.vpn.GenerateClientCert(ctx, userID); err != nil {
			slog.Warn("VPN cert generation failed — user can retry via /vpn/generate", "user", userID, "err", err)
			return
		}
		// The account may have been deleted or disabled while the certificate was being issued; its own
		// revocation then ran before the certificate existed and failed. Revoke it now so it is not left valid.
		if s.certOrphaned(ctx, userID) {
			slog.Warn("VPN cert issued for a deleted or disabled user: revoking it", "user", userID)
			s.vpn.RevokeCert(ctx, userID)
		}
	}()
}

// CertOrphaned lets the VPN handler apply the same check after issuing on request.
func (s *Service) CertOrphaned(ctx context.Context, userID string) bool {
	return s.certOrphaned(ctx, userID)
}

// certOrphaned reports whether userID no longer exists or is deactivated. On a database error it answers
// false: a certificate is never revoked on a guess.
func (s *Service) certOrphaned(ctx context.Context, userID string) bool {
	var active bool
	err := s.db.GetContext(ctx, &active, `SELECT is_active FROM users WHERE id = $1`, userID)
	if errors.Is(err, sql.ErrNoRows) {
		return true
	}
	return err == nil && !active
}

// Authenticate verifies the bearer token and returns the local user it
// belongs to, creating (or linking) the row on first sight. Inactive users
// are rejected.
func (s *Service) Authenticate(ctx context.Context, token string) (*models.User, error) {
	claims, err := s.verifier.Verify(ctx, token)
	if err != nil {
		slog.Warn("access token rejected", "err", err)
		return nil, httpx.Unauthorized("Unauthorized")
	}
	u, err := s.userByLogtoID(ctx, claims.Subject)
	if err != nil {
		return nil, err
	}
	if u == nil {
		if u, err = s.provision(ctx, claims.Subject); err != nil {
			return nil, err
		}
	}
	if !u.IsActive {
		slog.Warn("authentication refused: account is deactivated", "user", u.ID)
		return nil, httpx.Unauthorized("Unauthorized")
	}
	return u, nil
}

// provision maps a Logto identity seen for the first time to a local user:
// an existing row with the same e-mail and no Logto link (pre-Logto accounts,
// GitHub sign-ins) is linked, otherwise a new 'user' row is created.
//
// Linking by e-mail is only safe if Logto verifies e-mail ownership at
// sign-up — keep "verify e-mail" enabled in the Sign-in Experience.
func (s *Service) provision(ctx context.Context, logtoID string) (*models.User, error) {
	ident, err := s.dir.GetUser(ctx, logtoID)
	if err != nil {
		return nil, err
	}
	var u models.User
	email := ""
	if ident.PrimaryEmail != nil {
		email = strings.ToLower(strings.TrimSpace(*ident.PrimaryEmail))
	}
	if email != "" {
		// Only a real e-mail may adopt a pre-existing row, and only a plain
		// 'user' row: Logto sign-up does not prove e-mail ownership, so an
		// elevated legacy account must be linked by the operator, never by
		// whoever registers its address first.
		err = s.db.GetContext(ctx, &u,
			`UPDATE users SET logto_id = $2 WHERE lower(email) = $1 AND logto_id IS NULL AND role = 'user' RETURNING *`, email, logtoID)
		if err == nil {
			return &u, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
	} else {
		// Username-only sign-up (no e-mail in Logto). users.email is NOT NULL
		// UNIQUE, so use a placeholder on the reserved .invalid TLD (RFC 2606):
		// it can never collide with, or be mistaken for, a real mailbox.
		email = placeholderEmail(ident, logtoID)
		slog.Warn("Logto identity has no e-mail; using a placeholder (require e-mail in the Sign-in Experience)",
			"logto_id", logtoID, "email", email)
	}

	// The e-mail already belongs to a row linked to another Logto identity
	// (the unique index is case-sensitive, so check case-insensitively).
	var taken bool
	if err = s.db.GetContext(ctx, &taken, `SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = $1)`, email); err != nil {
		return nil, err
	}
	if taken {
		slog.Warn("provisioning refused: e-mail already linked to another identity", "email", email, "logto_id", logtoID)
		return nil, httpx.Conflict("Email already registered")
	}

	err = s.db.GetContext(ctx, &u,
		`INSERT INTO users (email, password_hash, logto_id, auth_provider, role, box_credits)
		 VALUES ($1, NULL, $2, 'logto', 'user', 0)
		 ON CONFLICT (logto_id) DO UPDATE SET logto_id = EXCLUDED.logto_id
		 RETURNING *`, email, logtoID)
	if err != nil {
		// A different Logto identity already owns this e-mail: refuse, never merge.
		return nil, httpx.Conflict("Email already registered")
	}
	s.generateCertAsync(u.ID)
	return &u, nil
}

var nonLocalPart = regexp.MustCompile(`[^a-z0-9._-]`)

// placeholderEmail builds a unique, non-routable address for e-mail-less identities.
func placeholderEmail(ident *logto.User, logtoID string) string {
	local := logtoID
	if ident.Username != nil && strings.TrimSpace(*ident.Username) != "" {
		local = strings.ToLower(strings.TrimSpace(*ident.Username)) + "." + logtoID
	}
	return nonLocalPart.ReplaceAllString(strings.ToLower(local), "_") + "@logto.invalid"
}

type Profile struct {
	ID         string  `json:"id"`
	Email      string  `json:"email"`
	Nickname   *string `json:"nickname"`
	Role       string  `json:"role"`
	IsActive   bool    `json:"is_active"`
	BoxCredits int     `json:"box_credits"`
	// Phase 9A: the "menos animaciones" setting.
	ReduceMotion bool      `json:"reduce_motion"`
	CreatedAt    time.Time `json:"created_at"`
	// Phase 13B: what Settings needs to offer. HasPassword is false for accounts created through Google/GitHub
	// (nobody knows their password); HasRecoveryCode says whether a recovery code exists; LinkedProviders lists
	// the quick-access providers already linked.
	HasPassword     bool     `json:"has_password"`
	HasRecoveryCode bool     `json:"has_recovery_code"`
	LinkedProviders []string `json:"linked_providers"`
}

func (s *Service) Profile(ctx context.Context, userID string) (*Profile, error) {
	u, err := s.userByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, httpx.Unauthorized("Unauthorized")
	}
	p := &Profile{ID: u.ID, Email: u.Email, Nickname: u.Nickname, Role: u.Role, IsActive: u.IsActive, BoxCredits: u.BoxCredits,
		ReduceMotion: u.ReduceMotion, CreatedAt: u.CreatedAt, HasPassword: true, LinkedProviders: []string{}}
	if u.LogtoID != nil && *u.LogtoID != "" {
		var sec struct {
			PasswordKnown bool           `db:"password_known"`
			Hash          sql.NullString `db:"recovery_hash"`
		}
		if err := s.db.GetContext(ctx, &sec, `SELECT password_known, recovery_hash FROM account_security WHERE logto_id = $1`, *u.LogtoID); err == nil {
			p.HasPassword, p.HasRecoveryCode = sec.PasswordKnown, sec.Hash.String != ""
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if err := s.db.SelectContext(ctx, &p.LinkedProviders, `SELECT provider FROM user_identities WHERE logto_id = $1 ORDER BY provider`, *u.LogtoID); err != nil {
			return nil, err
		}
	}
	return p, nil
}

// SettingsRequest is the body of PATCH /auth/me/settings. reduce_motion is required (a pointer, so a
// missing field is a 400 and never read as false).
type SettingsRequest struct {
	ReduceMotion *bool `json:"reduce_motion"`
}

// UpdateSettings stores the user's own settings and returns the updated profile.
func (s *Service) UpdateSettings(ctx context.Context, userID string, in SettingsRequest) (*Profile, error) {
	res, err := s.db.ExecContext(ctx, `UPDATE users SET reduce_motion = $2 WHERE id::text = $1`, userID, *in.ReduceMotion)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, httpx.Unauthorized("Unauthorized")
	}
	return s.Profile(ctx, userID)
}

// NicknameTaken reports whether another account already uses the nickname
// (case-insensitively).
func (s *Service) NicknameTaken(ctx context.Context, nickname string) (bool, error) {
	var taken bool
	err := s.db.GetContext(ctx, &taken, `SELECT EXISTS (SELECT 1 FROM users WHERE lower(nickname) = lower($1))`, nickname)
	return taken, err
}

// LoginEmailFor turns what the user typed in the login box into the e-mail Logto knows. An identifier with an
// "@" is an e-mail and goes through as it is; anything else is looked up as a nickname (case-insensitive, backed
// by the unique index on lower(nickname)). When no account has that nickname, or it has no e-mail, the typed
// value goes through unchanged (Logto may still know it as a username) and fails there with the same generic
// "Credenciales inválidas" as a wrong password, so the answer never says whether a nickname exists.
func (s *Service) LoginEmailFor(ctx context.Context, identifier string) (string, error) {
	if strings.Contains(identifier, "@") {
		return identifier, nil
	}
	var email sql.NullString
	err := s.db.GetContext(ctx, &email, `SELECT email FROM users WHERE lower(nickname) = lower($1)`, identifier)
	if errors.Is(err, sql.ErrNoRows) {
		return identifier, nil
	}
	if err != nil {
		return "", err
	}
	if !email.Valid || strings.TrimSpace(email.String) == "" {
		return identifier, nil
	}
	return email.String, nil
}

// SetNickname stores the nickname chosen at sign-up. The unique index is the
// final arbiter if two registrations race for the same name.
func (s *Service) SetNickname(ctx context.Context, userID, nickname string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET nickname = $2 WHERE id = $1`, userID, nickname)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return httpx.Conflict("Ese nickname ya está en uso")
	}
	return err
}

// ----- middleware -----

// BearerToken extracts the token from an "Authorization: Bearer" header value.
func BearerToken(header string) (string, bool) {
	const prefix = "Bearer "
	if len(header) <= len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return "", false
	}
	return strings.TrimSpace(header[len(prefix):]), true
}

// Required validates the Bearer access token, loads the user and rejects inactive ones.
// An account without a nickname gets 403 NICKNAME_REQUIRED: the nickname is mandatory
// before using the platform (the frontend sends those users to /auth/nickname).
func (s *Service) Required(next http.Handler) http.Handler { return s.guard(next, true) }

// RequiredNoNickname is Required for the few calls a nickname-less account must be able to make.
func (s *Service) RequiredNoNickname(next http.Handler) http.Handler { return s.guard(next, false) }

func (s *Service) guard(next http.Handler, needNickname bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := BearerToken(r.Header.Get("Authorization"))
		if !ok || token == "" {
			slog.Warn("request without a usable bearer token", "method", r.Method, "path", r.URL.Path,
				"has_authorization_header", r.Header.Get("Authorization") != "")
			httpx.WriteError(w, httpx.Unauthorized("Unauthorized"))
			return
		}
		u, err := s.Authenticate(r.Context(), token)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		if needNickname && (u.Nickname == nil || strings.TrimSpace(*u.Nickname) == "") {
			httpx.WriteError(w, httpx.Forbidden(NicknameRequiredMessage))
			return
		}
		ctx := httpx.WithUser(r.Context(), httpx.User{ID: u.ID, Email: u.Email, Role: u.Role})
		httpx.ReportActor(ctx, httpx.User{ID: u.ID, Email: u.Email, Role: u.Role})
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// Role requires the authenticated user to have one of the given roles.
func Role(roles ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u, ok := httpx.UserFrom(r.Context())
			if !ok {
				httpx.WriteError(w, httpx.Unauthorized("Unauthorized"))
				return
			}
			for _, role := range roles {
				if u.Role == role {
					next.ServeHTTP(w, r)
					return
				}
			}
			httpx.WriteError(w, httpx.Forbidden("Forbidden resource"))
		})
	}
}
