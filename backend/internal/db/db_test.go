package db

import "testing"

func TestHintListRoundTripKeepsCommas(t *testing.T) {
	in := HintList{"uno, con coma", "dos \"comillas\"", "tres"}
	v, err := in.Value()
	if err != nil {
		t.Fatal(err)
	}
	var out HintList
	if err := out.Scan(v); err != nil {
		t.Fatal(err)
	}
	if len(out) != 3 || out[0] != in[0] || out[1] != in[1] || out[2] != in[2] {
		t.Fatalf("%q", out)
	}
}

func TestHintListReadsLegacyAndEmpty(t *testing.T) {
	var l HintList
	if err := l.Scan("a,b"); err != nil || len(l) != 2 || l[1] != "b" {
		t.Fatalf("legacy comma text: %q %v", l, err)
	}
	if err := l.Scan([]byte("")); err != nil || l == nil || len(l) != 0 {
		t.Fatalf("empty: %q %v", l, err)
	}
	if err := l.Scan(nil); err != nil || l != nil {
		t.Fatalf("NULL: %q %v", l, err)
	}
	if err := l.Scan("[broken"); err != nil || len(l) != 1 {
		t.Fatalf("an invalid JSON array is read as one hint, never an error (it would break SELECT *): %q %v", l, err)
	}
	if v, _ := (HintList{}).Value(); v != "" {
		t.Fatalf("empty list is written as \"\", got %v", v)
	}
	if v, _ := HintList(nil).Value(); v != nil {
		t.Fatalf("nil list is written as NULL, got %v", v)
	}
}
