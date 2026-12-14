package events

import (
	"context"
	"strings"
	"testing"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/models"
	"ctf-platform/backend/internal/testutil"
)

func TestValidateTasks(t *testing.T) {
	if _, err := ValidateTasks(DefaultTasks()); err != nil {
		t.Fatalf("the default tasks must be valid: %v", err)
	}
	mut := func(f func(*models.EventTask)) models.EventTasks {
		ts := DefaultTasks()
		f(&ts[1])
		return ts
	}
	bad := map[string]models.EventTasks{
		"two tasks":     DefaultTasks()[:2],
		"four tasks":    append(DefaultTasks(), DefaultTasks()[0]),
		"no tasks":      {},
		"category":      mut(func(x *models.EventTask) { x.Category = "linux" }),
		"source":        mut(func(x *models.EventTask) { x.Source = "other" }),
		"required zero": mut(func(x *models.EventTask) { x.Required = 0 }),
		"required big":  mut(func(x *models.EventTask) { x.Required = 11 }),
		"negative pts":  mut(func(x *models.EventTask) { x.Points = -1 }),
		"too many pts":  mut(func(x *models.EventTask) { x.Points = 1001 }),
		"reward":        mut(func(x *models.EventTask) { x.Reward = "gold" }),
		"unknown kind":  mut(func(x *models.EventTask) { x.Kind = "write_post" }),
	}
	for name, ts := range bad {
		if _, err := ValidateTasks(ts); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	// An empty kind is the only kind that exists today.
	ts := DefaultTasks()
	ts[0].Kind = ""
	if out, err := ValidateTasks(ts); err != nil || out[0].Kind != models.TaskSolveChallenges {
		t.Fatalf("empty kind: %v %+v", err, out[0])
	}
}

func TestRollRewardAndMatches(t *testing.T) {
	for _, c := range []struct {
		reward string
		rnd    float64
		want   string
	}{
		{"common", 0.99, "common"}, {"special", 0, "special"},
		{"mystery", 0, "common"}, {"mystery", 0.79, "common"}, {"mystery", 0.8, "special"}, {"mystery", 0.99, "special"},
	} {
		if got := RollReward(c.reward, c.rnd); got != c.want {
			t.Errorf("%s %.2f: %s, want %s", c.reward, c.rnd, got, c.want)
		}
	}
	task := func(cat, src string) models.EventTask {
		return models.EventTask{Kind: models.TaskSolveChallenges, Category: cat, Source: src, Required: 1}
	}
	if !Matches(task("web", "any"), "web", true) || !Matches(task("web", "any"), "web", false) {
		t.Error("any must take both origins")
	}
	if Matches(task("web", "official"), "web", false) || !Matches(task("web", "official"), "web", true) {
		t.Error("official only takes official")
	}
	if Matches(task("web", "community"), "web", true) || !Matches(task("web", "community"), "web", false) {
		t.Error("community only takes community")
	}
	if Matches(task("web", "any"), "crypto", true) {
		t.Error("the category must match")
	}
}

// fixture: a user, a live event with the given tasks, helpers.
type fixture struct {
	t     *testing.T
	conn  *sqlx.DB
	svc   *Service
	user  string
	event string
}

func newFixture(t *testing.T, tasks models.EventTasks, startOffset, endOffset string) *fixture {
	t.Helper()
	conn := testutil.DB(t)
	f := &fixture{t: t, conn: conn, svc: NewService(conn), user: testutil.User(t, conn, "user", true, 0)}
	if err := conn.Get(&f.event, `INSERT INTO events (title, starts_at, ends_at, tasks) VALUES ('[test] tasks', now() + $1::interval, now() + NULLIF($2,'')::interval, $3) RETURNING id`,
		startOffset, endOffset, tasks); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		conn.Exec(`DELETE FROM event_task_claims WHERE user_id::text = $1`, f.user)
		conn.Exec(`DELETE FROM events WHERE id::text = $1`, f.event)
	})
	return f
}

func liveFixture(t *testing.T, tasks models.EventTasks) *fixture {
	return newFixture(t, tasks, "-1 hour", "")
}

func (f *fixture) template(category string, community bool) string {
	f.t.Helper()
	id := testutil.Template(f.t, f.conn, "easy", 15)
	if _, err := f.conn.Exec(`UPDATE lab_templates SET category = $2 WHERE id = $1`, id, category); err != nil {
		f.t.Fatal(err)
	}
	if community {
		author := testutil.User(f.t, f.conn, "user", true, 0)
		if _, err := f.conn.Exec(`UPDATE lab_templates SET author_id = $2 WHERE id = $1`, id, author); err != nil {
			f.t.Fatal(err)
		}
	}
	return id
}

func (f *fixture) solve(category string, community bool) {
	f.t.Helper()
	if err := f.svc.RecordSolve(context.Background(), f.user, f.template(category, community)); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) progress() *PlayerProgress {
	f.t.Helper()
	p, err := f.svc.Progress(context.Background(), f.user, f.event)
	if err != nil {
		f.t.Fatal(err)
	}
	return p
}

func tasks3(req int) models.EventTasks {
	ts := DefaultTasks()
	for i := range ts {
		ts[i].Required = req
	}
	ts[0].Points, ts[1].Points, ts[2].Points = 100, 150, 200
	ts[1].Reward, ts[2].Reward = models.TaskRewardCommon, models.TaskRewardSpecial
	return ts
}

func TestSolvesCountOnlyWhereTheyBelongAndAreBounded(t *testing.T) {
	ts := tasks3(2)
	ts[0].Source = models.TaskSourceOfficial
	f := liveFixture(t, ts)

	f.solve("web", true) // a community web challenge: the first task wants official ones
	if p := f.progress(); p.Tasks[0].Solved != 0 {
		t.Fatalf("a community challenge counted for an official task: %+v", p.Tasks[0])
	}
	f.solve("web", false)
	f.solve("web", false)
	f.solve("web", false) // the task only needs 2: nothing beyond that is recorded
	f.solve("linux", false)
	p := f.progress()
	if p.Tasks[0].Solved != 2 || !p.Tasks[0].Completed || p.Tasks[1].Solved != 0 || p.Completed != 1 {
		t.Fatalf("progress: %+v", p.Tasks)
	}
	var rows int
	f.conn.Get(&rows, `SELECT COUNT(*) FROM event_task_progress WHERE event_id::text = $1 AND user_id::text = $2`, f.event, f.user)
	if rows != 2 {
		t.Fatalf("bounded progress: %d rows, want 2", rows)
	}
	// The same challenge twice counts once.
	tpl := f.template("crypto", false)
	for i := 0; i < 2; i++ {
		if err := f.svc.RecordSolve(context.Background(), f.user, tpl); err != nil {
			t.Fatal(err)
		}
	}
	if p := f.progress(); p.Tasks[2].Solved != 1 {
		t.Fatalf("a challenge counted twice: %+v", p.Tasks[2])
	}
}

func TestNothingCountsOutsideTheEvent(t *testing.T) {
	future := newFixture(t, tasks3(1), "2 hours", "")
	future.solve("web", false)
	past := newFixture(t, tasks3(1), "-3 hours", "-1 hour")
	past.solve("web", false)
	for name, f := range map[string]*fixture{"future": future, "past": past} {
		var n int
		f.conn.Get(&n, `SELECT COUNT(*) FROM event_task_progress WHERE event_id::text = $1`, f.event)
		if n != 0 {
			t.Errorf("%s event: %d rows recorded", name, n)
		}
	}
}

func TestClaimPaysOnceAndTheLastClaimCompletesTheEvent(t *testing.T) {
	f := liveFixture(t, tasks3(1))
	ctx := context.Background()

	if _, err := f.svc.Claim(ctx, f.user, f.event, 0); err == nil || !strings.Contains(err.Error(), "completada") {
		t.Fatalf("claiming an unfinished task: %v", err)
	}
	if _, err := f.svc.Claim(ctx, f.user, f.event, -1); err == nil {
		t.Fatal("claim-all with nothing pending must be refused")
	}

	f.solve("web", false)
	f.solve("forensics", false)
	res, err := f.svc.Claim(ctx, f.user, f.event, 0)
	if err != nil || res.Points != 100 || len(res.Chests) != 1 || res.EventCompleted {
		t.Fatalf("single claim: %v %+v", err, res)
	}
	if _, err := f.svc.Claim(ctx, f.user, f.event, 0); err == nil {
		t.Fatal("a reward was claimed twice")
	}

	// "Recoger todo": only the completed, unclaimed one (task 1: 150 points, common chest).
	res, err = f.svc.Claim(ctx, f.user, f.event, -1)
	if err != nil || res.Points != 150 || res.Chests[0] != "common" || len(res.Claimed) != 1 || res.EventCompleted {
		t.Fatalf("claim-all with one pending: %v %+v", err, res)
	}
	if p := f.progress(); p.Claimed != 2 || p.AllClaimed || p.PointsClaimed != 250 {
		t.Fatalf("progress after 2 claims: %+v", p)
	}

	f.solve("crypto", false)
	res, err = f.svc.Claim(ctx, f.user, f.event, -1)
	if err != nil || res.Points != 200 || res.Chests[0] != "special" || !res.EventCompleted || !res.Progress.AllClaimed {
		t.Fatalf("last claim: %v %+v", err, res)
	}

	// The chests are in the player's inventory, the points are in the redeemable balance and the ranking.
	var common, special int
	f.conn.Get(&common, `SELECT COUNT(*) FROM user_chests WHERE user_id::text = $1 AND source = 'event' AND kind = 'common'`, f.user)
	f.conn.Get(&special, `SELECT COUNT(*) FROM user_chests WHERE user_id::text = $1 AND source = 'event' AND kind = 'special'`, f.user)
	if common+special != 3 || special < 1 {
		t.Fatalf("event chests: common=%d special=%d", common, special)
	}
	var cost int
	f.conn.Get(&cost, `SELECT COALESCE(SUM(cost),0) FROM user_chests WHERE user_id::text = $1`, f.user)
	if cost != 0 {
		t.Fatalf("an event chest must not spend points: cost %d", cost)
	}
}

func TestClaimIsRefusedAfterTheEventAndCleanupKeepsClaims(t *testing.T) {
	f := liveFixture(t, tasks3(1))
	f.solve("web", false)
	if _, err := f.svc.Claim(context.Background(), f.user, f.event, 0); err != nil {
		t.Fatal(err)
	}
	f.solve("forensics", false)

	// The event ends: the temporary progress goes, the permanent claim stays, and nothing more can be claimed.
	if _, err := f.conn.Exec(`UPDATE events SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 minute' WHERE id::text = $1`, f.event); err != nil {
		t.Fatal(err)
	}
	if n, err := f.svc.CleanupEnded(context.Background()); err != nil || n < 1 {
		t.Fatalf("cleanup: %d %v", n, err)
	}
	var progress, claims int
	f.conn.Get(&progress, `SELECT COUNT(*) FROM event_task_progress WHERE event_id::text = $1`, f.event)
	f.conn.Get(&claims, `SELECT COUNT(*) FROM event_task_claims WHERE event_id::text = $1`, f.event)
	if progress != 0 || claims != 1 {
		t.Fatalf("after the event: progress=%d claims=%d", progress, claims)
	}
	if _, err := f.svc.Claim(context.Background(), f.user, f.event, 1); err == nil {
		t.Fatal("claimed after the event ended")
	}
	p := f.progress()
	if p.Live || !p.Tasks[0].Claimed || p.Tasks[1].Completed {
		t.Fatalf("progress of an ended event: %+v", p)
	}
}

// An event with no end lasts the Quito day it starts on (the calendar rule).
func TestEventWithoutEndLastsItsQuitoDay(t *testing.T) {
	f := newFixture(t, tasks3(1), "-1 minute", "")
	if !f.progress().Live {
		t.Fatal("an event that started a minute ago must be live")
	}
	// Started 2 days ago with no end: its Quito day is over.
	if _, err := f.conn.Exec(`UPDATE events SET starts_at = now() - interval '2 days' WHERE id::text = $1`, f.event); err != nil {
		t.Fatal(err)
	}
	if f.progress().Live {
		t.Fatal("an endless event from 2 days ago must be over")
	}
}

func TestDeletingTheEventKeepsThePointsAlreadyClaimed(t *testing.T) {
	f := liveFixture(t, tasks3(1))
	f.solve("web", false)
	if _, err := f.svc.Claim(context.Background(), f.user, f.event, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := f.conn.Exec(`DELETE FROM events WHERE id::text = $1`, f.event); err != nil {
		t.Fatal(err)
	}
	var pts int
	f.conn.Get(&pts, `SELECT COALESCE(SUM(points),0) FROM event_task_claims WHERE user_id::text = $1`, f.user)
	if pts != 100 {
		t.Fatalf("points after deleting the event: %d", pts)
	}
}
