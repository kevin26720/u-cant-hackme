package cosmetics

import (
	"context"
	crand "crypto/rand"
	"fmt"
	"math/big"

	"github.com/jmoiron/sqlx"
)

// Intn returns a number in [0, n). The server always draws with SecureIntn; tests inject their own.
type Intn func(n int) int

// SecureIntn is a uniform number in [0, n) from the operating system's CSPRNG (crypto/rand). The client
// never takes part in a draw.
func SecureIntn(n int) int {
	if n <= 1 {
		return 0
	}
	v, err := crand.Int(crand.Reader, big.NewInt(int64(n)))
	if err != nil {
		panic(fmt.Sprintf("crypto/rand unavailable: %v", err))
	}
	return int(v.Int64())
}

// CategoryOrder is the fixed order in which ChestOdds is walked, so the same random number always
// lands on the same category.
var CategoryOrder = []string{Avatar, Banner, Badge, Nickname, ExtraChallenge}

// ChestOdds are the chances, in percent, of each reward category per chest kind ("common" and "special",
// the same names as flags.ChestCommon / flags.ChestSpecial). Each chest sums 100.
var ChestOdds = map[string]map[string]int{
	"common":  {Avatar: 20, Banner: 20, Badge: 20, Nickname: 30, ExtraChallenge: 10},
	"special": {Avatar: 15, Banner: 15, Badge: 15, Nickname: 25, ExtraChallenge: 30},
}

// RarityWeight weighs the draw of an item inside its category (common is the most likely).
var RarityWeight = map[string]int{RarityCommon: 50, RarityRare: 30, RarityEpic: 15, RarityLegendary: 5}

// ValidateOdds checks that every chest's odds are positive and add up to exactly 100.
func ValidateOdds() error {
	for kind, odds := range ChestOdds {
		sum := 0
		for _, c := range CategoryOrder {
			w, ok := odds[c]
			if !ok || w <= 0 {
				return fmt.Errorf("chest %s: category %s has no positive odds", kind, c)
			}
			sum += w
		}
		if sum != 100 || len(odds) != len(CategoryOrder) {
			return fmt.Errorf("chest %s: odds sum %d over %d categories, want 100 over %d", kind, sum, len(odds), len(CategoryOrder))
		}
	}
	return nil
}

// RollCategory draws the reward category of a chest. `available` says which categories still have
// something to give this player. With all of them available the chances are exactly ChestOdds; when one
// is exhausted its share is spread over the rest in proportion to their own odds (a controlled
// re-roll). It returns "" when nothing is available or the kind is unknown.
func RollCategory(kind string, available map[string]bool, intn Intn) string {
	odds, ok := ChestOdds[kind]
	if !ok {
		return ""
	}
	total := 0
	for _, c := range CategoryOrder {
		if available[c] {
			total += odds[c]
		}
	}
	if total <= 0 {
		return ""
	}
	r := intn(total)
	for _, c := range CategoryOrder {
		if !available[c] {
			continue
		}
		if r < odds[c] {
			return c
		}
		r -= odds[c]
	}
	return ""
}

// Reward is the cosmetic a chest gave, as the API returns it.
type Reward struct {
	ID       string `db:"id" json:"id"`
	Category string `db:"category" json:"category"`
	Name     string `db:"name" json:"name"`
	Rarity   string `db:"rarity" json:"rarity"`
	Asset    string `db:"asset" json:"asset"`
	// Label is the text of an apodo ("BÚHO"); empty for the other categories.
	Label string `db:"label" json:"label"`
}

const eligible = `FROM cosmetic_catalog c
	WHERE c.is_active AND c.droppable AND c.category <> 'extra_challenge'
	AND NOT EXISTS (SELECT 1 FROM user_cosmetics u WHERE u.user_id::text = $1 AND u.cosmetic_id = c.slug)`

// AvailableCategories says which wearable categories still have an item this player can win (active,
// droppable and not yet owned). extra_challenge is not here: labs decides it from the skill tree.
func AvailableCategories(ctx context.Context, q sqlx.QueryerContext, userID string) (map[string]bool, error) {
	var cats []string
	if err := sqlx.SelectContext(ctx, q, &cats, `SELECT DISTINCT c.category `+eligible, userID); err != nil {
		return nil, err
	}
	out := map[string]bool{}
	for _, c := range cats {
		out[c] = true
	}
	return out, nil
}

// pickByRarity chooses an index with the weights of each rarity.
func pickByRarity(rarities []string, intn Intn) int {
	total := 0
	for _, r := range rarities {
		total += rarityWeight(r)
	}
	if total <= 0 {
		return 0
	}
	roll := intn(total)
	for i, r := range rarities {
		w := rarityWeight(r)
		if roll < w {
			return i
		}
		roll -= w
	}
	return len(rarities) - 1
}

func rarityWeight(r string) int {
	if w, ok := RarityWeight[r]; ok {
		return w
	}
	return RarityWeight[RarityCommon]
}

// DrawItem picks one item the player does not own in `category` (weighted by rarity) and grants it, all
// inside the caller's transaction. Concurrent openings of one player must be serialised by the caller
// (labs locks the user row), so the same item cannot be given twice; the primary key of user_cosmetics is
// the last guard. It returns nil, nil when the category has nothing left.
func DrawItem(ctx context.Context, tx *sqlx.Tx, userID, category string, intn Intn) (*Reward, error) {
	var rows []Reward
	if err := tx.SelectContext(ctx, &rows, `SELECT c.slug AS id, c.category, c.name, c.rarity, c.asset, COALESCE(c.meta->>'label', '') AS label `+
		eligible+` AND c.category = $2 ORDER BY c.sort_order, c.slug`, userID, category); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	rarities := make([]string, len(rows))
	for i, r := range rows {
		rarities[i] = r.Rarity
	}
	won := rows[pickByRarity(rarities, intn)]
	res, err := tx.ExecContext(ctx, `INSERT INTO user_cosmetics (user_id, cosmetic_id, source) VALUES ($1, $2, 'chest') ON CONFLICT DO NOTHING`, userID, won.ID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, fmt.Errorf("cosmetic %s was already owned", won.ID)
	}
	return &won, nil
}
