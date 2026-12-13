package events

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"time"

	"github.com/jmoiron/sqlx"

	"ctf-platform/backend/internal/httpx"
	"ctf-platform/backend/internal/models"
)

// Event tasks (Phase 10C). Every event has 3 tasks of one kind today ("solve N challenges of a category
// and origin"). Everybody takes part automatically: there is no sign-up. The map is not touched: the
// only link is Service.RecordSolve, called after a flag is accepted, which can never fail that flag.
//
// Two tables hold what happens:
//   - event_task_progress: temporary and bounded (see the schema). Filled only while the event is live,
//     one row per counted challenge, never more than the task asks for; deleted when the event ends.
//   - event_task_claims: permanent. The reward collected for a task. Its points are added to the ranking
//     and to the redeemable balance, and are never taken back.

// liveSQL is "event e is running now". An event without ends_at lasts the Quito day it starts on, the
// same rule the calendar uses (frontend/src/components/events/events-calendar.ts).
const liveSQL = `e.is_active AND e.starts_at <= now() AND now() < ` + endSQL

// endSQL is the instant an event e stops being live.
const endSQL = `COALESCE(e.ends_at, ((e.starts_at AT TIME ZONE 'America/Guayaquil')::date + 1)::timestamp AT TIME ZONE 'America/Guayaquil')`

var (
	categories = map[string]bool{"web": true, "forensics": true, "crypto": true}
	sources    = map[string]bool{models.TaskSourceOfficial: true, models.TaskSourceCommunity: true, models.TaskSourceAny: true}
	rewards    = map[string]bool{models.TaskRewardMystery: true, models.TaskRewardCommon: true, models.TaskRewardSpecial: true}
)

const (
	maxRequired = 10
	maxPoints   = 1000
	// mysteryCommonOdds is the chance of a common chest in a "mystery" reward; the rest is special.
	mysteryCommonOdds = 0.8
)

// DefaultTasks are the 3 tasks of an event whose creator did not configure them.
func DefaultTasks() models.EventTasks {
	mk := func(category string) models.EventTask {
		return models.EventTask{Kind: models.TaskSolveChallenges, Category: category, Source: models.TaskSourceAny,
			Required: 1, Points: 100, Reward: models.TaskRewardMystery}
	}
	return models.EventTasks{mk("web"), mk("forensics"), mk("crypto")}
}

// ValidateTasks checks the 3 tasks of an event (an empty Kind counts as the only one that exists).
func ValidateTasks(tasks models.EventTasks) (models.EventTasks, error) {
	if len(tasks) != models.EventTasksPerEvent {
		return nil, httpx.BadRequest(fmt.Sprintf("Un evento tiene exactamente %d tareas.", models.EventTasksPerEvent))
	}
	out := make(models.EventTasks, len(tasks))
	for i, t := range tasks {
		if t.Kind == "" {
			t.Kind = models.TaskSolveChallenges
		}
		n := i + 1
		switch {
		case t.Kind != models.TaskSolveChallenges:
			return nil, httpx.BadRequest(fmt.Sprintf("Tarea %d: tipo no válido.", n))
		case !categories[t.Category]:
			return nil, httpx.BadRequest(fmt.Sprintf("Tarea %d: la categoría debe ser web, forensics o crypto.", n))
		case !sources[t.Source]:
			return nil, httpx.BadRequest(fmt.Sprintf("Tarea %d: el origen debe ser official, community o any.", n))
		case t.Required < 1 || t.Required > maxRequired:
			return nil, httpx.BadRequest(fmt.Sprintf("Tarea %d: los retos requeridos van de 1 a %d.", n, maxRequired))
		case t.Points < 0 || t.Points > maxPoints:
			return nil, httpx.BadRequest(fmt.Sprintf("Tarea %d: los puntos van de 0 a %d.", n, maxPoints))
		case !rewards[t.Reward]:
			return nil, httpx.BadRequest(fmt.Sprintf("Tarea %d: la recompensa debe ser mystery, common o special.", n))
		}
		out[i] = t
	}
	return out, nil
}

// RollReward is the chest ("common" or "special") a task reward gives; rnd is a number in [0,1).
func RollReward(reward string, rnd float64) string {
	switch reward {
	case models.TaskRewardCommon:
		return "common"
	case models.TaskRewardSpecial:
		return "special"
	}
	if rnd < mysteryCommonOdds {
		return "common"
	}
	return "special"
}

// Matches reports whether a challenge (its category and whether it is an official one) counts for a task.
func Matches(t models.EventTask, category string, official bool) bool {
	if t.Kind != models.TaskSolveChallenges || t.Category != category {
		return false
	}
	switch t.Source {
	case models.TaskSourceOfficial:
		return official
	case models.TaskSourceCommunity:
		return !official
	}
	return true
}

type Service struct{ db *sqlx.DB }

func NewService(d *sqlx.DB) *Service { return &Service{db: d} }

// lock serialises the work of one user on one event (a claim racing a solve, two claims racing).
func lock(ctx context.Context, tx *sqlx.Tx, userID, eventID string) error {
	_, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "event-tasks:"+eventID+":"+userID)
	return err
}

// RecordSolve counts a challenge the user just solved for the live events' tasks. It writes only while an
// event is live, counts a challenge once per event, for the first task that matches and still needs
// challenges, and stops there: a task never holds more rows than it requires.
func (s *Service) RecordSolve(ctx context.Context, userID, templateID string) error {
	var tpl struct {
		Category string `db:"category"`
		Official bool   `db:"official"`
	}
	if err := s.db.GetContext(ctx, &tpl, `SELECT category, author_id IS NULL AS official FROM lab_templates WHERE id::text = $1`, templateID); err != nil {
		return err
	}
	var live []struct {
		ID    string            `db:"id"`
		Tasks models.EventTasks `db:"tasks"`
	}
	if err := s.db.SelectContext(ctx, &live, `SELECT e.id, e.tasks FROM events e WHERE `+liveSQL+` AND jsonb_array_length(e.tasks) > 0`); err != nil {
		return err
	}
	for _, e := range live {
		if err := s.recordFor(ctx, e.ID, e.Tasks, userID, templateID, tpl.Category, tpl.Official); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) recordFor(ctx context.Context, eventID string, tasks models.EventTasks, userID, templateID, category string, official bool) error {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := lock(ctx, tx, userID, eventID); err != nil {
		return err
	}
	var rows []struct {
		TemplateID string `db:"template_id"`
		Idx        int    `db:"task_idx"`
	}
	if err := tx.SelectContext(ctx, &rows, `SELECT template_id::text AS template_id, task_idx::int AS task_idx FROM event_task_progress
		WHERE event_id::text = $1 AND user_id::text = $2`, eventID, userID); err != nil {
		return err
	}
	counted := map[int]int{}
	for _, r := range rows {
		if r.TemplateID == templateID {
			return nil // already counted in this event
		}
		counted[r.Idx]++
	}
	for i, t := range tasks {
		if counted[i] >= t.Required || !Matches(t, category, official) {
			continue
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO event_task_progress (event_id, user_id, template_id, task_idx)
			VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, eventID, userID, templateID, i); err != nil {
			return err
		}
		break
	}
	return tx.Commit()
}

// CleanupEnded deletes the progress of events that are over or switched off, so nothing lingers and the
// next event starts from zero. Claims are permanent and stay.
func (s *Service) CleanupEnded(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM event_task_progress p USING events e
		WHERE e.id = p.event_id AND (NOT e.is_active OR now() >= `+endSQL+`)`)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// Run cleans up now and then every few minutes until ctx ends.
func (s *Service) Run(ctx context.Context) {
	tick := time.NewTicker(5 * time.Minute)
	defer tick.Stop()
	for {
		if n, err := s.CleanupEnded(ctx); err != nil {
			slog.Warn("event progress cleanup failed", "err", err)
		} else if n > 0 {
			slog.Info("event progress cleaned", "rows", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// PlayerTask is one task as a player sees it.
type PlayerTask struct {
	Index int `json:"index"`
	models.EventTask
	// Solved is how many challenges count so far (never above Required).
	Solved    int  `json:"solved"`
	Completed bool `json:"completed"`
	Claimed   bool `json:"claimed"`
	// Chest is the chest the claim gave ("common" or "special"); empty until claimed or without chest.
	Chest string `json:"chest,omitempty"`
}

// Progress is a player's state in one event.
type PlayerProgress struct {
	EventID       string       `json:"eventId"`
	Live          bool         `json:"live"`
	Tasks         []PlayerTask `json:"tasks"`
	Completed     int          `json:"completed"`
	Claimed       int          `json:"claimed"`
	Total         int          `json:"total"`
	AllClaimed    bool         `json:"allClaimed"`
	PointsClaimed int          `json:"pointsClaimed"`
}

type eventRow struct {
	ID    string            `db:"id"`
	Tasks models.EventTasks `db:"tasks"`
	Live  bool              `db:"live"`
}

func (s *Service) event(ctx context.Context, q sqlx.QueryerContext, id string) (*eventRow, error) {
	var e eventRow
	err := sqlx.GetContext(ctx, q, &e, `SELECT e.id::text AS id, e.tasks, (`+liveSQL+`) AS live FROM events e
		WHERE e.id::text = $1 AND e.is_active`, id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, httpx.NotFound("Event not found")
	}
	return &e, err
}

type claimRow struct {
	Idx    int     `db:"task_idx"`
	Points int     `db:"points"`
	Chest  *string `db:"chest"`
}

func build(e *eventRow, solved map[int]int, claims map[int]claimRow) *PlayerProgress {
	p := &PlayerProgress{EventID: e.ID, Live: e.Live, Tasks: make([]PlayerTask, 0, len(e.Tasks)), Total: len(e.Tasks)}
	for i, t := range e.Tasks {
		tp := PlayerTask{Index: i, EventTask: t, Solved: min(solved[i], t.Required)}
		tp.Completed = tp.Solved >= t.Required
		if c, ok := claims[i]; ok {
			tp.Claimed, tp.Completed = true, true
			tp.Solved = t.Required
			if c.Chest != nil {
				tp.Chest = *c.Chest
			}
			p.Claimed++
			p.PointsClaimed += c.Points
		}
		if tp.Completed {
			p.Completed++
		}
		p.Tasks = append(p.Tasks, tp)
	}
	p.AllClaimed = p.Total > 0 && p.Claimed == p.Total
	return p
}

func (s *Service) load(ctx context.Context, q sqlx.QueryerContext, e *eventRow, userID string) (*PlayerProgress, error) {
	var rows []struct {
		Idx int `db:"task_idx"`
	}
	if err := sqlx.SelectContext(ctx, q, &rows, `SELECT task_idx::int AS task_idx FROM event_task_progress
		WHERE event_id::text = $1 AND user_id::text = $2`, e.ID, userID); err != nil {
		return nil, err
	}
	solved := map[int]int{}
	for _, r := range rows {
		solved[r.Idx]++
	}
	var cl []claimRow
	if err := sqlx.SelectContext(ctx, q, &cl, `SELECT task_idx::int AS task_idx, points, chest::text AS chest FROM event_task_claims
		WHERE event_id::text = $1 AND user_id::text = $2`, e.ID, userID); err != nil {
		return nil, err
	}
	claims := map[int]claimRow{}
	for _, c := range cl {
		claims[c.Idx] = c
	}
	return build(e, solved, claims), nil
}

// Progress returns the player's state in an active event.
func (s *Service) Progress(ctx context.Context, userID, eventID string) (*PlayerProgress, error) {
	if _, err := s.CleanupEnded(ctx); err != nil {
		slog.Warn("event progress cleanup failed", "err", err)
	}
	e, err := s.event(ctx, s.db, eventID)
	if err != nil {
		return nil, err
	}
	return s.load(ctx, s.db, e, userID)
}

// ClaimResult is what a claim paid.
type ClaimResult struct {
	// Points paid by this claim, and the chests it gave ("common" / "special"), one per claimed task.
	Points int      `json:"points"`
	Chests []string `json:"chests"`
	// Claimed lists the tasks (index) this call collected.
	Claimed []int `json:"claimed"`
	// EventCompleted is true when this call collected the last pending task: all 3 are now claimed.
	EventCompleted bool            `json:"eventCompleted"`
	Progress       *PlayerProgress `json:"progress"`
}

// Claim collects the reward of one task (idx >= 0) or of every completed, unclaimed task (idx < 0). It
// only works while the event is live; the UNIQUE on event_task_claims makes a double claim impossible.
func (s *Service) Claim(ctx context.Context, userID, eventID string, idx int) (*ClaimResult, error) {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	e, err := s.event(ctx, tx, eventID)
	if err != nil {
		return nil, err
	}
	if !e.Live {
		return nil, httpx.BadRequest("El evento no está en curso: ya no se pueden reclamar recompensas.")
	}
	if idx >= len(e.Tasks) {
		return nil, httpx.NotFound("Task not found")
	}
	if err := lock(ctx, tx, userID, eventID); err != nil {
		return nil, err
	}
	before, err := s.load(ctx, tx, e, userID)
	if err != nil {
		return nil, err
	}
	res := &ClaimResult{Chests: []string{}, Claimed: []int{}}
	for _, t := range before.Tasks {
		if idx >= 0 && t.Index != idx {
			continue
		}
		if t.Claimed {
			if idx >= 0 {
				return nil, httpx.BadRequest("Esta recompensa ya fue reclamada.")
			}
			continue
		}
		if !t.Completed {
			if idx >= 0 {
				return nil, httpx.BadRequest("La tarea todavía no está completada.")
			}
			continue
		}
		kind := RollReward(t.Reward, rand.Float64())
		if _, err := tx.ExecContext(ctx, `INSERT INTO event_task_claims (event_id, user_id, task_idx, points, chest) VALUES ($1,$2,$3,$4,$5)`,
			eventID, userID, t.Index, t.Points, kind); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO user_chests (user_id, template_id, kind, source) VALUES ($1, NULL, $2, 'event')`,
			userID, kind); err != nil {
			return nil, err
		}
		res.Points += t.Points
		res.Chests = append(res.Chests, kind)
		res.Claimed = append(res.Claimed, t.Index)
	}
	if len(res.Claimed) == 0 {
		return nil, httpx.BadRequest("No hay recompensas pendientes por reclamar.")
	}
	after, err := s.load(ctx, tx, e, userID)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	res.Progress = after
	res.EventCompleted = after.AllClaimed && !before.AllClaimed
	return res, nil
}
