package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"ctf-platform/backend/internal/config"
	"ctf-platform/backend/internal/db"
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
	if err := database.SelectContext(ctx, &tpls, `SELECT name, docker_context, delivery_mode, artifact_prefix, is_active
		FROM lab_templates`); err != nil {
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
	fmt.Printf("\n%d templates, %d labs in the object store, %d download prefixes, %d cache directories: %d orphans\n",
		len(tpls), len(names), len(keys), cacheDirs, len(problems))
	if len(problems) > 0 {
		return fmt.Errorf("%d orphans", len(problems))
	}
	return nil
}
