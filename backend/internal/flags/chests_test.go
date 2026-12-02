package flags

import "testing"

// The owner's table: chance of a common chest by difficulty (the rest is special).
func TestRollChestFollowsTheOddsPerDifficulty(t *testing.T) {
	cases := []struct {
		difficulty string
		common     float64
	}{{"easy", 0.95}, {"medium", 0.75}, {"hard", 0.60}, {"insane", 0.25}}
	for _, c := range cases {
		// Just under the common share is common; the share itself and above is special.
		if got := RollChest(c.difficulty, c.common-0.001); got != ChestCommon {
			t.Errorf("%s at %.3f: %s, want common", c.difficulty, c.common-0.001, got)
		}
		if got := RollChest(c.difficulty, c.common); got != ChestSpecial {
			t.Errorf("%s at %.3f: %s, want special", c.difficulty, c.common, got)
		}
	}
	// Over many draws the common rate lands on the table's value.
	for _, c := range cases {
		common, n := 0, 100000
		for i := 0; i < n; i++ {
			if RollChest(c.difficulty, float64(i)/float64(n)) == ChestCommon {
				common++
			}
		}
		if got := float64(common) / float64(n); got < c.common-0.001 || got > c.common+0.001 {
			t.Errorf("%s: common rate %.4f, want %.2f", c.difficulty, got, c.common)
		}
	}
	if RollChest("unknown", 0.5) != ChestCommon {
		t.Error("an unknown difficulty counts as easy")
	}
}
