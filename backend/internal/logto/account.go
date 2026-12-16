package logto

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"

	"ctf-platform/backend/internal/httpx"
)

// Account management through the Management API: everything the password flows and the user
// deletion need. Nothing here is reachable without the platform's own checks first.

func (s *Service) mgmt(ctx context.Context, method, path, body string) (*result, error) {
	token, err := s.m2mToken(ctx)
	if err != nil {
		return nil, err
	}
	h := map[string]string{"Authorization": "Bearer " + token}
	if body != "" {
		h["Content-Type"] = "application/json"
	}
	return s.do(ctx, method, s.endpoint+path, reqOpts{headers: h, body: body, host: s.publicHost})
}

// SetPassword replaces the password of an identity (the old one stops working at once).
func (s *Service) SetPassword(ctx context.Context, id, password string) error {
	payload, _ := json.Marshal(map[string]string{"password": password})
	res, err := s.mgmt(ctx, http.MethodPatch, "/api/users/"+url.PathEscape(id)+"/password", string(payload))
	if err != nil {
		return err
	}
	switch {
	case res.status == 200:
		return nil
	case res.status == 422:
		// Logto's password policy refused it (too short, too common...).
		return httpx.BadRequest("La contraseña nueva no cumple la política de seguridad. Usa una más larga y menos común.")
	default:
		slog.Error("Logto password update failed", "status", res.status)
		return httpx.Internal("No se pudo actualizar la contraseña")
	}
}

// VerifyPassword reports whether `password` is the current password of the identity.
func (s *Service) VerifyPassword(ctx context.Context, id, password string) (bool, error) {
	payload, _ := json.Marshal(map[string]string{"password": password})
	res, err := s.mgmt(ctx, http.MethodPost, "/api/users/"+url.PathEscape(id)+"/password/verify", string(payload))
	if err != nil {
		return false, err
	}
	switch res.status {
	case 200, 204:
		return true, nil
	case 422, 400:
		return false, nil
	default:
		slog.Error("Logto password verification failed", "status", res.status)
		return false, httpx.Internal("No se pudo verificar la contraseña")
	}
}

// RevokeSessions signs the identity out everywhere: its grants (the refresh tokens) and its sessions.
// Access tokens already issued stay valid until they expire (minutes).
func (s *Service) RevokeSessions(ctx context.Context, id string) error {
	base := "/api/users/" + url.PathEscape(id)
	var firstErr error
	for _, kind := range []string{"grants", "sessions"} {
		res, err := s.mgmt(ctx, http.MethodGet, base+"/"+kind, "")
		if err != nil {
			return err
		}
		if res.status != 200 {
			slog.Warn("Logto could not list "+kind, "status", res.status)
			continue
		}
		var list []struct {
			ID string `json:"id"`
		}
		if json.Unmarshal([]byte(res.body), &list) != nil {
			// {"grants": [...]} shape in some versions
			var wrapped struct {
				Grants []struct {
					ID string `json:"id"`
				} `json:"grants"`
			}
			if json.Unmarshal([]byte(res.body), &wrapped) == nil {
				list = wrapped.Grants
			}
		}
		for _, it := range list {
			if it.ID == "" {
				continue
			}
			if d, derr := s.mgmt(ctx, http.MethodDelete, base+"/"+kind+"/"+url.PathEscape(it.ID), ""); derr != nil {
				firstErr = derr
			} else if d.status >= 300 {
				slog.Warn("Logto could not revoke "+kind, "status", d.status)
			}
		}
	}
	return firstErr
}

// DeleteUser removes the identity from Logto (a missing one counts as done).
func (s *Service) DeleteUser(ctx context.Context, id string) error {
	res, err := s.mgmt(ctx, http.MethodDelete, "/api/users/"+url.PathEscape(id), "")
	if err != nil {
		return err
	}
	if res.status >= 300 && res.status != 404 {
		slog.Error("Logto user deletion failed", "status", res.status, "body", res.body)
		return httpx.Internal("No se pudo eliminar la identidad en Logto")
	}
	return nil
}
