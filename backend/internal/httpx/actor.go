package httpx

import (
	"context"
	"sync"
)

type slotKey struct{}

// ActorSlot lets an outer middleware (the audit trail) learn who made a request: the authentication
// middleware runs deeper in the chain, on a derived context, and reports the user here.
type ActorSlot struct {
	mu   sync.Mutex
	user *User
}

// WithActorSlot returns a context carrying an empty slot, and the slot.
func WithActorSlot(ctx context.Context) (context.Context, *ActorSlot) {
	s := &ActorSlot{}
	return context.WithValue(ctx, slotKey{}, s), s
}

// ReportActor tells the slot (when there is one) who the authenticated user is.
func ReportActor(ctx context.Context, u User) {
	if s, ok := ctx.Value(slotKey{}).(*ActorSlot); ok {
		s.mu.Lock()
		s.user = &u
		s.mu.Unlock()
	}
}

// User is the authenticated user the request reported, if any.
func (s *ActorSlot) User() (User, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.user == nil {
		return User{}, false
	}
	return *s.user, true
}
