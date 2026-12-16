// Package models defines the persistent entities. JSON tags keep the exact
// snake_case wire format the Nest/TypeORM backend produced.
package models

import (
	"time"

	"ctf-platform/backend/internal/db"
)

// IsStaff tells whether role runs the administration module: moderador or admin.
func IsStaff(role string) bool { return role == RoleModerador || role == RoleAdmin }

const (
	RoleUser = "user"
	// RoleModerador is the operational staff role (what "admin" meant until Phase 13C): it runs the
	// administration module but never touches infrastructure or the login-problem reports.
	RoleModerador = "moderador"
	// RoleAdmin is the top level: everything a moderador does plus infrastructure and access reports.
	RoleAdmin = "admin"

	LabRunning = "running"
	LabStopped = "stopped"
	LabExpired = "expired"
	LabError   = "error"
)

type User struct {
	ID             string    `db:"id" json:"id"`
	Email          string    `db:"email" json:"email"`
	PasswordHash   *string   `db:"password_hash" json:"-"`
	LogtoID        *string   `db:"logto_id" json:"logto_id"`
	AuthProvider   string    `db:"auth_provider" json:"auth_provider"`
	GithubID       *string   `db:"github_id" json:"github_id"`
	GithubUsername *string   `db:"github_username" json:"github_username"`
	Nickname       *string   `db:"nickname" json:"nickname"`
	Role           string    `db:"role" json:"role"`
	IsActive       bool      `db:"is_active" json:"is_active"`
	BoxCredits     int       `db:"box_credits" json:"box_credits"`
	ReduceMotion   bool      `db:"reduce_motion" json:"reduce_motion"`
	CreatedAt      time.Time `db:"created_at" json:"created_at"`
}

// UserSummary is the safe projection returned by admin listings.
type UserSummary struct {
	ID        string    `db:"id" json:"id"`
	Email     string    `db:"email" json:"email"`
	Role      string    `db:"role" json:"role"`
	IsActive  bool      `db:"is_active" json:"is_active"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}

type ArtifactItem struct {
	Name        string `json:"name"`
	Size        int64  `json:"size"`
	ContentType string `json:"content_type"`
}

type LabTemplate struct {
	ID               string        `db:"id" json:"id"`
	Name             string        `db:"name" json:"name"`
	Description      *string       `db:"description" json:"description"`
	DockerImage      string        `db:"docker_image" json:"docker_image"`
	DockerContext    *string       `db:"docker_context" json:"docker_context"`
	Difficulty       string        `db:"difficulty" json:"difficulty"`
	MaxTimeMinutes   int           `db:"max_time_minutes" json:"max_time_minutes"`
	CPULimit         float64       `db:"cpu_limit" json:"cpu_limit"`
	MemoryLimit      string        `db:"memory_limit" json:"memory_limit"`
	Ports            string        `db:"ports" json:"ports"`
	IsActive         bool          `db:"is_active" json:"is_active"`
	ChallengeType    string        `db:"challenge_type" json:"challenge_type"`
	Category         string        `db:"category" json:"category"`
	GeneratedBy      string        `db:"generated_by" json:"generated_by"`
	// Icon: key of the artwork the author chose for the node on the community map (labs.ChallengeIcons); "" = none.
	Icon             string        `db:"icon" json:"icon"`
	DeliveryMode     string        `db:"delivery_mode" json:"delivery_mode"`
	ArtifactPrefix   *string       `db:"artifact_prefix" json:"artifact_prefix,omitempty"`
	ArtifactManifest db.JSONText   `db:"artifact_manifest" json:"artifact_manifest"`
	// SolutionMD and Hints are never serialised (Phase 8G): the writeup is served only to whoever solved
	// the challenge (GET /labs/templates/{id}/solution) and hints one by one (/hints, /hints/next).
	SolutionMD       *string       `db:"solution_md" json:"-"`
	OSType           *string       `db:"os_type" json:"os_type"`
	CVEReferences    db.StringList `db:"cve_references" json:"cve_references"`
	Hints            db.HintList   `db:"hints" json:"-"`
	// Shared: un único contenedor atiende a todos los usuarios que resuelven el reto (solo retos sin estado/RCE)
	Shared bool `db:"shared" json:"shared"`
	// Container hardening (see labs.effectiveProfile). Shared labs ignore these and run "strict".
	SecurityProfile string        `db:"security_profile" json:"security_profile" enums:"standard,strict"`
	ExtraCaps       db.StringList `db:"extra_caps" json:"extra_caps"`
	NoNewPrivileges bool          `db:"no_new_privileges" json:"no_new_privileges"`
	TmpfsPaths      db.StringList `db:"tmpfs_paths" json:"tmpfs_paths"`
	// FlagMode "static" (one flag for everybody) or "dynamic" (a new flag per container, see flags.Generate).
	FlagMode string `db:"flag_mode" json:"flag_mode" enums:"static,dynamic"`
	// FlagBase is the flag the random suffix is added to. Never sent to clients.
	FlagBase *string `db:"flag_base" json:"-"`
	// AdminDisabled: an admin switched the template off; the lab scanner keeps it off (Phase 8C).
	AdminDisabled bool `db:"admin_disabled" json:"admin_disabled"`
	// DeletedAt: logical delete. Deleted templates are never listed nor served (Phase 8C).
	DeletedAt *time.Time `db:"deleted_at" json:"deleted_at,omitempty"`
	// AuthorID: who uploaded it (Phase 8D). Never sent: clients get the nickname (LabTemplateView.Author).
	AuthorID *string `db:"author_id" json:"-"`
	// Key is a stable public name for the lab (its docker image, or the folder name of a downloadable
	// lab), so clients can refer to a lab without the per-install UUID. Never stored: see labs.attachFlags.
	Key string `db:"-" json:"key"`
}

// PublicFlag hides flag_hash.
type PublicFlag struct {
	ID         string `db:"id" json:"id"`
	TemplateID string `db:"template_id" json:"template_id"`
	Points     int    `db:"points" json:"points"`
}

// LabTemplateView is a template with its (hash-less) flags.
type LabTemplateView struct {
	LabTemplate
	Flags []PublicFlag `json:"flags"`
	// Author: nickname of who uploaded it ("anónimo" without one); nil for platform challenges.
	Author *string `json:"author,omitempty"`
}

type Flag struct {
	ID         string `db:"id" json:"id"`
	TemplateID string `db:"template_id" json:"template_id"`
	FlagHash   string `db:"flag_hash" json:"flag_hash"`
	Points     int    `db:"points" json:"points"`
}

type UserFlag struct {
	ID          string    `db:"id" json:"id"`
	UserID      string    `db:"user_id" json:"user_id"`
	FlagID      string    `db:"flag_id" json:"flag_id"`
	SubmittedAt time.Time `db:"submitted_at" json:"submitted_at"`
	// PointsAwarded: the points credited after the hint penalty (Phase 8G). NULL for submissions made
	// before 8G: every sum uses COALESCE(uf.points_awarded, f.points), so those keep their points.
	PointsAwarded *int `db:"points_awarded" json:"points_awarded"`
}

type LabInstance struct {
	ID         string `db:"id" json:"id"`
	UserID     string `db:"user_id" json:"user_id"`
	TemplateID string `db:"template_id" json:"template_id"`
	// ID del contenedor de la máquina objetivo
	ContainerID *string `db:"container_id" json:"container_id"`
	// Red Docker del lab (subred 172.20.N.0/24) conectada a los nodos VPN
	NetworkID *string `db:"network_id" json:"network_id"`
	// IP de la máquina objetivo; alcanzable con la VPN conectada
	VpnIP *string `db:"vpn_ip" json:"vpn_ip" example:"172.20.1.2"`
	// Obsoleto: los labs ya no se publican en el host (solo por VPN); siempre null
	HostPort  *int      `db:"host_port" json:"host_port"`
	StartedAt time.Time `db:"started_at" json:"started_at"`
	ExpiresAt time.Time `db:"expires_at" json:"expires_at"`
	Status    string    `db:"status" json:"status"`
	// Última señal de actividad del usuario (latido del frontend, envío de flag o tráfico VPN)
	LastActivityAt time.Time `db:"last_activity_at" json:"last_activity_at"`
	// SHA-256 of the flag of the container this lease points at (dynamic templates). Never sent to clients.
	FlagHash *string `db:"flag_hash" json:"-"`
}

type UserLabUnlock struct {
	ID         string    `db:"id" json:"id"`
	UserID     string    `db:"user_id" json:"user_id"`
	TemplateID string    `db:"template_id" json:"template_id"`
	Source     string    `db:"source" json:"source"`
	BoxType    *string   `db:"box_type" json:"box_type"`
	CreatedAt  time.Time `db:"created_at" json:"created_at"`
}

type AuditLog struct {
	ID        string      `db:"id" json:"id"`
	UserID    *string     `db:"user_id" json:"user_id"`
	Action    string      `db:"action" json:"action"`
	Metadata  db.JSONText `db:"metadata" json:"metadata"`
	Timestamp time.Time   `db:"timestamp" json:"timestamp"`
	// ActorRole is the role the user had when it happened ("admin" marks an admin action); Module is the
	// area (retos, eventos, comunidad, recompensas, ajustes, admin); Status the HTTP status, when known.
	ActorRole *string `db:"actor_role" json:"actor_role"`
	Module    *string `db:"module" json:"module"`
	Status    *int    `db:"status" json:"status"`
}

type MockPayment struct {
	ID        string    `db:"id" json:"id"`
	UserID    string    `db:"user_id" json:"user_id"`
	PlanID    string    `db:"plan_id" json:"plan_id"`
	AmountUSD string    `db:"amount_usd" json:"amount_usd"`
	Credits   int       `db:"credits" json:"credits"`
	Status    string    `db:"status" json:"status"`
	Provider  string    `db:"provider" json:"provider"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}

type BitacoraEntry struct {
	ID               string        `db:"id" json:"id"`
	UserID           string        `db:"user_id" json:"user_id"`
	LabTemplateID    *string       `db:"lab_template_id" json:"lab_template_id"`
	LabInstanceID    *string       `db:"lab_instance_id" json:"lab_instance_id"`
	EntryType        string        `db:"entry_type" json:"entry_type"`
	Title            string        `db:"title" json:"title"`
	Content          string        `db:"content" json:"content"`
	ToolsUsed        db.StringList `db:"tools_used" json:"tools_used"`
	CommandsExecuted db.StringList `db:"commands_executed" json:"commands_executed"`
	Phase            string        `db:"phase" json:"phase"`
	Screenshots      db.StringList `db:"screenshots" json:"screenshots"`
	CreatedAt        time.Time     `db:"created_at" json:"created_at"`
	UpdatedAt        time.Time     `db:"updated_at" json:"updated_at"`
	LabTemplate      *LabTemplate  `db:"-" json:"lab_template,omitempty"`
}

type CommunityTag struct {
	ID        string    `db:"id" json:"id"`
	Name      string    `db:"name" json:"name"`
	Slug      string    `db:"slug" json:"slug"`
	CreatedAt time.Time `db:"created_at" json:"created_at,omitempty"`
}

type TagRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Slug string `json:"slug"`
}

// AuthorRef is the public author of a post or comment: the nickname ("anónimo" without one), never the
// email (finding F6, fixed in Phase 8E).
type AuthorRef struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	// Avatar and Badge are the cosmetic ids the author has equipped (nil when none); the screens map an id to
	// its artwork and draw the default circle / no badge otherwise.
	Avatar *string `json:"avatar"`
	Badge  *string `json:"badge"`
}

type CommunityPost struct {
	ID         string    `json:"id"`
	AuthorID   string    `json:"author_id"`
	Title      string    `json:"title"`
	Content    string    `json:"content"`
	IsPinned   bool      `json:"is_pinned"`
	ViewsCount int       `json:"views_count"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
	Author     AuthorRef `json:"author"`
	Tags       []TagRef  `json:"tags"`
	// HasImage tells whether GET /forum/posts/{id}/image serves a picture for this post.
	HasImage bool `json:"hasImage"`
	// Kind is 'official' (an admin's announcement), 'auto_challenge' (the automatic notice of an uploaded
	// challenge) or 'user' (older free posts, which stay readable). Category only comes with official posts.
	Kind     string `json:"kind" enums:"user,official,auto_challenge"`
	Category string `json:"category,omitempty" enums:"news,fix,event,reward,update"`
	// Challenge is the uploaded challenge an automatic post announces (nil for the other kinds).
	Challenge *ChallengeRef `json:"challenge,omitempty"`
}

// ChallengeRef is what an automatic post shows about its challenge. Available is false once the challenge is
// deleted or disabled: the post stays, the link is not offered.
type ChallengeRef struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Difficulty string `json:"difficulty"`
	Available  bool   `json:"available"`
}

type CommunityComment struct {
	ID        string    `json:"id"`
	PostID    string    `json:"post_id"`
	AuthorID  string    `json:"author_id"`
	Content   string    `json:"content"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
	Author    AuthorRef `json:"author"`
}

type Event struct {
	ID          string     `db:"id" json:"id"`
	Title       string     `db:"title" json:"title"`
	Description *string    `db:"description" json:"description"`
	Category    *string    `db:"category" json:"category"`
	StartsAt    time.Time  `db:"starts_at" json:"starts_at"`
	EndsAt      *time.Time `db:"ends_at" json:"ends_at"`
	IsActive    bool       `db:"is_active" json:"is_active"`
	// Banner is the calendar artwork picked for the event; nil is the classic one.
	Banner    *string   `db:"banner" json:"banner"`
	// Tasks are the 3 tasks of the event (see EventTask).
	Tasks     EventTasks `db:"tasks" json:"tasks"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}

type GenerationJob struct {
	ID            string    `db:"id" json:"id"`
	Category      string    `db:"category" json:"category"`
	ChallengeType string    `db:"challenge_type" json:"challenge_type"`
	Difficulty    string    `db:"difficulty" json:"difficulty"`
	Status        string    `db:"status" json:"status"`
	GeneratedSlug *string   `db:"generated_slug" json:"generated_slug"`
	LLMPrompt     *string   `db:"llm_prompt" json:"llm_prompt"`
	LLMResponse   *string   `db:"llm_response" json:"llm_response"`
	CVEContext    *string   `db:"cve_context" json:"cve_context"`
	Error         *string   `db:"error" json:"error"`
	RetryCount    int       `db:"retry_count" json:"retry_count"`
	CreatedAt     time.Time `db:"created_at" json:"created_at"`
	UpdatedAt     time.Time `db:"updated_at" json:"updated_at"`
}

type KothArena struct {
	ID                      string     `db:"id" json:"id"`
	Name                    string     `db:"name" json:"name"`
	TemplateID              *string    `db:"template_id" json:"template_id"`
	IsActive                bool       `db:"is_active" json:"is_active"`
	ScoreIntervalSeconds    int        `db:"score_interval_seconds" json:"score_interval_seconds"`
	PointsPerInterval       int        `db:"points_per_interval" json:"points_per_interval"`
	CurrentControllerUserID *string    `db:"current_controller_user_id" json:"current_controller_user_id"`
	ControllerSince         *time.Time `db:"controller_since" json:"controller_since"`
	CreatedAt               time.Time  `db:"created_at" json:"created_at"`
	UpdatedAt               time.Time  `db:"updated_at" json:"updated_at"`
}

type KothParticipant struct {
	ID             string     `db:"id" json:"id"`
	ArenaID        string     `db:"arena_id" json:"arena_id"`
	UserID         string     `db:"user_id" json:"user_id"`
	FlagVerifiedAt *time.Time `db:"flag_verified_at" json:"flag_verified_at"`
}

type KothScore struct {
	ID          string    `db:"id" json:"id"`
	ArenaID     string    `db:"arena_id" json:"arena_id"`
	UserID      string    `db:"user_id" json:"user_id"`
	TotalPoints int       `db:"total_points" json:"total_points"`
	HoldSeconds int       `db:"hold_seconds" json:"hold_seconds"`
	UpdatedAt   time.Time `db:"updated_at" json:"updated_at"`
}

type PromptProgress struct {
	ID              string        `db:"id" json:"id"`
	UserID          string        `db:"user_id" json:"user_id"`
	CurrentLevel    int           `db:"current_level" json:"current_level"`
	CompletedLevels db.StringList `db:"completed_levels" json:"completed_levels"`
	Score           int           `db:"score" json:"score"`
	TotalAttempts   int           `db:"total_attempts" json:"total_attempts"`
	CreatedAt       time.Time     `db:"created_at" json:"created_at"`
	UpdatedAt       time.Time     `db:"updated_at" json:"updated_at"`
}

type TemplateReview struct {
	ID         string      `db:"id" json:"id"`
	JobID      string      `db:"job_id" json:"job_id"`
	TemplateID *string     `db:"template_id" json:"template_id"`
	Filename   string      `db:"filename" json:"filename"`
	Status     string      `db:"status" json:"status"`
	Stage      string      `db:"stage" json:"stage"`
	Progress   int         `db:"progress" json:"progress"`
	Message    *string     `db:"message" json:"message"`
	Error      *string     `db:"error" json:"error"`
	Verdict    *string     `db:"verdict" json:"verdict"`
	Score      int         `db:"score" json:"score"`
	Findings   db.JSONText `db:"findings" json:"findings"`
	ReviewedAt time.Time   `db:"reviewed_at" json:"reviewed_at"`
	UpdatedAt  time.Time   `db:"updated_at" json:"updated_at"`
	// Phase 8D: who submitted it (not sent) and the submitted metadata without the flag.
	SubmittedBy *string     `db:"submitted_by" json:"-"`
	Request     db.JSONText `db:"request" json:"request"`
}
