package models

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// Task kinds, categories, sources and rewards an event task may use. Only TaskSolveChallenges exists
// today; Kind is stored so other kinds can be added later without a new column.
const (
	TaskSolveChallenges = "solve_challenges"

	TaskSourceOfficial  = "official"
	TaskSourceCommunity = "community"
	TaskSourceAny       = "any"

	TaskRewardMystery = "mystery" // 80 % common chest, 20 % special chest
	TaskRewardCommon  = "common"
	TaskRewardSpecial = "special"
)

// EventTasksPerEvent is how many tasks every event has.
const EventTasksPerEvent = 3

// EventTask is the configuration of one task of an event: "solve Required challenges of Category from
// Source" and what it pays (Points plus a chest, Reward).
type EventTask struct {
	Kind     string `json:"kind" enums:"solve_challenges" example:"solve_challenges"`
	Category string `json:"category" enums:"web,forensics,crypto" example:"web"`
	Source   string `json:"source" enums:"official,community,any" example:"any"`
	Required int    `json:"required" example:"1"`
	Points   int    `json:"points" example:"100"`
	Reward   string `json:"reward" enums:"mystery,common,special" example:"mystery"`
}

// EventTasks is the events.tasks column (jsonb).
type EventTasks []EventTask

func (t *EventTasks) Scan(src any) error {
	var b []byte
	switch v := src.(type) {
	case nil:
		*t = EventTasks{}
		return nil
	case []byte:
		b = v
	case string:
		b = []byte(v)
	default:
		return fmt.Errorf("EventTasks: unsupported type %T", src)
	}
	var out []EventTask
	if err := json.Unmarshal(b, &out); err != nil {
		return err
	}
	if out == nil {
		out = []EventTask{}
	}
	*t = EventTasks(out)
	return nil
}

func (t EventTasks) Value() (driver.Value, error) {
	if t == nil {
		return "[]", nil
	}
	b, err := json.Marshal([]EventTask(t))
	if err != nil {
		return nil, err
	}
	return string(b), nil
}
