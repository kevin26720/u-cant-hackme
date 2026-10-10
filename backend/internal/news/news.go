// Package news aggregates NVD and CISA KEV feeds into a cached list.
package news

import (
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"ctf-platform/backend/internal/httpx"
)

type Item struct {
	ID          string `json:"id"`
	Source      string `json:"source" enums:"NVD,CISA"`
	Title       string `json:"title"`
	Summary     string `json:"summary"`
	URL         string `json:"url"`
	PublishedAt string `json:"publishedAt"`
	Severity    string `json:"severity,omitempty"`
}

type Latest struct {
	Items         []Item `json:"items"`
	LastRefreshAt string `json:"lastRefreshAt,omitempty"`
}

type Service struct {
	mu          sync.RWMutex
	cache       []Item
	lastRefresh string
	http        *http.Client
}

func NewService() *Service { return &Service{http: &http.Client{Timeout: 30 * time.Second}} }

func (s *Service) Latest(ctx context.Context, limit int) Latest {
	s.mu.RLock()
	empty := len(s.cache) == 0
	s.mu.RUnlock()
	if empty {
		s.Refresh(ctx)
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if limit < 1 {
		limit = 1
	}
	if limit > 100 {
		limit = 100
	}
	n := limit
	if n > len(s.cache) {
		n = len(s.cache)
	}
	out := make([]Item, n)
	copy(out, s.cache[:n])
	return Latest{Items: out, LastRefreshAt: s.lastRefresh}
}

func (s *Service) Refresh(ctx context.Context) {
	nvd, err1 := s.fetchNVD(ctx)
	cisa, err2 := s.fetchCISA(ctx)
	if err1 != nil || err2 != nil {
		slog.Warn("cyber news refresh failed", "nvd", err1, "cisa", err2)
		return
	}
	all := append(nvd, cisa...)
	sort.SliceStable(all, func(i, j int) bool { return ts(all[i].PublishedAt).After(ts(all[j].PublishedAt)) })
	if len(all) > 200 {
		all = all[:200]
	}
	s.mu.Lock()
	s.cache = all
	s.lastRefresh = time.Now().UTC().Format(time.RFC3339Nano)
	s.mu.Unlock()
	slog.Info("cyber news cache updated", "items", len(all))
}

func ts(v string) time.Time {
	for _, l := range []string{time.RFC3339Nano, time.RFC3339, time.RFC1123Z, time.RFC1123, "2006-01-02"} {
		if t, err := time.Parse(l, v); err == nil {
			return t
		}
	}
	return time.Time{}
}

func (s *Service) get(ctx context.Context, u string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "cibersistema-news-bot")
	resp, err := s.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d for %s", resp.StatusCode, u)
	}
	return io.ReadAll(resp.Body)
}

var (
	itemRe  = regexp.MustCompile(`(?is)<item>(.*?)</item>`)
	cveRe   = regexp.MustCompile(`CVE-\d{4}-\d+`)
	sevRe   = regexp.MustCompile(`(?i)severity\s*[:=]\s*(critical|high|medium|low)`)
	tagRe   = regexp.MustCompile(`<[^>]+>`)
	spaceRe = regexp.MustCompile(`\s+`)
	cdataRe = regexp.MustCompile(`<!\[CDATA\[|\]\]>`)
)

func extractTag(block, tag string) string {
	re := regexp.MustCompile(`(?is)<` + tag + `>(.*?)</` + tag + `>`)
	m := re.FindStringSubmatch(block)
	if m == nil {
		return ""
	}
	v := strings.TrimSpace(m[1])
	v = cdataRe.ReplaceAllString(v, "")
	v = strings.NewReplacer("&lt;", "<", "&gt;", ">", "&amp;", "&", "&quot;", `"`, "&#39;", "'").Replace(v)
	return v
}

func stripHTML(v string) string {
	return strings.TrimSpace(spaceRe.ReplaceAllString(tagRe.ReplaceAllString(v, " "), " "))
}

func stableID(a, b string) string {
	s := base64.StdEncoding.EncodeToString([]byte(a + ":" + b))
	if len(s) > 20 {
		s = s[:20]
	}
	return s
}

func (s *Service) fetchNVD(ctx context.Context) ([]Item, error) {
	body, err := s.get(ctx, "https://nvd.nist.gov/feeds/xml/cve/misc/nvd-rss-analyzed.xml")
	if err != nil {
		return nil, err
	}
	var items []Item
	for _, m := range itemRe.FindAllStringSubmatch(string(body), -1) {
		title, link := extractTag(m[1], "title"), extractTag(m[1], "link")
		if title == "" || link == "" {
			continue
		}
		desc := extractTag(m[1], "description")
		id := cveRe.FindString(title)
		if id == "" {
			id = stableID(link, title)
		}
		sev := ""
		if sm := sevRe.FindStringSubmatch(desc); sm != nil {
			sev = strings.ToUpper(sm[1])
		}
		summary := stripHTML(desc)
		if len(summary) > 450 {
			summary = summary[:450]
		}
		pub := extractTag(m[1], "pubDate")
		if pub == "" {
			pub = time.Now().UTC().Format(time.RFC3339)
		}
		items = append(items, Item{ID: id, Source: "NVD", Title: title, Summary: summary, URL: link, PublishedAt: pub, Severity: sev})
	}
	return items, nil
}

func (s *Service) fetchCISA(ctx context.Context) ([]Item, error) {
	body, err := s.get(ctx, "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json")
	if err != nil {
		return nil, err
	}
	var data struct {
		Vulnerabilities []struct {
			CveID             string `json:"cveID"`
			VendorProject     string `json:"vendorProject"`
			Product           string `json:"product"`
			VulnerabilityName string `json:"vulnerabilityName"`
			ShortDescription  string `json:"shortDescription"`
			DateAdded         string `json:"dateAdded"`
		} `json:"vulnerabilities"`
	}
	if err := json.Unmarshal(body, &data); err != nil {
		return nil, err
	}
	rows := data.Vulnerabilities
	if len(rows) > 120 {
		rows = rows[:120]
	}
	items := make([]Item, 0, len(rows))
	for _, row := range rows {
		id := row.CveID
		if id == "" {
			id = stableID(row.VulnerabilityName, row.Product)
		}
		var parts []string
		if row.CveID != "" {
			parts = append(parts, row.CveID)
		}
		if row.VulnerabilityName != "" {
			parts = append(parts, row.VulnerabilityName)
		}
		title := strings.Join(parts, " - ")
		if title == "" {
			title = "CISA KEV Entry"
		}
		summary := row.ShortDescription
		if summary == "" {
			vendor := row.VendorProject
			if vendor == "" {
				vendor = "Unknown vendor"
			}
			summary = strings.TrimSpace(vendor + " " + row.Product)
		}
		link := "https://www.cisa.gov/known-exploited-vulnerabilities-catalog"
		if row.CveID != "" {
			link = "https://nvd.nist.gov/vuln/detail/" + url.PathEscape(row.CveID)
		}
		pub := row.DateAdded
		if pub == "" {
			pub = time.Now().UTC().Format(time.RFC3339)
		}
		items = append(items, Item{ID: id, Source: "CISA", Title: title, Summary: summary, URL: link, PublishedAt: pub})
	}
	return items, nil
}

type Handler struct {
	svc   *Service
	auth  func(http.Handler) http.Handler
	admin func(http.Handler) http.Handler
}

func NewHandler(s *Service, auth, admin func(http.Handler) http.Handler) *Handler {
	return &Handler{svc: s, auth: auth, admin: admin}
}

func (h *Handler) Routes(r chi.Router) {
	r.Get("/", httpx.H(h.latest))
	r.With(h.auth, h.admin).Post("/refresh", httpx.H(h.refresh))
}

// latest godoc
//
//	@Summary	Listar noticias de ciberseguridad (NVD + CISA KEV)
//	@Tags		News
//	@Produce	json
//	@Param		limit	query		int	false	"Máximo de noticias (1-100)"	default(20)
//	@Success	200		{object}	Latest
//	@Router		/news [get]
func (h *Handler) latest(w http.ResponseWriter, r *http.Request) error {
	limit := 20
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			limit = n
		}
	}
	return httpx.OK(w, h.svc.Latest(r.Context(), limit))
}

// refresh godoc
//
//	@Summary	Forzar la actualización de noticias (admin)
//	@Tags		News
//	@Security	BearerAuth
//	@Produce	json
//	@Success	201	{object}	Latest
//	@Router		/news/refresh [post]
func (h *Handler) refresh(w http.ResponseWriter, r *http.Request) error {
	h.svc.Refresh(r.Context())
	return httpx.Created(w, h.svc.Latest(r.Context(), 20))
}

// Run refreshes the cache every 30 minutes until ctx is done.
func (s *Service) Run(ctx context.Context) {
	t := time.NewTicker(30 * time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Refresh(ctx)
		}
	}
}

var _ = html.EscapeString
var _ = sha1.New
