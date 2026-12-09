package review

import (
	"testing"

	"ctf-platform/backend/internal/config"
)

func TestCommunityMemoryRejectsZero(t *testing.T) {
	s := &Service{cfg: &config.Config{}}
	for _, m := range []string{"0", "0m", "000g"} {
		req := &Request{MemoryLimit: m}
		if err := s.capCommunity(req); err == nil {
			t.Errorf("memory_limit %q accepted, want rejection", m)
		}
	}
	if err := s.capCommunity(&Request{MemoryLimit: "128m"}); err != nil {
		t.Errorf("128m rejected: %v", err)
	}
}
