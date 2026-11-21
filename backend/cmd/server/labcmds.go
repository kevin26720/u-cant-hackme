package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/db"
	"ctf-platform/backend/internal/docker"
	"ctf-platform/backend/internal/labstore"
	"ctf-platform/backend/internal/storage"
)

// subcommand runs `server <name> ...` maintenance commands. ok=false: not a subcommand.
func subcommand(ctx context.Context, cfg *config.Config, args []string) (ok bool, err error) {
	if len(args) == 0 {
		return false, nil
	}
	switch args[0] {
	case "publish-labs":
		return true, publishLabs(ctx, cfg, args[1:])
	case "check-orphans":
		return true, checkOrphans(ctx, cfg)
	case "lab-images":
		return true, labImages(ctx, cfg)
	}
	return false, nil
}

func newLabStore(cfg *config.Config) (*labstore.Store, *storage.Minio, error) {
	m, err := storage.New(cfg)
	if err != nil {
		return nil, nil, err
	}
	return labstore.New(m, cfg.LabsPath, storage.IsNotFound), m, nil
}

// publishLabs: `server publish-labs <dir> [lab ...]` publishes every lab directory under dir (or only
// the ones named) to the object store. Idempotent: an unchanged lab is not uploaded again. Skips
// files, names starting with "_" or "." (labs/_template) and directories without a Dockerfile.
func publishLabs(ctx context.Context, cfg *config.Config, args []string) error {
	if len(args) == 0 {
		return fmt.Errorf("usage: server publish-labs <dir> [lab ...]")
	}
	src, only := args[0], map[string]bool{}
	for _, a := range args[1:] {
		only[a] = true
	}
	store, m, err := newLabStore(cfg)
	if err != nil {
		return err
	}
	if err := m.EnsureBucket(ctx); err != nil {
		return err
	}
	entries, err := os.ReadDir(src)
	if err != nil {
		return err
	}
	deleted := deletedContexts(ctx, cfg)
	var published, unchanged, failed int
	for _, e := range entries {
		name := e.Name()
		if !e.IsDir() || strings.HasPrefix(name, "_") || strings.HasPrefix(name, ".") {
			continue
		}
		if len(only) > 0 && !only[name] {
			continue
		}
		delete(only, name)
		dir := filepath.Join(src, name)
		if _, err := os.Stat(filepath.Join(dir, "Dockerfile")); err != nil {
			fmt.Printf("skip      %s (no Dockerfile)\n", name)
			continue
		}
		if !labstore.ValidContext(name) {
			fmt.Printf("FAIL      %s (not a valid lab name)\n", name)
			failed++
			continue
		}
		if deleted[name] {
			// An admin deleted it (DELETE /admin/templates/{id}): publishing would bring its files back.
			fmt.Printf("skip      %s (template deleted by an admin; remove the folder from labs/)\n", name)
			continue
		}
		man, changed, err := store.PublishDir(ctx, name, dir, true)
		switch {
		case err != nil:
			fmt.Printf("FAIL      %s: %v\n", name, err)
			failed++
		case changed:
			fmt.Printf("published %s tag=%s entries=%d\n", name, man.Tag, len(man.Entries))
			published++
		default:
			fmt.Printf("unchanged %s tag=%s\n", name, man.Tag)
			unchanged++
		}
	}
	for name := range only {
		fmt.Printf("FAIL      %s (not found under %s)\n", name, src)
		failed++
	}
	fmt.Printf("\n%d published, %d unchanged, %d failed\n", published, unchanged, failed)
	if failed > 0 {
		return fmt.Errorf("%d labs failed", failed)
	}
	return nil
}

// deletedContexts returns the lab directories whose template an admin deleted (Phase 8C). The database
// is optional here: publish-labs also runs on a new installation before Postgres is up, and then every
// lab is published (check-orphans reports any deleted lab that came back).
func deletedContexts(ctx context.Context, cfg *config.Config) map[string]bool {
	out := map[string]bool{}
	dctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	database, err := db.Open(dctx, cfg)
	if err != nil {
		fmt.Printf("warning: database unreachable, deleted templates are not skipped: %v\n", err)
		return out
	}
	defer database.Close()
	var names []string
	if err := database.SelectContext(ctx, &names, `SELECT DISTINCT docker_context FROM lab_templates t
		WHERE deleted_at IS NOT NULL AND docker_context IS NOT NULL AND docker_context <> ''
		AND NOT EXISTS (SELECT 1 FROM lab_templates l WHERE l.deleted_at IS NULL AND l.docker_context = t.docker_context)`); err != nil {
		fmt.Printf("warning: deleted templates are not skipped: %v\n", err)
		return out
	}
	for _, n := range names {
		out[n] = true
	}
	return out
}

// checkOrphans: `server check-orphans` lists challenge files and templates that do not match:
// active templates whose files are missing from the object store, objects with no template, and
// cache directories with no template. Exit status 1 when anything is found.
func checkOrphans(ctx context.Context, cfg *config.Config) error {
	database, err := db.Open(ctx, cfg)
	if err != nil {
		return err
	}
	defer database.Close()
	store, m, err := newLabStore(cfg)
	if err != nil {
		return err
	}
	type tpl struct {
		Name           string  `db:"name"`
		DockerContext  *string `db:"docker_context"`
		DeliveryMode   string  `db:"delivery_mode"`
		ArtifactPrefix *string `db:"artifact_prefix"`
		IsActive       bool    `db:"is_active"`
	}
	var tpls []tpl
	// Deleted templates are left out: their files were removed on purpose, so any file still there
	// (e.g. republished from the checkout) is reported as files-without-template.
	if err := database.SelectContext(ctx, &tpls, `SELECT name, docker_context, delivery_mode, artifact_prefix, is_active
		FROM lab_templates WHERE deleted_at IS NULL`); err != nil {
		return err
	}
	var deleted int
	if err := database.GetContext(ctx, &deleted, `SELECT count(*) FROM lab_templates WHERE deleted_at IS NOT NULL`); err != nil {
		return err
	}
	contexts, prefixes := map[string]bool{}, map[string]bool{}
	var problems []string
	for _, t := range tpls {
		if t.DockerContext != nil && *t.DockerContext != "" {
			contexts[*t.DockerContext] = true
			if t.IsActive && t.DeliveryMode != "download" {
				ok, err := store.Exists(ctx, *t.DockerContext)
				if err != nil {
					return err
				}
				if !ok {
					problems = append(problems, fmt.Sprintf("template-without-files  %s (labs/%s/)", t.Name, *t.DockerContext))
				}
			}
		}
		if t.ArtifactPrefix != nil && *t.ArtifactPrefix != "" {
			p := strings.TrimSuffix(*t.ArtifactPrefix, "/")
			prefixes[p] = true
			if t.IsActive {
				keys, err := m.List(ctx, p+"/", true)
				if err != nil {
					return err
				}
				if len(keys) == 0 {
					problems = append(problems, fmt.Sprintf("template-without-files  %s (%s/)", t.Name, p))
				}
			}
		}
	}
	names, err := store.Names(ctx)
	if err != nil {
		return err
	}
	for _, n := range names {
		if !contexts[n] {
			problems = append(problems, fmt.Sprintf("files-without-template  labs/%s/", n))
		}
	}
	keys, err := m.List(ctx, "challenges/", false)
	if err != nil {
		return err
	}
	for _, k := range keys {
		p := strings.TrimSuffix(k, "/")
		if strings.HasSuffix(k, "/") && !prefixes[p] {
			problems = append(problems, fmt.Sprintf("files-without-template  %s/", p))
		}
	}
	entries, _ := os.ReadDir(cfg.LabsPath)
	cacheDirs := 0
	for _, e := range entries {
		if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		cacheDirs++
		if !contexts[e.Name()] {
			problems = append(problems, fmt.Sprintf("cache-without-template  %s/%s", cfg.LabsPath, e.Name()))
		}
	}
	sort.Strings(problems)
	for _, p := range problems {
		fmt.Println(p)
	}
	fmt.Printf("\n%d templates (+%d deleted), %d labs in the object store, %d download prefixes, %d cache directories: %d orphans\n",
		len(tpls), deleted, len(names), len(keys), cacheDirs, len(problems))
	if len(problems) > 0 {
		return fmt.Errorf("%d orphans", len(problems))
	}
	return nil
}

// labImages: `server lab-images` prints, for every live container template whose files are in LABS_PATH,
// the exact image a start would use now: ctf-lab-<docker_image>:<docker.ContextTag of its folder> (the
// name built by labs.StartLab). Lets an operator inspect the images players run, e.g. to check that no
// SOLUTION.md / HINTS.json is inside (scripts/infra-tests/check-guides-in-images.sh, Phase 8G).
func labImages(ctx context.Context, cfg *config.Config) error {
	database, err := db.Open(ctx, cfg)
	if err != nil {
		return err
	}
	defer database.Close()
	var tpls []struct {
		Image   string `db:"docker_image"`
		Context string `db:"docker_context"`
	}
	if err := database.SelectContext(ctx, &tpls, `SELECT docker_image, docker_context FROM lab_templates
		WHERE deleted_at IS NULL AND delivery_mode = 'container' AND COALESCE(docker_context, '') <> ''
		ORDER BY docker_image`); err != nil {
		return err
	}
	for _, t := range tpls {
		dir := filepath.Join(cfg.LabsPath, t.Context)
		if _, err := os.Stat(filepath.Join(dir, "Dockerfile")); err != nil {
			fmt.Printf("missing   %s (no files in %s)\n", t.Image, dir)
			continue
		}
		tag, err := docker.ContextTag(dir)
		if err != nil {
			return err
		}
		fmt.Printf("image     ctf-lab-%s:%s\n", t.Image, tag)
	}
	return nil
}
