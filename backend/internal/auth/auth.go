// Package auth implements registration/login (Logto-backed), GitHub OAuth, JWT
// issuing/validation middleware and role guards.
package auth

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jmoiron/sqlx"
	"golang.org/x/crypto/bcrypt"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/vpn"
)

// Claims is the JWT payload: {sub, email}.
type Claims struct {
	Email string `json:"email"`
	jwt.RegisteredClaims
}

type Service struct {
	db     *sqlx.DB
	secret []byte
	expiry time.Duration
	vpn    *vpn.Service
	logto  *logto.Service
}

func NewService(db *sqlx.DB, cfg *config.Config, v *vpn.Service, l *logto.Service) *Service {
	return &Service{db: db, secret: []byte(cfg.JWTSecret), expiry: cfg.JWTExpiration, vpn: v, logto: l}
}

// Sign issues a JWT for the user.
func (s *Service) Sign(userID, email string) (string, error) {
	now := time.Now()
	claims := Claims{
		Email: email,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.expiry)),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.secret)
}

// Parse validates a token and returns its claims.
func (s *Service) Parse(token string) (*Claims, error) {
	claims := &Claims{}
	t, err := jwt.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
		return s.secret, nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !t.Valid {
		return nil, errors.New("invalid token")
	}
	return claims, nil
}

func (s *Service) userByID(ctx context.Context, id string) (*models.User, error) {
	var u models.User
	err := s.db.GetContext(ctx, &u, `SELECT * FROM users WHERE id = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

func (s *Service) userByEmail(ctx context.Context, email string) (*models.User, error) {
	var u models.User
	err := s.db.GetContext(ctx, &u, `SELECT * FROM users WHERE email = $1`, email)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &u, err
}

type RegisterRequest struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required,min=8"`
}

type LoginRequest struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required"`
}

type AuthUser struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Role  string `json:"role"`
}

type AuthResponse struct {
	AccessToken string   `json:"access_token"`
	User        AuthUser `json:"user"`
}

func (s *Service) Register(ctx context.Context, req RegisterRequest) error {
	existing, err := s.userByEmail(ctx, req.Email)
	if err != nil {
		return err
	}
	if existing != nil {
		return httpx.Conflict("Email already registered")
	}
	logtoID, err := s.logto.CreateUser(ctx, req.Email, req.Password)
	if err != nil {
		return err
	}
	var id string
	err = s.db.GetContext(ctx, &id,
		`INSERT INTO users (email, password_hash, logto_id, role, box_credits)
		 VALUES ($1, NULL, $2, 'user', 400) RETURNING id`, req.Email, logtoID)
	if err != nil {
		return err
	}
	s.generateCertAsync(id)
	return nil
}

func (s *Service) generateCertAsync(userID string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		if err := s.vpn.GenerateClientCert(ctx, userID); err != nil {
			slog.Warn("VPN cert generation failed — user can retry via /vpn/generate", "user", userID, "err", err)
		}
	}()
}

func (s *Service) Login(ctx context.Context, req LoginRequest) (*AuthResponse, error) {
	u, err := s.userByEmail(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, httpx.Unauthorized("Invalid credentials")
	}
	if !u.IsActive {
		return nil, httpx.Unauthorized("Account deactivated")
	}
	if u.PasswordHash != nil && *u.PasswordHash != "" {
		if err := bcrypt.CompareHashAndPassword([]byte(*u.PasswordHash), []byte(req.Password)); err == nil {
			return s.OAuthResponse(ctx, u.ID)
		}
	}
	if u.LogtoID == nil || *u.LogtoID == "" {
		return nil, httpx.Unauthorized("Invalid credentials")
	}
	if _, err := s.logto.VerifyCredentials(ctx, req.Email, req.Password); err != nil {
		return nil, err
	}
	return s.OAuthResponse(ctx, u.ID)
}

type GithubProfile struct {
	GithubID string
	Email    string
	Username *string
}

func (s *Service) LoginWithGithub(ctx context.Context, p GithubProfile) (*models.User, error) {
	var user *models.User
	var err error
	var u models.User
	if err = s.db.GetContext(ctx, &u, `SELECT * FROM users WHERE github_id = $1`, p.GithubID); err == nil {
		user = &u
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if user == nil {
		if user, err = s.userByEmail(ctx, p.Email); err != nil {
			return nil, err
		}
	}
	if user == nil {
		var created models.User
		err = s.db.GetContext(ctx, &created,
			`INSERT INTO users (email, role, box_credits, auth_provider, github_id, github_username)
			 VALUES ($1, 'user', 400, 'github', $2, $3) RETURNING *`, p.Email, p.GithubID, p.Username)
		if err != nil {
			return nil, err
		}
		user = &created
		s.generateCertAsync(created.ID)
	} else {
		err = s.db.GetContext(ctx, user,
			`UPDATE users SET github_id = COALESCE(github_id, $2),
			        github_username = COALESCE($3, github_username), auth_provider = 'github'
			 WHERE id = $1 RETURNING *`, user.ID, p.GithubID, p.Username)
		if err != nil {
			return nil, err
		}
	}
	if !user.IsActive {
		return nil, httpx.Unauthorized("Account deactivated")
	}
	return user, nil
}

func (s *Service) OAuthResponse(ctx context.Context, userID string) (*AuthResponse, error) {
	u, err := s.userByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, httpx.Unauthorized("User not found")
	}
	tok, err := s.Sign(u.ID, u.Email)
	if err != nil {
		return nil, err
	}
	return &AuthResponse{AccessToken: tok, User: AuthUser{ID: u.ID, Email: u.Email, Role: u.Role}}, nil
}

type Profile struct {
	ID         string    `json:"id"`
	Email      string    `json:"email"`
	Role       string    `json:"role"`
	IsActive   bool      `json:"is_active"`
	BoxCredits int       `json:"box_credits"`
	CreatedAt  time.Time `json:"created_at"`
}

func (s *Service) Profile(ctx context.Context, userID string) (*Profile, error) {
	u, err := s.userByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, httpx.Unauthorized("Unauthorized")
	}
	return &Profile{ID: u.ID, Email: u.Email, Role: u.Role, IsActive: u.IsActive, BoxCredits: u.BoxCredits, CreatedAt: u.CreatedAt}, nil
}

// ----- middleware -----

// Required validates the Bearer token, loads the user and rejects inactive ones.
func (s *Service) Required(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := r.Header.Get("Authorization")
		if !strings.HasPrefix(h, "Bearer ") {
			httpx.WriteError(w, httpx.Unauthorized("Unauthorized"))
			return
		}
		claims, err := s.Parse(strings.TrimPrefix(h, "Bearer "))
		if err != nil {
			httpx.WriteError(w, httpx.Unauthorized("Unauthorized"))
			return
		}
		u, err := s.userByID(r.Context(), claims.Subject)
		if err != nil {
			httpx.WriteError(w, err)
			return
		}
		if u == nil || !u.IsActive {
			httpx.WriteError(w, httpx.Unauthorized("Unauthorized"))
			return
		}
		ctx := httpx.WithUser(r.Context(), httpx.User{ID: u.ID, Email: u.Email, Role: u.Role})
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
