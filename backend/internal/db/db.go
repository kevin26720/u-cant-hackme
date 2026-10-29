// Package db opens the PostgreSQL pool and applies the idempotent schema.
package db

import (
	"context"
	"database/sql"
	"database/sql/driver"
	_ "embed"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/config"
)

//go:embed schema.sql
var schemaSQL string

// Open connects to Postgres (retrying while the container boots) and migrates.
func Open(ctx context.Context, cfg *config.Config) (*sqlx.DB, error) {
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%s/%s?sslmode=disable&timezone=UTC",
		url.QueryEscape(cfg.DBUser), url.QueryEscape(cfg.DBPassword), cfg.DBHost, cfg.DBPort, cfg.DBName)
	var (
		conn *sqlx.DB
		err  error
	)
	for attempt := 0; attempt < 30; attempt++ {
		conn, err = sqlx.ConnectContext(ctx, "pgx", dsn)
		if err == nil {
			break
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
	if err != nil {
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	conn.SetMaxOpenConns(20)
	conn.SetMaxIdleConns(5)
	conn.SetConnMaxLifetime(30 * time.Minute)
	if err := Migrate(ctx, conn); err != nil {
		return nil, err
	}
	return conn, nil
}

// Migrate applies the idempotent schema.
func Migrate(ctx context.Context, conn *sqlx.DB) error {
	if _, err := conn.ExecContext(ctx, schemaSQL); err != nil {
		return fmt.Errorf("apply schema: %w", err)
	}
	return nil
}

// StringList maps TypeORM's "simple-array" (comma separated text) to []string.
// NULL scans to nil; nil/empty is written as NULL / "" respectively.
type StringList []string

func (l *StringList) Scan(src any) error {
	var s string
	switch v := src.(type) {
	case nil:
		*l = nil
		return nil
	case string:
		s = v
	case []byte:
		s = string(v)
	default:
		return fmt.Errorf("StringList: unsupported type %T", src)
	}
	if s == "" {
		*l = StringList{}
		return nil
	}
	*l = StringList(strings.Split(s, ","))
	return nil
}

func (l StringList) Value() (driver.Value, error) {
	if l == nil {
		return nil, nil
	}
	return strings.Join(l, ","), nil
}

func (l StringList) MarshalJSON() ([]byte, error) {
	if l == nil {
		return []byte("null"), nil
	}
	return json.Marshal([]string(l))
}

func (l *StringList) UnmarshalJSON(b []byte) error {
	var s []string
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	*l = StringList(s)
	return nil
}

// JSONText maps TypeORM's "simple-json" (JSON stored in a text column) and
// jsonb columns to an arbitrary JSON value.
type JSONText struct {
	Raw json.RawMessage `swaggertype:"object"`
}

func (j *JSONText) Scan(src any) error {
	switch v := src.(type) {
	case nil:
		j.Raw = nil
	case string:
		j.Raw = json.RawMessage(v)
	case []byte:
		j.Raw = append(json.RawMessage(nil), v...)
	default:
		return fmt.Errorf("JSONText: unsupported type %T", src)
	}
	return nil
}

func (j JSONText) Value() (driver.Value, error) {
	if len(j.Raw) == 0 {
		return nil, nil
	}
	return string(j.Raw), nil
}

func (j JSONText) MarshalJSON() ([]byte, error) {
	if len(j.Raw) == 0 {
		return []byte("null"), nil
	}
	return j.Raw, nil
}

func (j *JSONText) UnmarshalJSON(b []byte) error {
	j.Raw = append(json.RawMessage(nil), b...)
	return nil
}

// NewJSON builds a JSONText from any value.
func NewJSON(v any) JSONText {
	b, err := json.Marshal(v)
	if err != nil {
		return JSONText{}
	}
	return JSONText{Raw: b}
}

var _ sql.Scanner = (*StringList)(nil)
