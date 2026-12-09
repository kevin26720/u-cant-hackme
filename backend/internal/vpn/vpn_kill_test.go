package vpn

import "testing"

func TestValidCN(t *testing.T) {
	ok := []string{"b8ab47d9-7ddd-4ce1-909c-628049d3170d"}
	bad := []string{"", "x", "a\nkill b", "abc def", "a;b", "../etc"}
	for _, s := range ok {
		if !validCN(s) {
			t.Errorf("validCN(%q) = false, want true", s)
		}
	}
	for _, s := range bad {
		if validCN(s) {
			t.Errorf("validCN(%q) = true, want false", s)
		}
	}
}
