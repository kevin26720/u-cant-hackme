package surveys

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/auth"
	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/testutil"
)

type env struct {
	conn *sqlx.DB
	svc  *Service
	h    http.Handler
}

func newEnv(t *testing.T) *env {
	conn := testutil.DB(t)
	h := NewHandler(NewService(conn))
	r := chi.NewRouter()
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			if id := req.Header.Get("X-Test-User"); id != "" {
				req = req.WithContext(httpx.WithUser(req.Context(), httpx.User{ID: id, Role: req.Header.Get("X-Test-Role")}))
			}
			next.ServeHTTP(w, req)
		})
	})
	r.Route("/surveys", h.PlayerRoutes)
	r.Route("/admin/surveys", func(ar chi.Router) {
		ar.Use(auth.Role("moderador", "admin"))
		ar.Use(auth.Role("admin"))
		h.AdminRoutes(ar)
	})
	return &env{conn: conn, svc: NewService(conn), h: r}
}

func (e *env) do(method, path, user, role, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if user != "" {
		req.Header.Set("X-Test-User", user)
		req.Header.Set("X-Test-Role", role)
	}
	rec := httptest.NewRecorder()
	e.h.ServeHTTP(rec, req)
	return rec
}

// solved makes user solve template (flag + user_flags).
func (e *env) solved(t *testing.T, user, tpl string) {
	t.Helper()
	var fid string
	if err := e.conn.Get(&fid, `INSERT INTO flags (template_id, flag_hash, points) VALUES ($1, 'h', 100) RETURNING id`, tpl); err != nil {
		t.Fatal(err)
	}
	if _, err := e.conn.Exec(`INSERT INTO user_flags (user_id, flag_id) VALUES ($1, $2)`, user, fid); err != nil {
		t.Fatal(err)
	}
}

const answers = `"satisfaction":4,"difficulty_felt":"harder","hints_usefulness":"useful","time_felt":"more","comment":"  muy bueno  "`

func body(tpl, extra string) string { return `{"template_id":"` + tpl + `",` + extra + `}` }

func TestSurveyIsOfferedOnlyForASolvedOfficialChallengeNotAnsweredYet(t *testing.T) {
	e := newEnv(t)
	u := testutil.User(t, e.conn, "user", true, 0)
	official := testutil.Template(t, e.conn, "easy", 30)
	community := testutil.Template(t, e.conn, "easy", 30)
	e.conn.Exec(`UPDATE lab_templates SET generated_by = 'review' WHERE id = $1`, community)

	pending := func(tpl string) bool {
		rec := e.do("GET", "/surveys/pending?template_id="+tpl, u, "user", "")
		var out PendingResponse
		json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code == 200 && out.Eligible
	}
	if pending(official) {
		t.Error("not solved yet: no survey")
	}
	e.solved(t, u, official)
	e.solved(t, u, community)
	if !pending(official) {
		t.Error("solved official challenge: survey expected")
	}
	if pending(community) {
		t.Error("community challenges get no survey")
	}
	if rec := e.do("GET", "/surveys/pending?template_id=zzz", u, "user", ""); rec.Code != 400 {
		t.Errorf("bad id: want 400, got %d", rec.Code)
	}
	if rec := e.do("GET", "/surveys/pending?template_id="+official, "", "", ""); rec.Code != 401 {
		t.Errorf("no session: want 401, got %d", rec.Code)
	}
}

func TestSubmitStoresAnswersOnceAndRefusesWhatIsNotEligible(t *testing.T) {
	e := newEnv(t)
	u := testutil.User(t, e.conn, "user", true, 0)
	tpl := testutil.Template(t, e.conn, "medium", 45)

	if rec := e.do("POST", "/surveys", u, "user", body(tpl, answers)); rec.Code != 403 {
		t.Fatalf("unsolved: want 403, got %d %s", rec.Code, rec.Body)
	}
	e.solved(t, u, tpl)
	for name, extra := range map[string]string{
		"stars 0":        strings.Replace(answers, `"satisfaction":4`, `"satisfaction":0`, 1),
		"stars 6":        strings.Replace(answers, `"satisfaction":4`, `"satisfaction":6`, 1),
		"bad difficulty": strings.Replace(answers, "harder", "hax", 1),
		"bad hints":      strings.Replace(answers, "useful", "hax", 1),
		"bad time":       strings.Replace(answers, `"more"`, `"hax"`, 1),
		"long comment":   strings.Replace(answers, "muy bueno", strings.Repeat("x", MaxComment+1), 1),
	} {
		if rec := e.do("POST", "/surveys", u, "user", body(tpl, extra)); rec.Code != 400 {
			t.Errorf("%s: want 400, got %d", name, rec.Code)
		}
	}
	if rec := e.do("POST", "/surveys", u, "user", body(tpl, answers)); rec.Code != 201 {
		t.Fatalf("valid: %d %s", rec.Code, rec.Body)
	}
	var c, s string
	e.conn.Get(&c, `SELECT comment FROM challenge_surveys WHERE user_id = $1 AND template_id = $2`, u, tpl)
	e.conn.Get(&s, `SELECT satisfaction::text FROM challenge_surveys WHERE user_id = $1 AND template_id = $2`, u, tpl)
	if c != "muy bueno" || s != "4" {
		t.Errorf("stored comment %q stars %q", c, s)
	}
	if rec := e.do("POST", "/surveys", u, "user", body(tpl, answers)); rec.Code != 409 {
		t.Errorf("twice: want 409, got %d", rec.Code)
	}
}

func TestSkipIsStoredAndNotAskedAgain(t *testing.T) {
	e := newEnv(t)
	u := testutil.User(t, e.conn, "user", true, 0)
	tpl := testutil.Template(t, e.conn, "easy", 30)
	e.solved(t, u, tpl)
	if rec := e.do("POST", "/surveys", u, "user", body(tpl, `"skipped":true,"satisfaction":5`)); rec.Code != 201 {
		t.Fatalf("skip: %d %s", rec.Code, rec.Body)
	}
	var sat *int
	var skipped bool
	e.conn.QueryRow(`SELECT skipped, satisfaction FROM challenge_surveys WHERE user_id = $1`, u).Scan(&skipped, &sat)
	if !skipped || sat != nil {
		t.Error("a skip stores no answers")
	}
	ok, _ := e.svc.Eligible(context.Background(), u, tpl)
	if ok {
		t.Error("a skipped survey is not offered again")
	}
}

func TestSummaryNumbersAndAccess(t *testing.T) {
	e := newEnv(t)
	a, b := testutil.Template(t, e.conn, "easy", 30), testutil.Template(t, e.conn, "hard", 90)
	e.conn.Exec(`UPDATE lab_templates SET name = 'sv-a-' || id WHERE id = $1`, a)
	var us []string
	for i := 0; i < 3; i++ {
		u := testutil.User(t, e.conn, "user", true, 0)
		us = append(us, u)
		e.solved(t, u, a)
		e.solved(t, u, b)
	}
	e.do("POST", "/surveys", us[0], "user", body(a, `"satisfaction":5,"difficulty_felt":"easier","hints_usefulness":"none","time_felt":"less"`))
	e.do("POST", "/surveys", us[1], "user", body(a, `"satisfaction":3,"difficulty_felt":"as_stated","hints_usefulness":"partial","time_felt":"as_stated","comment":"hola"`))
	e.do("POST", "/surveys", us[2], "user", body(a, `"skipped":true`))
	e.do("POST", "/surveys", us[0], "user", body(b, `"satisfaction":1,"difficulty_felt":"harder","hints_usefulness":"not_useful","time_felt":"more"`))

	sum, err := e.svc.Summary(context.Background(), a)
	if err != nil {
		t.Fatal(err)
	}
	if sum.Answered != 2 || sum.Skipped != 1 || sum.AvgSatisfaction != 4 || sum.Participation != 0.67 {
		t.Errorf("filtered totals: %+v", sum)
	}
	if sum.Satisfaction[4] != 1 || sum.Satisfaction[2] != 1 || sum.Difficulty.Low != 1 || sum.Difficulty.AsSaid != 1 || sum.Hints.None != 1 || sum.Hints.Partial != 1 || sum.Time.Low != 1 {
		t.Errorf("distributions: %+v", sum)
	}
	if len(sum.ByDifficulty) != 1 || sum.ByDifficulty[0].Difficulty != "easy" || sum.ByDifficulty[0].Answered != 2 {
		t.Errorf("by difficulty: %+v", sum.ByDifficulty)
	}
	if len(sum.Comments) != 1 || sum.Comments[0].Comment != "hola" {
		t.Errorf("comments: %+v", sum.Comments)
	}
	all, _ := e.svc.Summary(context.Background(), "")
	var haveA, haveB bool
	for _, r := range all.Templates {
		haveA = haveA || r.ID == a
		haveB = haveB || r.ID == b
	}
	if !haveA || !haveB || all.Best == nil || all.Worst == nil || all.Best.Avg < all.Worst.Avg {
		t.Errorf("templates / best / worst: %+v", all)
	}

	user := testutil.User(t, e.conn, "user", true, 0)
	mod := testutil.User(t, e.conn, "moderador", true, 0)
	admin := testutil.User(t, e.conn, "admin", true, 0)
	for who, role := range map[string]string{user: "user", mod: "moderador"} {
		if rec := e.do("GET", "/admin/surveys", who, role, ""); rec.Code != 403 {
			t.Errorf("%s: want 403, got %d", role, rec.Code)
		}
	}
	if rec := e.do("GET", "/admin/surveys?template_id="+a, admin, "admin", ""); rec.Code != 200 {
		t.Errorf("admin: %d %s", rec.Code, rec.Body)
	}
	if strings.Contains(e.do("GET", "/admin/surveys", admin, "admin", "").Body.String(), us[0]) {
		t.Error("the summary must not reveal who answered")
	}
}
