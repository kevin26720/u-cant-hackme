package docker

import "testing"

func TestClampLogTail(t *testing.T) {
	cases := map[int]int{-5: 200, 0: 200, 1: 1, 200: 200, 1000: 1000, 1001: 1000, 99999999: 1000}
	for in, want := range cases {
		if got := ClampLogTail(in); got != want {
			t.Errorf("ClampLogTail(%d) = %d, want %d", in, got, want)
		}
	}
}
