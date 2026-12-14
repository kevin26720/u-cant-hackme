// Package httpx holds HTTP helpers shared by every handler: error type,
// JSON encode/decode with validation, and the authenticated-user context.
package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"reflect"
	"strings"
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/jackc/pgx/v5/pgconn"
)

// Error is an HTTP-aware error, rendered in the same shape the Nest filter used:
// {statusCode, message, error, timestamp}.
type Error struct {
	Status  int
	Message any // string or []string
}

func (e *Error) Error() string { return fmt.Sprint(e.Message) }

func newErr(status int, msg string) *Error { return &Error{Status: status, Message: msg} }

func BadRequest(msg string) *Error   { return newErr(http.StatusBadRequest, msg) }
func Unauthorized(msg string) *Error { return newErr(http.StatusUnauthorized, msg) }
func Forbidden(msg string) *Error    { return newErr(http.StatusForbidden, msg) }
func NotFound(msg string) *Error     { return newErr(http.StatusNotFound, msg) }
func Conflict(msg string) *Error     { return newErr(http.StatusConflict, msg) }
func Internal(msg string) *Error     { return newErr(http.StatusInternalServerError, msg) }
func Timeout(msg string) *Error      { return newErr(http.StatusRequestTimeout, msg) }
func TooManyRequests(msg string) *Error {
	return newErr(http.StatusTooManyRequests, msg)
}
func ServiceUnavailable(msg string) *Error {
	return newErr(http.StatusServiceUnavailable, msg)
}
func PreconditionFailed(msg string) *Error {
	return newErr(http.StatusPreconditionFailed, msg)
}

func statusText(status int) string {
	return http.StatusText(status)
}

// ErrorBody documents the JSON error envelope (used by Swagger annotations).
type ErrorBody struct {
	StatusCode int    `json:"statusCode" example:"400"`
	Message    any    `json:"message" swaggertype:"string" example:"Bad Request"`
	Error      string `json:"error" example:"Bad Request"`
	Timestamp  string `json:"timestamp" example:"2026-01-01T00:00:00.000Z"`
}

// Handler is a handler that may return an error.
type Handler func(w http.ResponseWriter, r *http.Request) error

// H adapts a Handler to http.HandlerFunc and renders returned errors.
func H(fn Handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := fn(w, r); err != nil {
			WriteError(w, err)
		}
	}
}

func WriteError(w http.ResponseWriter, err error) {
	var he *Error
	if !errors.As(err, &he) {
		if isBadInputDBError(err) {
			// A malformed id/number/text in the request (e.g. a non-UUID path
			// segment, a NUL byte) is the caller's mistake, not a server fault.
			he = BadRequest("Invalid parameter")
		} else {
			slog.Error("unhandled error", "err", err)
			he = Internal("Internal server error")
		}
	}
	body := map[string]any{
		"statusCode": he.Status,
		"message":    he.Message,
		"error":      statusText(he.Status),
		"timestamp":  time.Now().UTC().Format(time.RFC3339Nano),
	}
	JSON(w, he.Status, body)
}

// JSON writes v as JSON with the given status.
func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v == nil {
		_, _ = w.Write([]byte("null\n"))
		return
	}
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Error("encode response", "err", err)
	}
}

// OK writes 200 JSON.
func OK(w http.ResponseWriter, v any) error {
	JSON(w, http.StatusOK, v)
	return nil
}

// Created writes 201 JSON (Nest's default for POST).
func Created(w http.ResponseWriter, v any) error {
	JSON(w, http.StatusCreated, v)
	return nil
}

var validate = func() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	v.RegisterTagNameFunc(func(f reflect.StructField) string {
		name := strings.SplitN(f.Tag.Get("json"), ",", 2)[0]
		if name == "-" || name == "" {
			return f.Name
		}
		return name
	})
	return v
}()

// Decode parses the JSON body into dst, rejecting unknown fields (like Nest's
// forbidNonWhitelisted) and running struct validation.
func Decode(r *http.Request, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 10<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return &Error{Status: http.StatusBadRequest, Message: []string{"request body is required"}}
		}
		msg := err.Error()
		if strings.HasPrefix(msg, "json: unknown field") {
			name := strings.Trim(strings.TrimPrefix(msg, "json: unknown field "), `"`)
			return &Error{Status: http.StatusBadRequest, Message: []string{fmt.Sprintf("property %s should not exist", name)}}
		}
		return &Error{Status: http.StatusBadRequest, Message: []string{"invalid JSON body: " + msg}}
	}
	return Validate(dst)
}

// DecodeLoose parses JSON without rejecting unknown fields and without
// struct validation (for endpoints that never had a validated DTO).
func DecodeLoose(r *http.Request, dst any) error {
	if err := json.NewDecoder(io.LimitReader(r.Body, 10<<20)).Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		return &Error{Status: http.StatusBadRequest, Message: []string{"invalid JSON body: " + err.Error()}}
	}
	return nil
}

// Validate runs struct validation and converts failures into a 400.
func Validate(v any) error {
	if err := validate.Struct(v); err != nil {
		var verrs validator.ValidationErrors
		if errors.As(err, &verrs) {
			msgs := make([]string, 0, len(verrs))
			for _, fe := range verrs {
				msgs = append(msgs, describe(fe))
			}
			return &Error{Status: http.StatusBadRequest, Message: msgs}
		}
		return BadRequest(err.Error())
	}
	return nil
}

func describe(fe validator.FieldError) string {
	name := fe.Field()
	switch fe.Tag() {
	case "required":
		return name + " should not be empty"
	case "email":
		return name + " must be an email"
	case "min":
		return fmt.Sprintf("%s must be longer than or equal to %s characters (or at least %s)", name, fe.Param(), fe.Param())
	case "max":
		return fmt.Sprintf("%s must be shorter than or equal to %s characters (or at most %s)", name, fe.Param(), fe.Param())
	case "oneof":
		return fmt.Sprintf("%s must be one of the following values: %s", name, strings.ReplaceAll(fe.Param(), " ", ", "))
	case "uuid":
		return name + " must be a UUID"
	default:
		return fmt.Sprintf("%s failed validation '%s'", name, fe.Tag())
	}
}

// ----- authenticated user -----

type ctxKey int

const userKey ctxKey = 1

// User is the identity attached to a request after JWT validation.
type User struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Role  string `json:"role"`
}

func WithUser(ctx context.Context, u User) context.Context {
	return context.WithValue(ctx, userKey, u)
}

// UserFrom returns the authenticated user, if any.
func UserFrom(ctx context.Context) (User, bool) {
	u, ok := ctx.Value(userKey).(User)
	return u, ok
}

// MustUser returns the authenticated user or a 401 error.
func MustUser(r *http.Request) (User, error) {
	u, ok := UserFrom(r.Context())
	if !ok {
		return User{}, Unauthorized("Unauthorized")
	}
	return u, nil
}

// isBadInputDBError reports PostgreSQL "bad value from the client" errors:
// invalid text representation (22P02, e.g. a malformed UUID), character not in
// repertoire (22021, e.g. a NUL byte), and out-of-range or bad datetime values.
func isBadInputDBError(err error) bool {
	var pg *pgconn.PgError
	if !errors.As(err, &pg) {
		return false
	}
	switch pg.Code {
	case "22P02", "22021", "22003", "22007", "22008":
		return true
	}
	return false
}
