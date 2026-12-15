// Package audit records what every signed-in user does on the platform: one audit_logs row per request that
// changes something (POST / PUT / PATCH / DELETE), with the module it belongs to, who did it (and their role,
// so admin actions can be told apart), and whether it worked. Request bodies are never stored: only the
// route's ids and a short allow-list of harmless fields (never a flag, password or token).
package audit

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/httpx"
)

// Modules, as the admin panel names them.
const (
	ModRetos       = "retos"
	ModEventos     = "eventos"
	ModComunidad   = "comunidad"
	ModRecompensas = "recompensas"
	ModAjustes     = "ajustes"
	ModAdmin       = "admin"
	ModSoporte     = "soporte"
)

type rule struct {
	module string
	action string
	// fields are the JSON body fields copied into the metadata (harmless values only).
	fields []string
}

// rules maps "METHOD route-pattern" to what the request means. Anything not listed is still logged, under
// the module of its first path segment, so a new route is never silently missing from the trail.
var rules = map[string]rule{
	// Retos
	"POST /api/surveys":                        {ModRetos, "retos.survey", nil},
	"POST /api/labs/start":                     {ModRetos, "retos.start", []string{"templateId"}},
	"POST /api/labs/stop/{id}":                 {ModRetos, "retos.stop", nil},
	"POST /api/labs/templates/{id}/hints/next": {ModRetos, "retos.hint", nil},
	"POST /api/flags/submit":                   {ModRetos, "retos.flag_submit", []string{"templateId"}},
	"POST /api/labs/community/metadata":        {ModRetos, "retos.upload_metadata", nil},
	"POST /api/labs/community/review":          {ModRetos, "retos.upload", nil},
	"POST /api/koth/arenas/{id}/claim":         {ModRetos, "retos.koth_claim", nil},
	"POST /api/koth/arenas/{id}/release":       {ModRetos, "retos.koth_release", nil},
	"POST /api/koth/arenas/{id}/verify-flag":   {ModRetos, "retos.koth_verify", nil},
	"POST /api/vpn/generate":                   {ModRetos, "retos.vpn_generate", nil},
	"POST /api/bitacora/entries":               {ModRetos, "retos.notes_create", nil},
	"PUT /api/bitacora/entries/{id}":           {ModRetos, "retos.notes_update", nil},
	"DELETE /api/bitacora/entries/{id}":        {ModRetos, "retos.notes_delete", nil},
	// Eventos
	"POST /api/events/{id}/tasks/{idx}/claim": {ModEventos, "eventos.task_claim", nil},
	"POST /api/events/{id}/claim-all":         {ModEventos, "eventos.claim_all", nil},
	"POST /api/events":                        {ModAdmin, "admin.event_create", []string{"title", "banner"}},
	"PATCH /api/events/{id}":                  {ModAdmin, "admin.event_update", nil},
	"DELETE /api/events/{id}":                 {ModAdmin, "admin.event_delete", nil},
	// Comunidad
	// Soporte (tickets)
	"POST /api/tickets":                                 {ModSoporte, "soporte.ticket_create", []string{"module", "category"}},
	"PATCH /api/admin/tickets/{id}/priority":            {ModSoporte, "soporte.priority", []string{"priority"}},
	"PATCH /api/admin/tickets/{id}/status":              {ModSoporte, "soporte.status", []string{"status"}},
	"PATCH /api/admin/tickets/{id}/assign":              {ModSoporte, "soporte.assign", []string{"adminId"}},
	"POST /api/admin/tickets/{id}/messages":             {ModSoporte, "soporte.reply", nil},
	"POST /api/admin/tickets/{id}/notes":                {ModSoporte, "soporte.note", nil},
	"POST /api/community/posts":                         {ModComunidad, "comunidad.post_create", nil},
	"POST /api/community/posts/{id}/comments":           {ModComunidad, "comunidad.comment", nil},
	"POST /api/community/posts/{id}/like":               {ModComunidad, "comunidad.like", nil},
	"DELETE /api/community/posts/{id}/like":             {ModComunidad, "comunidad.unlike", nil},
	"POST /api/community/posts/{id}/reactions/{kind}":   {ModComunidad, "comunidad.react", nil},
	"DELETE /api/community/posts/{id}/reactions/{kind}": {ModComunidad, "comunidad.unreact", nil},
	"POST /api/community/posts/{id}/image":              {ModComunidad, "comunidad.post_image", nil},
	// Recompensas
	"POST /api/labs/crates/redeem":                  {ModRecompensas, "recompensas.chest_redeem", []string{"type"}},
	"POST /api/labs/crates/open":                    {ModRecompensas, "recompensas.chest_open", []string{"type"}},
	"PUT /api/cosmetics/me/equipped":                {ModRecompensas, "recompensas.equip", []string{"category", "id"}},
	"POST /api/payments/mock/checkout":              {ModRecompensas, "recompensas.checkout", []string{"planId"}},
	"POST /api/payments/mock/checkout/{id}/confirm": {ModRecompensas, "recompensas.checkout_confirm", nil},
	// Ajustes
	"POST /api/auth/me/password":       {ModAjustes, "ajustes.password_change", nil},
	"POST /api/auth/me/recovery-code":  {ModAjustes, "ajustes.recovery_code", nil},
	"POST /api/auth/social/link/start": {ModAjustes, "ajustes.link_start", []string{"provider"}},
	"PATCH /api/auth/me/settings":      {ModAjustes, "ajustes.update", []string{"reduce_motion"}},
	// Admin
	"POST /api/admin/templates":                 {ModAdmin, "admin.template_create", nil},
	"POST /api/admin/templates/review":          {ModAdmin, "admin.template_upload", nil},
	"POST /api/admin/templates/review/metadata": {ModAdmin, "admin.template_metadata", nil},
	"POST /api/admin/templates/upload-machine":  {ModAdmin, "admin.template_upload_machine", nil},
	"DELETE /api/admin/instances/{id}":          {ModAdmin, "admin.instance_destroy", nil},
	"PATCH /api/admin/users/{id}/toggle-active": {ModAdmin, "admin.user_toggle", nil},
	"PATCH /api/admin/access-reports/{id}":      {ModAdmin, "admin.access_report", []string{"status"}},
	"POST /api/admin/flags":                     {ModAdmin, "admin.flag_create", []string{"templateId", "points"}},
	"POST /api/admin/generate/ctf":              {ModAdmin, "admin.generate", nil},
	"POST /api/admin/generate/machine":          {ModAdmin, "admin.generate", nil},
	"POST /api/admin/generate/koth":             {ModAdmin, "admin.generate", nil},
	"POST /api/admin/generate/chat":             {ModAdmin, "admin.generate_chat", nil},
	"POST /api/koth/arenas":                     {ModAdmin, "admin.koth_arena_create", nil},
	"POST /api/news/refresh":                    {ModAdmin, "admin.news_refresh", nil},
}

// skipped are logged somewhere else already (with richer data) or are plain keep-alives.
var skipped = map[string]bool{
	"DELETE /api/admin/users/{id}":         true, // admin.LogAction (names who was deleted)
	"POST /api/auth/forgot-password/reset": true, // written by auth (no session here)
	"PATCH /api/admin/templates/{id}":      true, // admin.LogAction (names the template)
	"DELETE /api/admin/templates/{id}":     true, // admin.LogAction
	"DELETE /api/labs/community/{id}":      true, // review: community.delete
	"POST /api/labs/heartbeat":             true,
	"POST /api/koth/arenas/{id}/heartbeat": true,
	"POST /api/community/presence":         true,
	"POST /api/tickets/mine/{id}/seen":     true, // reading, not an action worth a row
	"POST /api/auth/refresh":               true,
	"POST /api/auth/logout":                true,
}

var fallbackModule = map[string]string{
	"labs": ModRetos, "flags": ModRetos, "koth": ModRetos, "bitacora": ModRetos, "vpn": ModRetos,
	"events": ModEventos, "community": ModComunidad, "cosmetics": ModRecompensas, "payments": ModRecompensas,
	"auth": ModAjustes, "admin": ModAdmin, "tickets": ModSoporte, "news": ModAdmin, "ranking": ModRetos,
}

const maxBody = 64 << 10

// Middleware records every write request of a signed-in user. Mount it once, on the /api router, before the
// routes: the authentication middleware reports the user through httpx.ReportActor.
func Middleware(conn *sqlx.DB) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
				next.ServeHTTP(w, r)
				return
			}
			ctx, slot := httpx.WithActorSlot(r.Context())
			r = r.WithContext(ctx)

			// The body is peeked only for JSON requests (uploads are multipart and never read here).
			var body []byte
			if strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") && r.Body != nil {
				body, _ = io.ReadAll(io.LimitReader(r.Body, maxBody+1))
				r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(body), r.Body))
			}

			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(ww, r)

			actor, ok := slot.User()
			if !ok {
				return
			}
			rc := chi.RouteContext(r.Context())
			pattern := ""
			params := map[string]string{}
			if rc != nil {
				pattern = rc.RoutePattern()
				for i, k := range rc.URLParams.Keys {
					if k != "*" && i < len(rc.URLParams.Values) {
						params[k] = rc.URLParams.Values[i]
					}
				}
			}
			key := r.Method + " " + pattern
			if skipped[key] {
				return
			}
			status := ww.Status()
			if status == 0 {
				status = http.StatusOK
			}
			record(r.Context(), conn, actor, key, pattern, r.Method, r.URL.Path, params, body, status)
		})
	}
}

func record(ctx context.Context, conn *sqlx.DB, actor httpx.User, key, pattern, method, path string, params map[string]string, body []byte, status int) {
	rl, known := rules[key]
	if !known {
		seg := strings.Split(strings.TrimPrefix(pattern, "/api/"), "/")[0]
		mod := fallbackModule[seg]
		if mod == "" {
			mod = seg
		}
		rl = rule{module: mod, action: mod + "." + strings.ToLower(method)}
	}
	meta := map[string]any{"route": pattern, "method": method}
	if strings.Contains(pattern, "*") {
		meta["path"] = path // refused before its exact route was resolved: keep what was asked for
	}
	if len(params) > 0 {
		meta["params"] = params
	}
	if len(rl.fields) > 0 && len(body) > 0 && len(body) <= maxBody {
		var in map[string]any
		if json.Unmarshal(body, &in) == nil {
			for _, f := range rl.fields {
				if v, ok := in[f]; ok {
					meta[f] = v
				}
			}
		}
	}
	if _, err := conn.ExecContext(context.WithoutCancel(ctx),
		`INSERT INTO audit_logs (user_id, action, metadata, actor_role, module, status) VALUES ($1,$2,$3,$4,$5,$6)`,
		actor.ID, rl.action, db.NewJSON(meta), actor.Role, rl.module, status); err != nil {
		slog.Error("audit log failed", "action", rl.action, "err", err)
	}
}
