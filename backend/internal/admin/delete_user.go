package admin

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// IdentityDeleter removes an identity from the identity provider (Logto). *logto.Service implements it.
type IdentityDeleter interface {
	DeleteUser(ctx context.Context, logtoID string) error
}

// SetIdentity enables deleting the Logto identity together with the local account.
func (s *Service) SetIdentity(i IdentityDeleter) { s.ident = i }

// DeleteUserResponse says what was removed.
type DeleteUserResponse struct {
	ID    string `json:"id"`
	Email string `json:"email"`
}

// DeleteUser removes a player and everything they did: their lab instances (running ones are destroyed
// first), solved flags, notes, posts, comments, reactions, tickets, chests, cosmetics, payments, event
// progress, KotH and prompt-injection progress, linked Google/GitHub accounts, recovery code and the Logto
// identity. Challenges they uploaded stay (other players may be solving them) without an author. The audit trail
// keeps its rows (user emptied) and gets a new `admin.user_delete` row naming who deleted whom.
//
// Nobody can delete their own account or a staff account (moderador/admin): they are managed in Logto.
func (s *Service) DeleteUser(ctx context.Context, actorID, id string) (*DeleteUserResponse, error) {
	if actorID != "" && actorID == id {
		return nil, httpx.BadRequest("No puedes eliminar tu propia cuenta")
	}
	var u struct {
		ID       string         `db:"id"`
		Email    string         `db:"email"`
		Role     string         `db:"role"`
		LogtoID  sql.NullString `db:"logto_id"`
		Nickname sql.NullString `db:"nickname"`
	}
	err := s.db.GetContext(ctx, &u, `SELECT id, email, role::text AS role, logto_id, nickname FROM users WHERE id::text = $1`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("User not found")
	}
	if err != nil {
		return nil, err
	}
	if models.IsStaff(u.Role) {
		return nil, httpx.Forbidden("Las cuentas de moderador y administrador no se eliminan desde este panel")
	}

	// Running labs first: their containers must go before the rows that describe them disappear.
	var running []string
	if err := s.db.SelectContext(ctx, &running, `SELECT id FROM lab_instances WHERE user_id = $1 AND status = 'running'`, u.ID); err != nil {
		return nil, err
	}
	for _, instID := range running {
		if err := s.labs.ForceDestroy(ctx, instID); err != nil {
			slog.Warn("could not destroy a lab instance of a deleted user", "instance", instID, "err", err)
		}
	}

	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	uid := u.ID
	for _, q := range []string{
		`UPDATE koth_arenas SET current_controller_user_id = NULL, controller_since = NULL WHERE current_controller_user_id = $1`,
		`DELETE FROM koth_participants WHERE user_id = $1`,
		`DELETE FROM koth_scores WHERE user_id = $1`,
		`DELETE FROM koth_control_events WHERE user_id = $1`,
		`DELETE FROM prompt_injection_progress WHERE user_id = $1`,
	} {
		if _, err := tx.ExecContext(ctx, q, uid); err != nil {
			return nil, err
		}
	}
	if u.LogtoID.Valid && u.LogtoID.String != "" {
		for _, q := range []string{
			`DELETE FROM user_identities WHERE logto_id = $1`,
			`DELETE FROM account_security WHERE logto_id = $1`,
			`DELETE FROM social_states WHERE link_logto_id = $1`,
		} {
			if _, err := tx.ExecContext(ctx, q, u.LogtoID.String); err != nil {
				return nil, err
			}
		}
	}
	// Everything else hangs from users(id) with ON DELETE CASCADE (see schema.sql).
	if _, err := tx.ExecContext(ctx, `DELETE FROM users WHERE id = $1`, uid); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	// After the commit: the account is gone locally, so a failure below leaves nothing the user can use
	// (a leftover Logto identity re-provisions an empty account only if its owner signs in again).
	if s.ident != nil && u.LogtoID.Valid && u.LogtoID.String != "" {
		if err := s.ident.DeleteUser(ctx, u.LogtoID.String); err != nil {
			slog.Error("user deleted locally but not in Logto", "user", uid, "err", err)
		}
	}
	if s.vpn != nil {
		go func() {
			c, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()
			s.vpn.RevokeCert(c, uid)
		}()
	}
	s.LogAction(ctx, actorID, "admin.user_delete", map[string]any{
		"deleted_id": uid, "deleted_email": u.Email, "deleted_nickname": u.Nickname.String,
		"deleted_role": u.Role, "instances_destroyed": len(running),
	})
	return &DeleteUserResponse{ID: uid, Email: u.Email}, nil
}

// deleteUser godoc
//
//	@Summary		Eliminar un usuario y toda su actividad
//	@Description	Borra la cuenta, su identidad en Logto y, en cascada, todo lo que hizo (retos, notas, comunidad, tickets, recompensas...). Registra el evento en Auditoría. No se puede eliminar la propia cuenta ni una de administrador.
//	@Tags			Admin
//	@Security		BearerAuth
//	@Produce		json
//	@Param			id	path		string	true	"ID del usuario"
//	@Success		200	{object}	DeleteUserResponse
//	@Failure		400	{object}	httpx.ErrorBody
//	@Failure		403	{object}	httpx.ErrorBody
//	@Failure		404	{object}	httpx.ErrorBody
//	@Router			/admin/users/{id} [delete]
func (h *Handler) deleteUser(w http.ResponseWriter, r *http.Request) error {
	actor, _ := httpx.UserFrom(r.Context())
	res, err := h.svc.DeleteUser(r.Context(), actor.ID, chi.URLParam(r, "id"))
	if err != nil {
		return err
	}
	return httpx.OK(w, res)
}
