/* eslint-disable @next/next/no-img-element */
import { ProfileAvatar } from '@/components/profile-avatar';
import {
  INTER_BLACK,
  INTER_ITALIC,
  MONO_BOLD,
  RANKING_COLORS,
  cq,
  fs,
  placeColor,
  type RankingPlayer,
} from './ranking-data';

// Geometry from the two row variants in the frame (artboard px, relative to the content column).
const FEATURED = { height: 251, avatarW: 247, cardLeft: 195, cardW: 1422, pillTop: 31, pillH: 180, pointsSize: 48, numberSize: 96 };
const STANDARD = { height: 163, avatarW: 165, cardLeft: 149, cardW: 1468, pillTop: 16, pillH: 119, pointsSize: 40, numberSize: 64 };

/** One leaderboard place. Places 1–3 (`featured`) are taller, use the large
 *  number, show the "TOP N MENSUAL" line and get their gold / silver / bronze
 *  border; 4–10 use the standard compact variant.
 *
 *  `player` is null while nobody holds that place: the row keeps its exact
 *  geometry but renders as a faint empty slot, with no data at all. */
export function RankingRow({ rank, player, className = '' }: { rank: number; player: RankingPlayer | null; className?: string }) {
  const featured = rank <= 3;
  const g = featured ? FEATURED : STANDARD;
  const color = placeColor(rank);
  const empty = player === null;

  return (
    <li className={`relative ${className}`} style={{ height: cq(g.height) }} aria-label={empty ? `Puesto ${rank}: vacío` : undefined}>
      <span
        className="absolute top-1/2 -translate-y-1/2 text-center leading-none text-white"
        style={{
          ...MONO_BOLD,
          left: cq(9),
          width: cq(126),
          fontSize: fs(g.numberSize),
          textShadow: `0 2px 26px ${RANKING_COLORS.glow}`,
          opacity: empty ? 0.35 : 1,
        }}
      >
        {player?.rankLabel ?? `${rank}.`}
      </span>

      <div
        className={`absolute inset-y-0 overflow-hidden border-[4px] ${empty ? 'border-dashed bg-white/[0.03]' : 'bg-black'}`}
        style={{
          left: cq(g.cardLeft),
          width: cq(g.cardW),
          borderRadius: cq(90),
          borderColor: empty ? 'rgba(255,255,255,0.1)' : color,
          boxShadow: featured && !empty ? `0 0 ${cq(28)} 0 ${color}55` : undefined,
        }}
      >
        {!empty && (
          <>
            {/* The equipped estandarte is the card's background (under a scrim so the text reads);
                without one the card keeps its plain dark fill. */}
            {player.bannerUrl && (
              <>
                <img src={player.bannerUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
                <div aria-hidden="true" className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.4)' }} />
              </>
            )}

            <p
              className="absolute leading-normal text-white"
              style={{ ...INTER_BLACK, left: cq(297), top: cq(16), fontSize: fs(48) }}
            >
              {player.name}
            </p>
            {player.alias && (
              <p
                className="absolute leading-normal text-white"
                style={{ ...INTER_ITALIC, left: cq(297), top: cq(82), fontSize: fs(40) }}
              >
                {player.alias}
              </p>
            )}
            {featured && (
              <p
                className="absolute leading-normal text-white"
                style={{ ...INTER_BLACK, left: cq(297), top: cq(185), fontSize: fs(48) }}
              >
                TOP {rank} MENSUAL
              </p>
            )}
          </>
        )}

        {/* Points pill — filled with the score, or an empty outline waiting for it. */}
        <div
          className={`absolute flex items-center justify-center rounded-full text-center text-white ${
            empty ? 'border border-dashed border-white/10' : 'bg-black'
          }`}
          style={{
            ...INTER_BLACK,
            left: cq(featured ? 1046 : 1087),
            top: cq(g.pillTop),
            width: cq(361),
            height: cq(g.pillH),
            fontSize: fs(g.pointsSize),
            textShadow: `0 0 100px ${RANKING_COLORS.glow}`,
          }}
        >
          {!empty && `${player.points} Pts`}
        </div>
      </div>

      {/* Avatar overlaps the card's left edge, above it — or an empty ring. */}
      {empty ? (
        <div
          role="img"
          aria-label="Avatar vacío"
          className="absolute top-0 z-10 rounded-full border-[4px] border-dashed border-white/10 bg-[#0C1222]"
          style={{ left: cq(135), width: cq(g.avatarW), height: cq(g.height) }}
        />
      ) : (
        <ProfileAvatar
          name={player.name}
          src={player.avatarUrl}
          className="absolute top-0 z-10 border-[4px]"
          style={{ left: cq(135), width: cq(g.avatarW), height: cq(g.height), borderColor: color }}
        />
      )}
    </li>
  );
}
