// Package testutil provides a throw-away PostgreSQL connection for integration tests.
// Set TEST_DATABASE_URL (default postgres://ctf_user@localhost:55432/ctf_test?sslmode=disable);
// tests are skipped when the database is unreachable.
package testutil

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/db"
)

func DB(t *testing.T) *sqlx.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		dsn = "postgres://ctf_user@localhost:55432/ctf_test?sslmode=disable&timezone=UTC"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, err := sqlx.ConnectContext(ctx, "pgx", dsn)
	if err != nil {
		t.Skipf("test database unavailable (%v); set TEST_DATABASE_URL", err)
	}
	if err := db.Migrate(context.Background(), conn); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

// User inserts a user and returns its id.
func User(t *testing.T, conn *sqlx.DB, role string, active bool, credits int) string {
	t.Helper()
	var id string
	err := conn.Get(&id, `INSERT INTO users (email, role, is_active, box_credits, logto_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
		fmt.Sprintf("%s@test.io", uuid.NewString()), role, active, credits, uuid.NewString())
	if err != nil {
		t.Fatal(err)
	}
	return id
}

// Template inserts an active lab template and returns its id.
func Template(t *testing.T, conn *sqlx.DB, difficulty string, maxMinutes int) string {
	t.Helper()
	var id string
	err := conn.Get(&id, `INSERT INTO lab_templates (name, docker_image, difficulty, max_time_minutes) VALUES ($1,$2,$3,$4) RETURNING id`,
		"tpl-"+uuid.NewString()[:8], "img-"+uuid.NewString()[:8], difficulty, maxMinutes)
	if err != nil {
		t.Fatal(err)
	}
	return id
}
