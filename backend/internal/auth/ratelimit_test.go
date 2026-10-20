package auth

import (
	"testing"
	"time"
)

func TestAttemptLimiterBlocksAfterMax(t *testing.T) {
	l := newAttemptLimiter(time.Minute, 3)
	for i := 0; i < 3; i++ {
		if !l.allow("Admin@Ops.range") {
			t.Fatalf("attempt %d must be allowed", i+1)
		}
	}
	if l.allow("admin@ops.range") {
		t.Fatal("4th attempt on the same account (case-insensitive) must be blocked")
	}
	if !l.allow("other@ops.range") {
		t.Fatal("another account must not be affected")
	}
}

func TestAttemptLimiterResetAndWindow(t *testing.T) {
	l := newAttemptLimiter(50*time.Millisecond, 1)
	l.allow("a")
	if l.allow("a") {
		t.Fatal("second attempt inside the window must be blocked")
	}
	time.Sleep(60 * time.Millisecond)
	if !l.allow("a") {
		t.Fatal("the window passed, the account must be allowed again")
	}
	l.allow("b")
	l.reset("b")
	if !l.allow("b") {
		t.Fatal("a successful sign-in resets the counter")
	}
}
