// CTF Platform API
//
//	@title			CTF Platform API
//	@version		1.0
//	@description	API de la plataforma CTF: autenticación, laboratorios, flags, KotH, eventos, comunidad, ranking, generador de retos con IA, VPN y administración. Todas las rutas llevan el prefijo /api. Las rutas protegidas requieren un JWT (botón Authorize: "Bearer <token>").
//	@BasePath		/api
//
//	@securityDefinitions.apikey	BearerAuth
//	@in							header
//	@name						Authorization
//	@description				JWT en formato "Bearer <token>"
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	httpSwagger "github.com/swaggo/http-swagger/v2"
	"github.com/swaggo/swag"

	"ctf-platform/backend/internal/accessreports"
	"ctf-platform/backend/internal/admin"
	"ctf-platform/backend/internal/audit"
	"ctf-platform/backend/internal/auth"
	"ctf-platform/backend/internal/bitacora"
	"ctf-platform/backend/internal/community"
	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/cosmetics"
	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/events"
	"ctf-platform/backend/internal/flags"
	"ctf-platform/backend/internal/generator"
	"ctf-platform/backend/internal/koth"
	"ctf-platform/backend/internal/labs"
	"ctf-platform/backend/internal/labstore"
	"ctf-platform/backend/internal/llm"
	"ctf-platform/backend/internal/logto"
	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/news"
	"ctf-platform/backend/internal/oidc"
	"ctf-platform/backend/internal/payments"
	"ctf-platform/backend/internal/promptinj"
	"ctf-platform/backend/internal/ranking"
	"ctf-platform/backend/internal/review"
	"ctf-platform/backend/internal/scanner"
	"ctf-platform/backend/internal/storage"
	"ctf-platform/backend/internal/surveys"
	"ctf-platform/backend/internal/tickets"
	"ctf-platform/backend/internal/vpn"
	"ctf-platform/backend/internal/ws"

	_ "ctf-platform/backend/docs"
)

func main() {
	time.Local = time.UTC // timestamptz values render in UTC, like the Node service
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg := config.Load()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Maintenance subcommands (publish-labs, check-orphans) need no HTTP server.
	if ok, err := subcommand(ctx, cfg, os.Args[1:]); ok {
		return err
	}

	// ----- infrastructure -----
	database, err := db.Open(ctx, cfg)
	if err != nil {
		return err
	}
	defer database.Close()

	if err := cosmetics.ValidateOdds(); err != nil {
		return fmt.Errorf("chest odds: %w", err)
	}
	// The reward catalog is written idempotently on every start (it never overrides is_active).
	if err := cosmetics.SeedCatalog(ctx, database); err != nil {
		return err
	}

	dk, err := docker.New(cfg.DockerHost)
	if err != nil {
		return err
	}
	vpnSvc := vpn.New(dk.Client(), cfg.PKIPath, cfg.VPNServerURL).WithAlt(cfg.VPNServerURLAlt, cfg.VPNAltPort).WithNodeCRLDirs(cfg.VPNNodePKIDirs)
	// Deja la CRL actual en los volúmenes de los nodos al arrancar (recrea volúmenes vacíos o desfasados).
	if err := vpnSvc.PublishCRL(); err != nil {
		slog.Error("could not publish the CRL to the VPN nodes", "err", err)
	}
	logtoSvc := logto.New(cfg)
	minio, err := storage.New(cfg)
	if err != nil {
		return err
	}
	if err := minio.EnsureBucket(ctx); err != nil {
		slog.Warn("MinIO bucket check failed (artifact challenges unavailable until MinIO is up)", "err", err)
	}
	llmClient, err := llm.New(cfg)
	if err != nil {
		return err
	}

	// ----- services -----
	verifier := oidc.New(oidc.Config{
		Issuer: cfg.LogtoIssuer, Audience: cfg.LogtoAPIResource,
		JWKSURI: cfg.LogtoJWKSURI, Host: cfg.LogtoPublicHost,
	})
	if cfg.LogtoAPIResource == "" {
		slog.Error("LOGTO_API_RESOURCE is not set: every authenticated request will be rejected")
	}
	authSvc := auth.NewService(database, vpnSvc, verifier, logtoSvc)
	vpnSvc.WithOrphanCheck(authSvc.CertOrphaned)
	bitacoraSvc := bitacora.NewService(database)
	flagsSvc := flags.NewService(database, bitacoraSvc)
	// Challenge files: MinIO is the source of truth, LABS_PATH (labs_data volume) a cache.
	labStore := labstore.New(minio, cfg.LabsPath, storage.IsNotFound)
	labsSvc := labs.NewService(database, dk, vpnSvc, minio, cfg)
	labsSvc.SetLabFiles(labStore)
	// Phase 8H: no flag for a challenge the skill tree keeps locked for the user.
	flagsSvc.SetLockCheck(labsSvc.Locked)
	// A correct first flag closes the user's lab on that challenge (in the background), so they can open the next.
	flagsSvc.SetLabRelease(labsSvc.ReleaseSolved)
	eventsSvc := events.NewService(database)
	flagsSvc.SetSolveHook(eventsSvc.RecordSolve)
	reviewSvc := review.NewService(database, cfg, labsSvc, flagsSvc, minio, labStore)
	// Cosmetics: the Creador badge is worn only while the player has the status (the milestone that opens
	// challenge uploads), read from the same eligibility the upload form uses.
	cosmeticsSvc := cosmetics.NewService(database, func(ctx context.Context, userID, role string) (bool, error) {
		e, err := reviewSvc.Eligibility(ctx, userID, role)
		if err != nil || e.Admin {
			return false, err
		}
		return e.Points >= e.MinPoints || e.Solved >= e.MinSolved, nil
	})
	adminSvc := admin.NewService(database, cfg, labsSvc, flagsSvc, vpnSvc, labStore)
	adminSvc.SetIdentity(logtoSvc)
	accessReportsH := accessreports.NewHandler(accessreports.NewService(database))
	surveysH := surveys.NewHandler(surveys.NewService(database))
	kothSvc := koth.NewService(database)
	newsSvc := news.NewService()
	cveSvc := generator.NewCveService()
	genSvc := generator.NewService(database, llmClient, cveSvc, cfg, labStore)
	progressSvc := promptinj.NewService(database)
	scan := scanner.New(database, cfg.LabsPath)

	if err := auth.BootstrapAdmin(ctx, database, cfg, logtoSvc); err != nil {
		slog.Error("admin bootstrap failed", "err", err)
	}
	// Rebuild the lab cache from MinIO before the scanner reads it. The scanner deactivates every repo
	// template whose directory is missing, so it does not run on an empty cache (fresh volume with
	// MinIO down or not yet published): that would switch every lab off.
	st, err := labStore.SyncAll(ctx)
	if err != nil {
		slog.Error("lab files not synchronised from MinIO (run scripts/publish-labs.sh on a new installation)", "err", err)
	} else {
		slog.Info("lab files synchronised from MinIO", "labs", st.Labs, "written", st.Written,
			"unchanged", st.Unchanged, "removed", st.Removed, "failed", len(st.Failed))
	}
	if local := labStore.LocalLabs(); len(local) == 0 {
		slog.Error("no lab in " + cfg.LabsPath + ": lab scan skipped (run scripts/publish-labs.sh and restart the backend)")
	} else if err := scan.Sync(ctx); err != nil {
		slog.Error("lab scan failed", "err", err)
	}

	// ----- HTTP -----
	required := authSvc.Required
	// staffOnly: moderador + admin (the administration module). adminOnly: admin alone (access reports).
	staffOnly := auth.Role(models.RoleModerador, models.RoleAdmin)
	adminOnly := auth.Role(models.RoleAdmin)

	root := chi.NewRouter()
	root.Use(middleware.RequestID, middleware.RealIP, middleware.Recoverer, requestLogger, securityHeaders)

	wsServer := ws.NewServer(cfg, database, authSvc, llmClient, progressSvc)
	defer wsServer.Close()
	root.Handle("/socket.io/*", wsServer.Handler())
	root.Handle("/socket.io", wsServer.Handler())

	root.Route("/api", func(r chi.Router) {
		r.Use(audit.Middleware(database))
		r.Use(cors.Handler(cors.Options{
			AllowOriginFunc: func(_ *http.Request, origin string) bool {
				if len(cfg.CORSOrigins) == 0 {
					return true
				}
				for _, o := range cfg.CORSOrigins {
					if o == origin {
						return true
					}
				}
				return false
			},
			AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
			AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
			AllowCredentials: true,
			MaxAge:           300,
		}))
		// API docs expose every route and schema: development only.
		if cfg.Env != "production" {
			r.Get("/docs-json", func(w http.ResponseWriter, req *http.Request) {
				doc, err := swag.ReadDoc()
				if err != nil {
					http.Error(w, err.Error(), http.StatusInternalServerError)
					return
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(doc))
			})
			r.Get("/docs", func(w http.ResponseWriter, req *http.Request) {
				http.Redirect(w, req, "/api/docs/index.html", http.StatusFound)
			})
			r.Get("/docs/*", httpSwagger.Handler(httpSwagger.URL("/api/docs-json"), httpSwagger.PersistAuthorization(true)))
		}

		// Quick access with Google / GitHub (phase 13A): only the providers with credentials are offered.
		socialSvc := auth.NewSocial(authSvc, database, logtoSvc, auth.SocialProviders(cfg), cfg.LogtoM2MAppSecret)
		recoverySvc := auth.NewRecovery(authSvc, database, logtoSvc, cfg.LogtoM2MAppSecret)
		r.Route("/auth", auth.NewHandler(authSvc, logtoSvc).WithSocial(socialSvc).WithRecovery(recoverySvc).Mount(accessReportsH.PublicRoutes).Routes)
		r.Route("/labs", func(lr chi.Router) {
			labs.NewHandler(labsSvc, required).Routes(lr)
			// Community uploads (Phase 8D); in review, which already imports labs.
			lr.Route("/community", review.NewCommunityHandler(reviewSvc, labsSvc, required).Routes)
		})
		r.Route("/flags", flags.NewHandler(flagsSvc, required).Routes)
		r.Route("/ranking", ranking.NewHandler(database).Routes)
		r.Route("/cosmetics", cosmetics.NewHandler(cosmeticsSvc, required).Routes)
		r.Route("/bitacora", func(br chi.Router) {
			br.Use(required)
			bitacora.NewHandler(bitacoraSvc).Routes(br)
		})
		r.Route("/koth", koth.NewHandler(kothSvc, required, staffOnly).Routes)
		r.Route("/forum", community.NewHandler(community.NewService(database), required).Routes)
		r.Route("/news", news.NewHandler(newsSvc, required, staffOnly).Routes)
		r.Route("/events", events.NewHandler(database, required, staffOnly).Routes)
		ticketsH := tickets.NewHandler(tickets.NewService(database), required)
		r.Route("/tickets", ticketsH.Routes)
		r.Route("/surveys", func(sr chi.Router) {
			sr.Use(required)
			surveysH.PlayerRoutes(sr)
		})
		r.Route("/payments/mock", payments.NewHandler(database, required).Routes)
		r.Route("/vpn", vpn.NewHandler(vpnSvc, required).Routes)
		r.Route("/admin", func(ar chi.Router) {
			ar.Use(required, staffOnly)
			admin.NewHandler(adminSvc, labsSvc, reviewSvc).Routes(ar)
			ar.Route("/tickets", ticketsH.AdminRoutes)
			// Login-problem reports: top-level admin only (a moderador gets 403), on top of the staff guard above.
			ar.With(adminOnly).Route("/access-reports", accessReportsH.AdminRoutes)
			// Satisfaction surveys (Phase 14): same top-level guard as the access reports.
			ar.With(adminOnly).Route("/surveys", surveysH.AdminRoutes)
			ar.Route("/generate", generator.NewHandler(genSvc, cveSvc, llmClient).Routes)
		})
	})

	srv := &http.Server{
		Addr: ":" + cfg.Port, Handler: root,
		ReadHeaderTimeout: 15 * time.Second,
	}

	// ----- background jobs -----
	labsSvc.Reconcile(ctx)
	go labsSvc.RunExpirer(ctx)
	go labsSvc.RunACLSync(ctx)
	go vpnSvc.RunCRLRenewal(ctx)
	go labsSvc.RunCapacitySampler(ctx)
	go kothSvc.Run(ctx)
	go eventsSvc.Run(ctx)
	go newsSvc.Run(ctx)
	if c, err := genSvc.ScheduleAuto(cfg.AutoGenerateCron); err != nil {
		slog.Error("invalid AUTO_GENERATE_CRON", "err", err)
	} else if c != nil {
		defer c.Stop()
	}

	errCh := make(chan error, 1)
	go func() {
		slog.Info("CTF API listening", "addr", srv.Addr, "docs", "/api/docs")
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()
	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return srv.Shutdown(shutdown)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "SAMEORIGIN")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Strict-Transport-Security", "max-age=15552000; includeSubDomains")
		h.Set("X-DNS-Prefetch-Control", "off")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

func requestLogger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		slog.Info("http", "method", r.Method, "path", r.URL.Path, "status", ww.Status(), "ms", time.Since(start).Milliseconds())
	})
}
