// Package ws serves the socket.io namespaces the frontend uses:
// /terminal (interactive lab shell) and /prompt-chat (Prompt Injection Arena).
package ws

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/client"
	"github.com/jmoiron/sqlx"
	"github.com/zishang520/socket.io/servers/socket/v3"
	"github.com/zishang520/socket.io/v3/pkg/types"

	"ctf-platform/backend/internal/auth"
	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/llm"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/promptinj"
	"ctf-platform/backend/internal/vpn"
)

type Server struct {
	cfg      *config.Config
	db       *sqlx.DB
	auth     *auth.Service
	docker   *docker.Service
	llm      *llm.Client
	progress *promptinj.Service
	vpn      *vpn.Service
	io       *socket.Server

	mu             sync.Mutex
	termSessions   map[string]*termSession
	termEvents     map[string][]time.Time
	promptSessions map[string]*promptSession
	promptEvents   map[string][]time.Time
}

func NewServer(cfg *config.Config, d *sqlx.DB, a *auth.Service, dk *docker.Service, l *llm.Client, p *promptinj.Service, v *vpn.Service) *Server {
	s := &Server{
		cfg: cfg, db: d, auth: a, docker: dk, llm: l, progress: p, vpn: v,
		termSessions: map[string]*termSession{}, termEvents: map[string][]time.Time{},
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
	s.io.Of("/terminal", nil).On("connection", func(args ...any) { s.onTerminalConnect(args[0].(*socket.Socket)) })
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

// ----- terminal -----

type termSession struct {
	conn   io.Closer
	write  io.Writer
	execID string
	cancel context.CancelFunc
}

const termCmd = `if command -v bash >/dev/null 2>&1; then touch ~/.hushlogin >/dev/null 2>&1 || true; export LANG=C.UTF-8; export LC_ALL=C.UTF-8; export TERM=xterm-256color; export HISTFILE=${HISTFILE:-/tmp/.bash_history}; export HISTSIZE=5000; export HISTFILESIZE=10000; export PS1="root@attacker:\w# "; exec bash --noprofile --norc -i; else export LANG=C.UTF-8; export LC_ALL=C.UTF-8; export PS1="$ "; exec sh -i; fi`

const bootstrapCmd = `(command -v curl >/dev/null 2>&1) || ((apt-get update >/dev/null 2>&1 && apt-get install -y --no-install-recommends curl >/dev/null 2>&1) || (apk add --no-cache curl >/dev/null 2>&1) || (microdnf install -y curl >/dev/null 2>&1) || true) ; ` +
	`(command -v nmap >/dev/null 2>&1) || ((apt-get update >/dev/null 2>&1 && apt-get install -y --no-install-recommends nmap >/dev/null 2>&1) || (apk add --no-cache nmap >/dev/null 2>&1) || (microdnf install -y nmap >/dev/null 2>&1) || true) ; ` +
	`(command -v ss >/dev/null 2>&1 || command -v netstat >/dev/null 2>&1) || ((apt-get update >/dev/null 2>&1 && apt-get install -y --no-install-recommends iproute2 net-tools >/dev/null 2>&1) || (apk add --no-cache iproute2 net-tools >/dev/null 2>&1) || (microdnf install -y iproute net-tools >/dev/null 2>&1) || true) ; ` +
	`echo "[terminal-bootstrap] done" >/tmp/terminal-bootstrap.log 2>&1 || true`

func str(args []any, i int) (string, bool) {
	if i >= len(args) {
		return "", false
	}
	s, ok := args[i].(string)
	return s, ok
}

func (s *Server) onTerminalConnect(c *socket.Socket) {
	userID, ok := s.userFromHandshake(c)
	if !ok {
		slog.Warn("terminal rejected (no/invalid token)", "id", c.Id())
		c.Disconnect(true)
		return
	}
	slog.Info("terminal connected", "id", c.Id())
	id := string(c.Id())

	c.On("start", func(...any) { s.terminalStart(c, userID) })
	c.On("data", func(args ...any) {
		s.mu.Lock()
		sess := s.termSessions[id]
		s.mu.Unlock()
		if sess == nil {
			return
		}
		input, ok := str(args, 0)
		if !ok || input == "" {
			c.Emit("err", "Invalid terminal input")
			return
		}
		if len(input) > s.cfg.TerminalMaxInputBytes {
			c.Emit("err", "Input too large (max "+strconv.Itoa(s.cfg.TerminalMaxInputBytes)+" bytes)")
			return
		}
		if !allow(&s.mu, s.termEvents, id, time.Duration(s.cfg.TerminalRateWindowMs)*time.Millisecond, s.cfg.TerminalRateMaxEvents) {
			c.Emit("err", "Rate limit exceeded for terminal input")
			return
		}
		if _, err := sess.write.Write([]byte(input)); err != nil {
			c.Emit("err", "Failed to write to terminal stream")
		}
	})
	c.On("resize", func(args ...any) {
		s.mu.Lock()
		sess := s.termSessions[id]
		s.mu.Unlock()
		if sess == nil || len(args) == 0 {
			return
		}
		m, ok := args[0].(map[string]any)
		if !ok {
			return
		}
		cols, _ := m["cols"].(float64)
		rows, _ := m["rows"].(float64)
		_ = s.docker.Client().ContainerExecResize(context.Background(), sess.execID, container.ResizeOptions{Height: uint(rows), Width: uint(cols)})
	})
	c.On("disconnect", func(...any) {
		s.mu.Lock()
		sess := s.termSessions[id]
		delete(s.termSessions, id)
		delete(s.termEvents, id)
		s.mu.Unlock()
		if sess != nil {
			sess.cancel()
			_ = sess.conn.Close()
		}
		slog.Info("terminal disconnected", "id", id)
	})
}

func (s *Server) resolveTerminalContainer(ctx context.Context, inst *models.LabInstance) (string, string) {
	if inst.AttackerContainer != nil && strings.TrimSpace(*inst.AttackerContainer) != "" {
		aid := strings.TrimSpace(*inst.AttackerContainer)
		if s.docker.IsRunning(ctx, aid) {
			return aid, "attacker"
		}
		slog.Warn("attacker container not running; falling back to target", "attacker", aid)
	}
	if inst.ContainerID != nil && s.docker.IsRunning(ctx, *inst.ContainerID) {
		return *inst.ContainerID, "target"
	}
	return "", ""
}

func (s *Server) terminalStart(c *socket.Socket, userID string) {
	ctx := context.Background()
	var inst models.LabInstance
	if err := s.db.GetContext(ctx, &inst, `SELECT * FROM lab_instances WHERE user_id::text = $1 AND status = 'running' LIMIT 1`, userID); err != nil {
		c.Emit("err", "No running lab instance. Deploy a lab first.")
		return
	}
	// The terminal reaches into the lab network, so it follows the same rule
	// as the lab itself: only with the user's VPN tunnel up.
	if s.vpn == nil {
		c.Emit("err", "VPN no disponible: la terminal requiere tu túnel VPN activo.")
		return
	}
	if _, ok := s.vpn.ActiveSession(ctx, userID); !ok {
		c.Emit("err", "Conecta tu VPN para abrir la terminal del laboratorio.")
		return
	}
	cid, mode := s.resolveTerminalContainer(ctx, &inst)
	if cid == "" {
		c.Emit("err", "No running terminal container found for this lab. Restart the lab instance.")
		return
	}
	cli := s.docker.Client()
	ex, err := cli.ContainerExecCreate(ctx, cid, container.ExecOptions{
		AttachStdin: true, AttachStdout: true, AttachStderr: true, Tty: true,
		Cmd: []string{"/bin/sh", "-lc", termCmd},
	})
	if err != nil {
		slog.Error("shell start failed", "err", err)
		c.Emit("err", err.Error())
		return
	}
	hij, err := cli.ContainerExecAttach(ctx, ex.ID, container.ExecAttachOptions{Tty: true})
	if err != nil {
		slog.Error("shell attach failed", "err", err)
		c.Emit("err", err.Error())
		return
	}
	runCtx, cancel := context.WithCancel(ctx)
	id := string(c.Id())
	s.mu.Lock()
	s.termSessions[id] = &termSession{conn: hij.Conn, write: hij.Conn, execID: ex.ID, cancel: cancel}
	s.mu.Unlock()

	go func() {
		defer cancel()
		buf := make([]byte, 4096)
		var pending []byte // carries an incomplete UTF-8 sequence between reads
		for {
			n, err := hij.Reader.Read(buf)
			if n > 0 {
				pending = append(pending, buf[:n]...)
				cut := len(pending)
				for i := 1; i <= utf8.UTFMax && i <= len(pending); i++ {
					if utf8.RuneStart(pending[len(pending)-i]) {
						if !utf8.FullRune(pending[len(pending)-i:]) {
							cut = len(pending) - i
						}
						break
					}
				}
				if cut > 0 {
					c.Emit("data", string(pending[:cut]))
				}
				pending = append([]byte(nil), pending[cut:]...)
			}
			if err != nil {
				if len(pending) > 0 {
					c.Emit("data", string(pending))
				}
				if err != io.EOF && runCtx.Err() == nil {
					c.Emit("err", err.Error())
				}
				c.Emit("close")
				s.mu.Lock()
				delete(s.termSessions, id)
				s.mu.Unlock()
				return
			}
		}
	}()

	ready := map[string]any{"mode": mode}
	if inst.VpnIP != nil && *inst.VpnIP != "" {
		ready["targetIp"] = *inst.VpnIP
	}
	c.Emit("ready", ready)
	_, _ = hij.Conn.Write([]byte("\r"))
	go s.bootstrapTools(cli, cid)
	slog.Info("shell started", "id", id, "container", short(cid))
}

func (s *Server) bootstrapTools(cli *client.Client, cid string) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	ex, err := cli.ContainerExecCreate(ctx, cid, container.ExecOptions{Cmd: []string{"/bin/sh", "-lc", bootstrapCmd}})
	if err != nil {
		slog.Debug("terminal tools bootstrap skipped", "err", err)
		return
	}
	if err := cli.ContainerExecStart(ctx, ex.ID, container.ExecStartOptions{Detach: true}); err != nil {
		slog.Debug("terminal tools bootstrap skipped", "err", err)
	}
}

func short(s string) string {
	if len(s) > 12 {
		return s[:12]
	}
	return s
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
