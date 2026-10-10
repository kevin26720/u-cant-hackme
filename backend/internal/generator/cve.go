package generator

import (
	"context"
	"encoding/json"
	"log/slog"
	"math/rand"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"time"
)

type CveEntry struct {
	ID            string   `json:"id"`
	Description   string   `json:"description"`
	Severity      string   `json:"severity"`
	Score         float64  `json:"score"`
	PublishedDate string   `json:"publishedDate"`
	References    []string `json:"references"`
	CweID         string   `json:"cweId,omitempty"`
	AttackVector  string   `json:"attackVector,omitempty"`
}

var categoryKeywords = map[string][]string{
	"web":              {"SQL injection", "XSS", "SSRF", "command injection", "file upload", "CSRF", "path traversal"},
	"crypto":           {"cryptographic", "RSA", "TLS vulnerability", "weak cipher", "hash collision"},
	"network":          {"MITM", "DNS poisoning", "ARP spoofing", "protocol vulnerability"},
	"forensics":        {"memory corruption", "log injection", "data exfiltration"},
	"reversing":        {"buffer overflow", "use after free", "reverse engineering"},
	"pwn":              {"buffer overflow", "heap overflow", "format string", "ROP"},
	"cloud":            {"AWS misconfiguration", "IAM privilege escalation", "SSRF cloud metadata"},
	"misc":             {"misconfiguration", "default credentials", "information disclosure"},
	"osint":            {"information gathering", "metadata leakage", "public exposure", "reconnaissance"},
	"ai-ml":            {"prompt injection", "model poisoning", "adversarial machine learning", "ml model extraction"},
	"prompt-injection": {"prompt injection", "jailbreak", "llm prompt leak", "indirect prompt injection"},
	"ics-iot":          {"iot vulnerability", "industrial control", "modbus", "mqtt misconfiguration", "embedded firmware"},
}

type CveService struct{ http *http.Client }

func NewCveService() *CveService { return &CveService{http: &http.Client{Timeout: 30 * time.Second}} }

const nvdBase = "https://services.nvd.nist.gov/rest/json/cves/2.0"

func (s *CveService) SearchByCategory(ctx context.Context, category string, max, recentDays int) []CveEntry {
	kws, ok := categoryKeywords[category]
	if !ok {
		kws = categoryKeywords["misc"]
	}
	return s.Search(ctx, kws[rand.Intn(len(kws))], max, recentDays)
}

func (s *CveService) Inspiration(ctx context.Context, count int) []CveEntry {
	cats := make([]string, 0, len(categoryKeywords))
	for c := range categoryKeywords {
		cats = append(cats, c)
	}
	sort.Strings(cats)
	return s.SearchByCategory(ctx, cats[rand.Intn(len(cats))], count, 180)
}

type nvdResp struct {
	Vulnerabilities []struct {
		Cve struct {
			ID           string `json:"id"`
			Published    string `json:"published"`
			Descriptions []struct {
				Lang  string `json:"lang"`
				Value string `json:"value"`
			} `json:"descriptions"`
			Metrics struct {
				V31 []struct {
					CvssData cvss `json:"cvssData"`
				} `json:"cvssMetricV31"`
				V2 []struct {
					CvssData cvss `json:"cvssData"`
				} `json:"cvssMetricV2"`
			} `json:"metrics"`
			Weaknesses []struct {
				Description []struct {
					Value string `json:"value"`
				} `json:"description"`
			} `json:"weaknesses"`
			References []struct {
				URL string `json:"url"`
			} `json:"references"`
		} `json:"cve"`
	} `json:"vulnerabilities"`
}

type cvss struct {
	BaseScore    float64 `json:"baseScore"`
	BaseSeverity string  `json:"baseSeverity"`
	AttackVector string  `json:"attackVector"`
}

func (s *CveService) Search(ctx context.Context, keyword string, max, recentDays int) []CveEntry {
	if max <= 0 {
		max = 10
	}
	if recentDays <= 0 {
		recentDays = 365
	}
	const layout = "2006-01-02T15:04:05.000"
	now := time.Now().UTC()
	params := url.Values{
		"keywordSearch":  {keyword},
		"resultsPerPage": {strconv.Itoa(max)},
		"pubStartDate":   {now.AddDate(0, 0, -recentDays).Format(layout)},
		"pubEndDate":     {now.Format(layout)},
	}
	slog.Info("searching NVD", "keyword", keyword, "days", recentDays)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, nvdBase+"?"+params.Encode(), nil)
	if err != nil {
		return []CveEntry{}
	}
	req.Header.Set("User-Agent", "CiberSistema-CTF-Platform/1.0")
	resp, err := s.http.Do(req)
	if err != nil {
		slog.Error("NVD search failed", "keyword", keyword, "err", err)
		return []CveEntry{}
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		slog.Warn("NVD API error", "status", resp.StatusCode)
		return []CveEntry{}
	}
	var data nvdResp
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return []CveEntry{}
	}
	out := make([]CveEntry, 0, len(data.Vulnerabilities))
	for _, v := range data.Vulnerabilities {
		c := v.Cve
		e := CveEntry{ID: c.ID, PublishedDate: c.Published, Severity: "UNKNOWN", References: []string{}}
		for _, d := range c.Descriptions {
			if d.Lang == "en" {
				e.Description = d.Value
				break
			}
		}
		var m *cvss
		if len(c.Metrics.V31) > 0 {
			m = &c.Metrics.V31[0].CvssData
		} else if len(c.Metrics.V2) > 0 {
			m = &c.Metrics.V2[0].CvssData
		}
		if m != nil {
			if m.BaseSeverity != "" {
				e.Severity = m.BaseSeverity
			}
			e.Score, e.AttackVector = m.BaseScore, m.AttackVector
		}
	weak:
		for _, w := range c.Weaknesses {
			for _, d := range w.Description {
				if d.Value != "NVD-CWE-Other" {
					e.CweID = d.Value
					break weak
				}
			}
		}
		for i, r := range c.References {
			if i >= 3 {
				break
			}
			e.References = append(e.References, r.URL)
		}
		out = append(out, e)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Score > out[j].Score })
	return out
}
