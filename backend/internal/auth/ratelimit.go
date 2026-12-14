package auth

import (
	"strings"
	"sync"
	"time"
)

// attemptLimiter caps sign-in attempts per key (identifier and client address)
// in a sliding window, so the login endpoint cannot be used to guess passwords.
type attemptLimiter struct {
	mu     sync.Mutex
	window time.Duration
	max    int
	hits   map[string][]time.Time
}

func newAttemptLimiter(window time.Duration, max int) *attemptLimiter {
	return &attemptLimiter{window: window, max: max, hits: map[string][]time.Time{}}
}

// allow records an attempt for key and reports whether it is within the limit.
func (l *attemptLimiter) allow(key string) bool {
	key = strings.ToLower(strings.TrimSpace(key))
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	kept := l.hits[key][:0]
	for _, t := range l.hits[key] {
		if now.Sub(t) < l.window {
			kept = append(kept, t)
		}
	}
	if len(kept) >= l.max {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	// Opportunistic cleanup so abandoned keys do not pile up.
	if len(l.hits) > 10000 {
		for k, ts := range l.hits {
			if len(ts) == 0 || now.Sub(ts[len(ts)-1]) >= l.window {
				delete(l.hits, k)
			}
		}
	}
	return true
}

// reset forgets key (called after a successful sign-in).
func (l *attemptLimiter) reset(key string) {
	l.mu.Lock()
	delete(l.hits, strings.ToLower(strings.TrimSpace(key)))
	l.mu.Unlock()
}
