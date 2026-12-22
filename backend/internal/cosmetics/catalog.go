package cosmetics

import (
	"context"
	"fmt"

	"github.com/jmoiron/sqlx"
)

// ExtraChallenge is the fifth reward category: a "reto extra" (a secret lab a chest unlocks). It is not
// a wearable cosmetic, so it is not one of the Equip categories and it has NO rows in cosmetic_catalog:
// the draw takes the locked extras from the live lab list (labs.OpenCrate); only its odds live here.
const ExtraChallenge = "extra_challenge"

// Rarities. They only weigh the draw INSIDE a category (see RarityWeight); the odds between categories
// are the ones in ChestOdds.
const (
	RarityCommon    = "common"
	RarityRare      = "rare"
	RarityEpic      = "epic"
	RarityLegendary = "legendary"
)

// Item is one row of the catalog (table cosmetic_catalog).
type Item struct {
	// Slug is the unique id: the one stored in user_cosmetics and sent to the frontend ("av-m01").
	Slug     string
	Category string
	// Name is the visible name, in sentence case.
	Name   string
	Rarity string
	// Asset is the public path of the artwork ("" for an apodo or an extra challenge).
	Asset string
	// Meta is extra JSON: {"label":"BÚHO"} for an apodo, {"labKey":"…","branch":"…"} for an extra challenge.
	Meta string
	// Droppable says whether a chest may give it. Pantera (everyone has it) and the Creador badge (earned
	// by a milestone) are in the catalog but never dropped.
	Droppable bool
	Sort      int
}

func avatar(slug, name, rarity, file string, sort int) Item {
	return Item{Slug: slug, Category: Avatar, Name: name, Rarity: rarity, Asset: file, Droppable: true, Sort: sort}
}
func banner(slug, name, rarity, file string, sort int) Item {
	return Item{Slug: slug, Category: Banner, Name: name, Rarity: rarity, Asset: file, Droppable: true, Sort: sort}
}
func badge(slug, name, rarity, file string, sort int) Item {
	return Item{Slug: slug, Category: Badge, Name: name, Rarity: rarity, Asset: file, Droppable: true, Sort: sort}
}
func nickname(slug, name, label, rarity string, sort int) Item {
	return Item{Slug: slug, Category: Nickname, Name: name, Rarity: rarity, Meta: fmt.Sprintf(`{"label":%q}`, label), Droppable: true, Sort: sort}
}

// SeedItems is the whole wearable catalog: the ids the frontend already uses (av-1, bn-1, bd-1, nk-pantera,
// bd-creador), the 10 avatars, 10 badges and 10 estandartes of public/{avatars,badges,banners} and the
// 14 apodos. Keep the ids in step with frontend/src/components/rewards/cosmetics-catalog.ts (the jest test
// cosmetics-catalog-sync checks it).
func SeedItems() []Item {
	items := []Item{
		// Avatars.
		avatar("av-1", "Hacker", RarityCommon, "/recompensas/avatar-1.png", 0),
		avatar("av-m01", "Visor", RarityCommon, "/avatars/avatar-01-visor.svg", 1),
		avatar("av-m02", "Máscara violeta", RarityRare, "/avatars/avatar-02-mascara-violeta.svg", 2),
		avatar("av-m03", "Robot ámbar", RarityCommon, "/avatars/avatar-03-robot-ambar.svg", 3),
		avatar("av-m04", "Científico", RarityCommon, "/avatars/avatar-04-cientifico.svg", 4),
		avatar("av-m05", "Terminal de alerta", RarityRare, "/avatars/avatar-05-terminal-alerta.svg", 5),
		avatar("av-m06", "Estudiante", RarityCommon, "/avatars/avatar-06-estudiante.svg", 6),
		avatar("av-m07", "Estudiante con coleta", RarityCommon, "/avatars/avatar-07-estudiante-coleta.svg", 7),
		avatar("av-m08", "Pantera", RarityEpic, "/avatars/avatar-08-pantera.svg", 8),
		avatar("av-m09", "Búho", RarityEpic, "/avatars/avatar-09-buho.svg", 9),
		avatar("av-m10", "Sombra roja", RarityRare, "/avatars/avatar-10-sombra-roja.svg", 10),
		// Estandartes (banners).
		banner("bn-1", "Estandarte del escudo", RarityCommon, "/recompensas/estandarte.png", 0),
		banner("bn-m01", "Zero-day", RarityLegendary, "/banners/banner-01-zero-day.svg", 1),
		banner("bn-m02", "Ciber-forense", RarityRare, "/banners/banner-02-ciber-forense.svg", 2),
		banner("bn-m03", "Cripto", RarityRare, "/banners/banner-03-cripto.svg", 3),
		banner("bn-m04", "Web y explotación", RarityRare, "/banners/banner-04-web-explotacion.svg", 4),
		banner("bn-m05", "Red y VPN", RarityRare, "/banners/banner-05-red-vpn.svg", 5),
		banner("bn-m06", "Blue team", RarityEpic, "/banners/banner-06-blue-team.svg", 6),
		banner("bn-m07", "Red team", RarityEpic, "/banners/banner-07-red-team.svg", 7),
		banner("bn-m08", "Sigilo fantasma", RarityEpic, "/banners/banner-08-sigilo-fantasma.svg", 8),
		banner("bn-m09", "Evento prisma", RarityLegendary, "/banners/banner-09-evento-prisma.svg", 9),
		banner("bn-m10", "UCHM clásico", RarityCommon, "/banners/banner-10-uchm-clasico.svg", 10),
		// Badges (insignias).
		badge("bd-1", "Top 1 de enero de 2026", RarityLegendary, "/recompensas/insignia-top1.png", 0),
		badge("bd-m01", "Captura de banderas", RarityRare, "/badges/badge-01-ctf-flag.svg", 1),
		badge("bd-m02", "Analista forense", RarityRare, "/badges/badge-02-forensic-lens.svg", 2),
		badge("bd-m03", "Descifrador", RarityRare, "/badges/badge-03-crypto.svg", 3),
		badge("bd-m04", "Reconocimiento web", RarityCommon, "/badges/badge-04-web-recon.svg", 4),
		badge("bd-m05", "Tráfico y VPN", RarityCommon, "/badges/badge-05-vpn-traffic.svg", 5),
		badge("bd-m06", "Análisis de logs", RarityCommon, "/badges/badge-06-log-analysis.svg", 6),
		badge("bd-m07", "Defensa y parcheo", RarityRare, "/badges/badge-07-patch-defense.svg", 7),
		badge("bd-m08", "Racha de resolución", RarityEpic, "/badges/badge-08-streak.svg", 8),
		badge("bd-m09", "Primera sangre", RarityEpic, "/badges/badge-09-first-blood.svg", 9),
		badge("bd-m10", "Podio del ranking", RarityLegendary, "/badges/badge-10-podium.svg", 10),
		// Apodos.
		nickname("nk-buho", "Búho", "BÚHO", RarityCommon, 1),
		nickname("nk-decodificador", "El decodificador", "EL DECODIFICADOR", RarityRare, 2),
		nickname("nk-investigador", "Investigador", "INVESTIGADOR", RarityCommon, 3),
		nickname("nk-whitehat", "WhiteHat hacker", "WHITEHAT HACKER", RarityRare, 4),
		nickname("nk-flag-catcher", "Flag catcher", "FLAG CATCHER", RarityRare, 5),
		nickname("nk-unknown", "The unknown", "THE UNKNOWN", RarityLegendary, 6),
		nickname("nk-maestro", "El maestro", "EL MAESTRO", RarityEpic, 7),
		nickname("nk-xor-oracle", "XOR oracle", "XOR ORACLE", RarityEpic, 8),
		nickname("nk-entropy-hunter", "Entropy hunter", "ENTROPY HUNTER", RarityEpic, 9),
		nickname("nk-trace-tracker", "Trace tracker", "TRACE TRACKER", RarityRare, 10),
		nickname("nk-fantasma-root", "Fantasma del root", "FANTASMA DEL ROOT", RarityEpic, 11),
		nickname("nk-centinela", "Centinela", "CENTINELA", RarityCommon, 12),
		nickname("nk-endpointer", "Endpointer", "ENDPOINTER", RarityCommon, 13),
		nickname("nk-zero-day-agent", "Zero-day agent", "ZERO-DAY AGENT", RarityLegendary, 14),
	}
	// Derived, never dropped: everyone has Pantera; the Creador badge follows the Creador status.
	pantera := nickname(DefaultNicknameID, "Pantera", "PANTERA", RarityCommon, 0)
	pantera.Droppable = false
	creador := badge(CreatorBadgeID, "Creador", RarityEpic, "", 99)
	creador.Meta = `{"label":"CREADOR","sublabel":"RETOS PROPIOS"}`
	creador.Droppable = false
	return append(items, pantera, creador)
}

// buildCatalog maps each wearable id to its category (what Equip and Grant validate against).
func buildCatalog() map[string]string {
	m := map[string]string{}
	for _, it := range SeedItems() {
		m[it.Slug] = it.Category
	}
	return m
}

// UpsertItems writes catalog rows. It is idempotent: an existing slug gets its data refreshed but keeps
// its is_active flag, so an admin who switched an item off is not undone by a restart.
func UpsertItems(ctx context.Context, d sqlx.ExecerContext, items []Item) error {
	for _, it := range items {
		meta := it.Meta
		if meta == "" {
			meta = "{}"
		}
		if _, err := d.ExecContext(ctx, `INSERT INTO cosmetic_catalog (slug, category, name, rarity, asset, meta, droppable, sort_order)
			VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
			ON CONFLICT (slug) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, rarity = EXCLUDED.rarity,
				asset = EXCLUDED.asset, meta = EXCLUDED.meta, droppable = EXCLUDED.droppable, sort_order = EXCLUDED.sort_order`,
			it.Slug, it.Category, it.Name, it.Rarity, it.Asset, meta, it.Droppable, it.Sort); err != nil {
			return fmt.Errorf("seed %s: %w", it.Slug, err)
		}
	}
	return nil
}

// SeedCatalog writes the wearable catalog (SeedItems). Call it at startup, after the schema. The code is
// the source of truth for WHICH items exist: a row that is no longer in SeedItems is switched off (a chest
// would otherwise keep giving something Equip rejects and the frontend cannot draw), and the
// extra_challenge rows an earlier version wrote are deleted. is_active of the items still in the code is
// left alone; there is no admin screen for it yet, it is changed with SQL.
func SeedCatalog(ctx context.Context, d sqlx.ExecerContext) error {
	items := SeedItems()
	if err := UpsertItems(ctx, d, items); err != nil {
		return err
	}
	slugs := make([]string, len(items))
	for i, it := range items {
		slugs[i] = it.Slug
	}
	if _, err := d.ExecContext(ctx, `DELETE FROM cosmetic_catalog WHERE category = 'extra_challenge'`); err != nil {
		return fmt.Errorf("remove legacy extra rows: %w", err)
	}
	if _, err := d.ExecContext(ctx, `UPDATE cosmetic_catalog SET is_active = false WHERE is_active AND NOT (slug = ANY($1::text[]))`, slugs); err != nil {
		return fmt.Errorf("switch off retired items: %w", err)
	}
	return nil
}
