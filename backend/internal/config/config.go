// Package config loads runtime configuration from environment variables.
package config

import (
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port        string
	Env         string
	CORSOrigins []string
	FrontendURL string

	DBHost, DBPort, DBUser, DBPassword, DBName string

	DockerHost string
	LabsPath   string

	VPNServerURL    string
	VPNServerURLAlt string // segundo extremo del perfil; vacío = mismo host y puerto VPNAltPort; "off" lo desactiva
	VPNAltPort      string
	PKIPath         string
	VPNNodePKIDirs  []string // carpetas de los volúmenes de los nodos (VPN_NODE_PKI_DIRS, separadas por comas); vacío = los nodos leen la CRL del volumen de la PKI

	MinioEndpoint, MinioUser, MinioPassword, MinioBucket string
	MinioPort                                            string
	MinioUseSSL                                          bool

	RabbitMQURL string

	LogtoEndpoint, LogtoAdminEndpoint, LogtoPublicHost, LogtoAdminPublicHost string
	// Phase 13A: quick access with Google / GitHub. A provider with an empty id or secret is simply not offered.
	GoogleClientID, GoogleClientSecret, GoogleCallbackURL string
	GithubClientID, GithubClientSecret, GithubCallbackURL string
	LogtoM2MAppID, LogtoM2MAppSecret                      string
	// Access-token verification: issuer (public <endpoint>/oidc), the API
	// resource indicator tokens must be issued for, and where to fetch the JWKS.
	LogtoIssuer, LogtoAPIResource, LogtoJWKSURI string

	AdminEmail, AdminPassword string

	DeepseekAPIKey, DeepseekBaseURL, DeepseekGeneratorModel, DeepseekPromptModel string

	AutoGenerateCron string

	PromptMaxInputChars int
	PromptRateWindowMs  int
	PromptRateMaxEvents int

	// Capacity: how much of the host the labs may commit (see labs/capacity.go).
	CapacityPct          float64 // max share of the host used by platform + labs (default 80)
	PlatformReserveRAMMB int     // RAM kept for Postgres, Logto, RabbitMQ, MinIO, backend, frontend, VPN...
	PlatformReserveCPU   float64 // cores kept for the platform itself
	CPUOvercommit        float64 // labs are mostly idle: cpu limits may be oversold by this factor
	MaxConcurrentBuilds  int
	LabIdleMinutes       int // no VPN traffic, heartbeat or flag for this long releases the user's lab
	VPNDownGraceMinutes  int // VPN disconnected for this long releases the user's lab
	SharedEmptyGraceSecs int // a shared lab with no users is kept this long before being removed
	// Extension on activity (ExpireOnce): a lease that reaches expires_at with activity in the last
	// LabExtendActiveMinutes gets LabExtendMinutes more, never past creation + min(LabMaxExtendFactor ×
	// time_limit, LabMaxTotalMinutes). LabExtendMinutes <= 0 turns the extension off.
	LabExtendMinutes       int
	LabExtendActiveMinutes int
	LabMaxExtendFactor     float64
	LabMaxTotalMinutes     int

	// Community uploads (Phase 8D). A non-admin may upload with CommunityMinPoints points OR
	// CommunityMinSolved challenges solved; at most CommunityMaxInProgress reviews at a time and
	// CommunityMaxPerDay submissions a day (UTC); a community challenge is worth at most CommunityMaxPoints.
	CommunityMinPoints     int
	CommunityMinSolved     int
	CommunityMaxInProgress int
	CommunityMaxPerDay     int
	CommunityMaxPoints     int
	// Phase 9A: at most CommunityMaxUploaded challenges per user, counting the ones in review, published
	// and disabled by an admin (deleted, rejected and failed ones do not count). 0 or less: no limit.
	CommunityMaxUploaded int
}

// splitList separa una lista por comas y descarta los elementos vacíos.
func splitList(v string) []string {
	var out []string
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func get(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func getInt(key string, def int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}

// ParseDuration understands the Nest-style "1h", "15m", "7d" and plain seconds.
func ParseDuration(s string) time.Duration {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Hour
	}
	if strings.HasSuffix(s, "d") {
		if n, err := strconv.Atoi(strings.TrimSuffix(s, "d")); err == nil {
			return time.Duration(n) * 24 * time.Hour
		}
	}
	if d, err := time.ParseDuration(s); err == nil {
		return d
	}
	if n, err := strconv.Atoi(s); err == nil {
		return time.Duration(n) * time.Second
	}
	return time.Hour
}

func Load() *Config {
	var origins []string
	for _, o := range strings.Split(os.Getenv("CORS_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			origins = append(origins, o)
		}
	}
	cfg := &Config{
		Port:        get("PORT", "4000"),
		Env:         get("NODE_ENV", get("APP_ENV", "development")),
		CORSOrigins: origins,
		FrontendURL: get("FRONTEND_URL", "http://localhost:3000"),

		DBHost:     get("DATABASE_HOST", "localhost"),
		DBPort:     get("DATABASE_PORT", "5432"),
		DBUser:     get("DATABASE_USER", "ctf_user"),
		DBPassword: get("DATABASE_PASSWORD", "ctf_secret"),
		DBName:     get("DATABASE_NAME", "ctf_platform"),

		DockerHost: get("DOCKER_HOST", ""),
		LabsPath:   get("LABS_PATH", "/labs"),

		VPNServerURL:    get("VPN_SERVER_URL", "tcp://localhost:1194"),
		VPNServerURLAlt: get("VPN_SERVER_URL_ALT", ""),
		VPNAltPort:      get("VPN_ALT_HOST_PORT", "443"),
		PKIPath:         get("VPN_PKI_PATH", "/etc/openvpn/pki"),
		VPNNodePKIDirs:  splitList(get("VPN_NODE_PKI_DIRS", "")),

		MinioEndpoint: get("MINIO_ENDPOINT", "minio"),
		MinioPort:     get("MINIO_PORT", "9000"),
		MinioUser:     get("MINIO_ROOT_USER", "ctf_minio"),
		MinioPassword: get("MINIO_ROOT_PASSWORD", "ctf_minio_change_me"),
		MinioBucket:   get("MINIO_BUCKET", "ctf-challenges"),
		MinioUseSSL:   get("MINIO_USE_SSL", "false") == "true",

		RabbitMQURL: get("RABBITMQ_URL", "amqp://ctf_review:ctf_review_local@rabbitmq:5672/"),

		LogtoEndpoint:        get("LOGTO_ENDPOINT", "http://logto:3001"),
		LogtoAdminEndpoint:   get("LOGTO_ADMIN_ENDPOINT", "http://logto:3002"),
		LogtoPublicHost:      get("LOGTO_PUBLIC_HOST", "localhost:3001"),
		LogtoAdminPublicHost: get("LOGTO_ADMIN_PUBLIC_HOST", "localhost:3002"),
		LogtoM2MAppID:        get("LOGTO_M2M_APP_ID", ""),
		LogtoM2MAppSecret:    get("LOGTO_M2M_APP_SECRET", ""),
		LogtoIssuer:          get("LOGTO_ISSUER", ""),
		LogtoAPIResource:     get("LOGTO_API_RESOURCE", ""),
		LogtoJWKSURI:         get("LOGTO_JWKS_URI", ""),

		GoogleClientID:     get("GOOGLE_CLIENT_ID", ""),
		GoogleClientSecret: get("GOOGLE_CLIENT_SECRET", ""),
		GoogleCallbackURL:  get("GOOGLE_CALLBACK_URL", ""),
		GithubClientID:     get("GITHUB_CLIENT_ID", ""),
		GithubClientSecret: get("GITHUB_CLIENT_SECRET", ""),
		GithubCallbackURL:  get("GITHUB_CALLBACK_URL", ""),

		AdminEmail:    get("ADMIN_EMAIL", ""),
		AdminPassword: get("ADMIN_PASSWORD", ""),

		DeepseekAPIKey:         get("DEEPSEEK_API_KEY", ""),
		DeepseekBaseURL:        get("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
		DeepseekGeneratorModel: get("DEEPSEEK_GENERATOR_MODEL", "deepseek-v4-pro"),
		DeepseekPromptModel:    get("DEEPSEEK_PROMPT_MODEL", "deepseek-v4-flash"),

		AutoGenerateCron: get("AUTO_GENERATE_CRON", ""),

		PromptMaxInputChars: getInt("PROMPT_CHAT_MAX_INPUT_CHARS", 2000),
		PromptRateWindowMs:  getInt("PROMPT_CHAT_RATE_WINDOW_MS", 4000),
		PromptRateMaxEvents: getInt("PROMPT_CHAT_RATE_MAX_EVENTS", 12),

		CapacityPct:          getFloat("CAPACITY_PCT", 80),
		PlatformReserveRAMMB: getInt("PLATFORM_RESERVE_RAM_MB", 6144),
		PlatformReserveCPU:   getFloat("PLATFORM_RESERVE_CPU", 2),
		CPUOvercommit:        getFloat("CPU_OVERCOMMIT", 2.5),
		MaxConcurrentBuilds:  getInt("MAX_CONCURRENT_BUILDS", 2),
		LabIdleMinutes:       getInt("LAB_IDLE_MINUTES", 20),
		VPNDownGraceMinutes:  getInt("VPN_DOWN_GRACE_MINUTES", 5),
		SharedEmptyGraceSecs: getInt("SHARED_EMPTY_GRACE_SECONDS", 120),

		LabExtendMinutes:       getInt("LAB_EXTEND_MINUTES", 15),
		LabExtendActiveMinutes: getInt("LAB_EXTEND_ACTIVE_MINUTES", 5),
		LabMaxExtendFactor:     getFloat("LAB_MAX_EXTEND_FACTOR", 3),
		LabMaxTotalMinutes:     getInt("LAB_MAX_TOTAL_MINUTES", 240),

		CommunityMinPoints:     getInt("COMMUNITY_UPLOAD_MIN_POINTS", 300),
		CommunityMinSolved:     getInt("COMMUNITY_UPLOAD_MIN_SOLVED", 3),
		CommunityMaxInProgress: getInt("COMMUNITY_UPLOAD_MAX_IN_PROGRESS", 1),
		CommunityMaxPerDay:     getInt("COMMUNITY_UPLOAD_MAX_PER_DAY", 5),
		CommunityMaxPoints:     getInt("COMMUNITY_UPLOAD_MAX_POINTS", 500),
		CommunityMaxUploaded:   getInt("COMMUNITY_UPLOAD_MAX_UPLOADED", 5),
	}
	// Logto stamps `iss` with its public ENDPOINT; the JWKS is fetched over
	// the internal address (with the public Host header, see package oidc).
	if cfg.LogtoIssuer == "" {
		cfg.LogtoIssuer = "http://" + cfg.LogtoPublicHost + "/oidc"
	}
	if cfg.LogtoJWKSURI == "" {
		cfg.LogtoJWKSURI = strings.TrimRight(cfg.LogtoEndpoint, "/") + "/oidc/jwks"
	}
	return cfg
}

func getFloat(key string, def float64) float64 {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			return f
		}
	}
	return def
}
