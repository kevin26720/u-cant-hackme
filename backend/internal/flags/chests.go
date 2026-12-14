package flags

import (
	"context"
	"math/rand/v2"
)

// The two mystery chests that exist in the platform.
const (
	ChestCommon  = "common"
	ChestSpecial = "special"
)

// chestCommonOdds is the chance (0-1) of a common chest, by lab difficulty, when a challenge is solved
// with its full points; the rest is a special chest. Rule set by the owner (basic 95/5, intermediate
// 75/25, advanced 60/40, expert 25/75). Keep it in step with frontend/src/lib/chest-odds.ts.
var chestCommonOdds = map[string]float64{"easy": 0.95, "medium": 0.75, "hard": 0.60, "insane": 0.25}

// RollChest draws the chest for a difficulty (easy, medium, hard, insane); an unknown one counts as
// easy. rnd is a number in [0,1).
func RollChest(difficulty string, rnd float64) string {
	p, ok := chestCommonOdds[difficulty]
	if !ok {
		p = chestCommonOdds["easy"]
	}
	if rnd < p {
		return ChestCommon
	}
	return ChestSpecial
}

// grantChest gives the user the chest a full-points solve earns and returns its kind. The UNIQUE
// (user, template) makes it one per challenge: if the row already exists nothing is granted ("").
func (s *Service) grantChest(ctx context.Context, userID, templateID string) (string, error) {
	var difficulty string
	if err := s.db.GetContext(ctx, &difficulty, `SELECT difficulty::text FROM lab_templates WHERE id::text = $1`, templateID); err != nil {
		return "", err
	}
	kind := RollChest(difficulty, rand.Float64())
	res, err := s.db.ExecContext(ctx, `INSERT INTO user_chests (user_id, template_id, kind) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, template_id) DO NOTHING`, userID, templateID, kind)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return "", nil
	}
	return kind, nil
}
