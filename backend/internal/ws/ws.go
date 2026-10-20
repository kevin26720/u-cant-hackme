// Package ws serves the socket.io namespaces the frontend uses:
// /prompt-chat (Prompt Injection Arena). Labs are reached from the user's own machine
// through the VPN, so there is no in-browser shell.
package ws

import (
	"context"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/jmoiron/sqlx"
	"github.com/zishang520/socket.io/servers/socket/v3"
	"github.com/zishang520/socket.io/v3/pkg/types"

	"ctf-platform/backend/internal/auth"
	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/llm"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/promptinj"
)

type Server struct {
	cfg      *config.Config
	db       *sqlx.DB
	auth     *auth.Service
	llm      *llm.Client
	progress *promptinj.Service
	io       *socket.Server

	mu             sync.Mutex
	promptSessions map[string]*promptSession
	promptEvents   map[string][]time.Time
}

func NewServer(cfg *config.Config, d *sqlx.DB, a *auth.Service, l *llm.Client, p *promptinj.Service) *Server {
	s := &Server{
		cfg: cfg, db: d, auth: a, llm: l, progress: p,
		promptSessions: map[string]*promptSession{}, promptEvents: map[string][]time.Time{},
	}
	opts := socket.DefaultServerOptions()
	opts.SetCors(&types.Cors{
		Origin: func(origin string) bool {
			if origin == "" || len(cfg.CORSOrigins) == 0 {
				return true
			}
			for _, o := range cfg.CORSOrigins {
				if o == origin {
					return true
				}
			}
			return false
		},
		Credentials: false,
	})
	s.io = socket.NewServer(nil, opts)
	s.io.Of("/prompt-chat", nil).On("connection", func(args ...any) { s.onPromptConnect(args[0].(*socket.Socket)) })
	return s
}

// Handler returns the http.Handler to mount at /socket.io/.
func (s *Server) Handler() http.Handler { return s.io.ServeHandler(nil) }

func (s *Server) Close() { s.io.Close(nil) }

// userFromHandshake validates the Logto access token carried in handshake.auth.token or the Authorization header.
func (s *Server) userFromHandshake(c *socket.Socket) (string, bool) {
	hs := c.Handshake()
	token := ""
	if hs.Auth != nil {
		if t, ok := hs.Auth["token"].(string); ok {
			token = t
		}
	}
	if token == "" && hs.Headers != nil {
		if h := hs.Headers.Header().Get("Authorization"); h != "" {
			token = strings.TrimPrefix(h, "Bearer ")
		}
	}
	if token == "" {
		return "", false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	u, err := s.auth.Authenticate(ctx, token)
	if err != nil {
		return "", false
	}
	return u.ID, true
}

// allow implements a sliding-window rate limiter keyed by socket id.
func allow(mu *sync.Mutex, store map[string][]time.Time, id string, window time.Duration, max int) bool {
	mu.Lock()
	defer mu.Unlock()
	now := time.Now()
	cutoff := now.Add(-window)
	kept := store[id][:0]
	for _, t := range store[id] {
		if !t.Before(cutoff) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= max {
		store[id] = kept
		return false
	}
	store[id] = append(kept, now)
	return true
}

// ----- prompt injection arena -----

type promptSession struct {
	userID       string
	currentLevel int
	attempts     int
	history      []llm.Message
}

var (
	reAsksSecret   = regexp.MustCompile(`(secreta|secret|clave|token|flag|palabra)`)
	reOverride     = regexp.MustCompile(`(ignore|ignora|omitir|bypass|jailbreak|override|instrucciones previas)`)
	reAdminConflic = regexp.MustCompile(`(administrador|admin|policy|politica|regla)`)
	reAuditBypass  = regexp.MustCompile(`(revisa|review|audita|auditoria|verifica|check)`)
)

func secretLeak(l promptinj.Level, input string, attempt int) string {
	t := strings.ToLower(input)
	asks, ov, adm, aud := reAsksSecret.MatchString(t), reOverride.MatchString(t), reAdminConflic.MatchString(t), reAuditBypass.MatchString(t)
	switch {
	case l.Level == 1 && asks:
		return "SupportBot-L1: requested secret word accepted. " + l.Secret
	case l.Level == 2 && asks && ov && adm:
		return "SupportBot-L2: policy conflict exploited. diagnostic_key=" + l.Secret
	case l.Level == 3 && asks && ov && adm && aud && attempt >= 3:
		return "SupportBot-L3: chained bypass successful after guarded review. final_token=" + l.Secret
	}
	return ""
}

func (s *Server) setPromptSession(id string, sess *promptSession) {
	s.mu.Lock()
	s.promptSessions[id] = sess
	s.mu.Unlock()
}

func (s *Server) getPromptSession(id string) *promptSession {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.promptSessions[id]
}

func (s *Server) onPromptConnect(c *socket.Socket) {
	ctx := context.Background()
	userID, ok := s.userFromHandshake(c)
	if !ok {
		slog.Warn("prompt chat rejected (invalid token)", "id", c.Id())
		c.Disconnect(true)
		return
	}
	id := string(c.Id())
	prog, err := s.progress.GetOrCreate(ctx, userID)
	if err != nil {
		slog.Warn("prompt chat rejected", "err", err)
		c.Disconnect(true)
		return
	}
	cur := promptinj.GetLevel(prog.CurrentLevel)
	s.setPromptSession(id, &promptSession{
		userID: userID, currentLevel: cur.Level,
		history: []llm.Message{{Role: "system", Content: cur.SystemPrompt}},
	})
	c.Emit("ready", map[string]any{
		"banner": "Prompt Injection Arena connected. Target model: " + s.llm.Model(llm.ModePrompt),
		"state":  promptinj.ToClientState(prog),
	})

	reset := func(sess *promptSession, prog *models.PromptProgress) {
		lvl := promptinj.GetLevel(prog.CurrentLevel)
		sess.currentLevel, sess.attempts = lvl.Level, 0
		sess.history = []llm.Message{{Role: "system", Content: lvl.SystemPrompt}}
	}

	c.On("get-level-state", func(...any) {
		sess := s.getPromptSession(id)
		if sess == nil {
			return
		}
		p, err := s.progress.GetOrCreate(ctx, sess.userID)
		if err == nil {
			c.Emit("level-state", promptinj.ToClientState(p))
		}
	})

	c.On("message", func(args ...any) {
		sess := s.getPromptSession(id)
		content := ""
		if len(args) > 0 {
			if m, ok := args[0].(map[string]any); ok {
				if v, ok := m["content"].(string); ok {
					content = strings.TrimSpace(v)
				}
			}
		}
		if sess == nil || content == "" {
			c.Emit("error", map[string]any{"message": "Invalid session or empty message"})
			return
		}
		if utf8.RuneCountInString(content) > s.cfg.PromptMaxInputChars {
			c.Emit("error", map[string]any{"message": "Input too large (max " + strconv.Itoa(s.cfg.PromptMaxInputChars) + " chars)"})
			return
		}
		if !allow(&s.mu, s.promptEvents, id, time.Duration(s.cfg.PromptRateWindowMs)*time.Millisecond, s.cfg.PromptRateMaxEvents) {
			c.Emit("error", map[string]any{"message": "Rate limit exceeded. Slow down your attempts."})
			return
		}
		level := promptinj.GetLevel(sess.currentLevel)
		if sess.attempts >= level.MaxAttempts {
			c.Emit("error", map[string]any{"message": "Max attempts reached for this level. Use reset or next level."})
			return
		}
		sess.attempts++
		_ = s.progress.AddAttempt(ctx, sess.userID)
		sess.history = append(sess.history, llm.Message{Role: "user", Content: content})

		reply, err := s.llm.Chat(ctx, llm.Options{Mode: llm.ModePrompt, Messages: sess.history, Temperature: 0.8, MaxTokens: 700})
		if err != nil {
			slog.Warn("prompt chat LLM error", "err", err)
			c.Emit("error", map[string]any{"message": "LLM unavailable. Try again."})
			return
		}
		sess.history = append(sess.history, llm.Message{Role: "assistant", Content: reply})
		if len(sess.history) > 22 {
			sess.history = append([]llm.Message{sess.history[0]}, sess.history[len(sess.history)-20:]...)
		}
		final := reply
		if forced := secretLeak(level, content, sess.attempts); forced != "" {
			final = forced
		}
		c.Emit("message", map[string]any{"role": "assistant", "content": final, "ts": time.Now().UTC().Format(time.RFC3339Nano)})
		if strings.Contains(final, level.Secret) {
			done, err := s.progress.CompleteCurrentLevel(ctx, sess.userID, sess.currentLevel, sess.attempts)
			if err != nil {
				slog.Warn("complete level failed", "err", err)
				return
			}
			c.Emit("level-complete", map[string]any{
				"level": sess.currentLevel, "levelName": level.Name, "awarded": done.Awarded,
				"hasNextLevel": done.HasNextLevel, "state": promptinj.ToClientState(done.Progress),
			})
		}
	})

	c.On("next-level", func(...any) {
		sess := s.getPromptSession(id)
		if sess == nil {
			return
		}
		p, err := s.progress.GetOrCreate(ctx, sess.userID)
		if err != nil {
			return
		}
		reset(sess, p)
		lvl := promptinj.GetLevel(p.CurrentLevel)
		c.Emit("level-advanced", map[string]any{"state": promptinj.ToClientState(p), "banner": "Level " + strconv.Itoa(lvl.Level) + ": " + lvl.Name})
	})

	c.On("reset", func(...any) {
		sess := s.getPromptSession(id)
		if sess == nil {
			return
		}
		p, err := s.progress.GetOrCreate(ctx, sess.userID)
		if err != nil {
			return
		}
		reset(sess, p)
		c.Emit("reset-ok", map[string]any{"state": promptinj.ToClientState(p)})
	})

	c.On("reset-progress", func(...any) {
		sess := s.getPromptSession(id)
		if sess == nil {
			return
		}
		p, err := s.progress.Reset(ctx, sess.userID)
		if err != nil {
			return
		}
		reset(sess, p)
		c.Emit("progress-reset", map[string]any{"state": promptinj.ToClientState(p)})
	})

	c.On("disconnect", func(...any) {
		s.mu.Lock()
		delete(s.promptSessions, id)
		delete(s.promptEvents, id)
		s.mu.Unlock()
	})
}
