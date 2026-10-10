package generator

import (
	"strings"
	"testing"
)

func valid() *generated {
	c := &generated{Name: "n", Slug: "my-slug", Flag: "CTF{x}", Dockerfile: "FROM x", Files: map[string]string{"app.py": "print()"}}
	c.Solution = &struct {
		Title        string         `json:"title"`
		AttackVector string         `json:"attack_vector"`
		Tools        []string       `json:"tools"`
		Steps        []solutionStep `json:"steps"`
		CveRefs      []string       `json:"cve_references"`
		WriteupMD    string         `json:"writeup_md"`
	}{Title: "t"}
	return c
}

func TestValidateChallenge(t *testing.T) {
	s := &Service{}
	if err := s.validate(valid()); err != nil {
		t.Fatal(err)
	}
	cases := map[string]func(*generated){
		"flag format":   func(c *generated) { c.Flag = "FLAG{x}" },
		"missing app":   func(c *generated) { c.Files = map[string]string{"x.py": ""} },
		"path escape":   func(c *generated) { c.Files["../evil"] = "x" },
		"abs path":      func(c *generated) { c.Files["/etc/passwd"] = "x" },
		"bad chars":     func(c *generated) { c.Files["a b$.py"] = "x" },
		"no solution":   func(c *generated) { c.Solution = nil },
		"no dockerfile": func(c *generated) { c.Dockerfile = "" },
	}
	for name, mut := range cases {
		c := valid()
		mut(c)
		if err := s.validate(c); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
	c := valid()
	c.Slug = "Bad Slug!!"
	if err := s.validate(c); err != nil || c.Slug != "bad-slug" {
		t.Errorf("slug normalisation: %q %v", c.Slug, err)
	}
}

func TestBlueprintsAndPrompt(t *testing.T) {
	if len(Categories()) != 12 {
		t.Errorf("categories: %v", Categories())
	}
	if GetBlueprint("does-not-exist", "ctf").Category != "misc" {
		t.Error("unknown category falls back to misc")
	}
	if GetBlueprint("web", "machine").Category != "machine" {
		t.Error("machines share one blueprint")
	}
	p := buildPrompt(GetBlueprint("web", "ctf"), GenerateOptions{Category: "web", Difficulty: "hard", CustomPrompt: "banco"},
		[]CveEntry{{ID: "CVE-1", Severity: "HIGH", Score: 9.8, Description: "d"}}, "boom")
	for _, want := range []string{"HARD difficulty WEB", "CVE-1", "banco", "boom"} {
		if !strings.Contains(p, want) {
			t.Errorf("prompt missing %q", want)
		}
	}
}
