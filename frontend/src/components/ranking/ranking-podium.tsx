/* eslint-disable @next/next/no-img-element */
import {
  INTER_BLACK,
  RANKING_ASSETS,
  RANKING_COLORS,
  cq,
  fs,
  placeColor,
  type RankingPlayer,
} from './ranking-data';

type Place = 1 | 2 | 3;

// Per-place geometry from the frame: block height, name size/offset, medal size.
const PLACES: Record<Place, { block: number; nameSize: number; nameTop: number; medalW: number; medalH: number }> = {
  1: { block: 227, nameSize: 48, nameTop: 18, medalW: 194, medalH: 194 },
  2: { block: 126, nameSize: 32, nameTop: 6, medalW: 110, medalH: 113 },
  3: { block: 126, nameSize: 32, nameTop: 6, medalW: 110, medalH: 113 },
};

function PodiumColumn({ player, place }: { player: RankingPlayer | null; place: Place }) {
  const g = PLACES[place];
  const first = place === 1;

  return (
    <li className="relative flex flex-1 flex-col items-center">
      {/* Avatar sits just above the white block (empty ring while the place is vacant). */}
      {player ? (
        <img
          src={player.avatarUrl ?? RANKING_ASSETS.avatarPodium}
          alt={`Avatar de ${player.name}`}
          className="block rounded-full border-[4px] object-cover"
          style={{
            width: cq(271),
            height: cq(260),
            marginBottom: cq(14),
            borderColor: placeColor(place),
          }}
        />
      ) : (
        <div
          role="img"
          aria-label={`Avatar del puesto ${place}: vacío`}
          className="rounded-full border-[4px] border-dashed border-white/10 bg-white/[0.03]"
          style={{ width: cq(271), height: cq(260), marginBottom: cq(14) }}
        />
      )}

      <div
        className="relative w-full bg-white text-center"
        style={{
          height: cq(g.block),
          // Gold block glows blue; the sides only carry a soft drop shadow.
          boxShadow: first ? '0 0 100px 0 rgba(1,71,173,0.75)' : '0 4px 4px 0 rgba(0,0,0,0.25)',
        }}
      >
        <p
          className="absolute inset-x-0 leading-normal"
          style={{ ...INTER_BLACK, color: RANKING_COLORS.base, fontSize: fs(g.nameSize), top: cq(g.nameTop) }}
        >
          {player?.name}
        </p>
        {/* Medal hangs past the block's bottom edge, as in the frame. */}
        <img
          src={RANKING_ASSETS.medals[place]}
          alt={`Medalla del puesto ${place}`}
          className="absolute left-1/2 -translate-x-1/2 rounded-full object-cover"
          style={{ width: cq(g.medalW), height: cq(g.medalH), bottom: `calc(${cq(34)} * -1)` }}
        />
      </div>
    </li>
  );
}

/** Top-3 podium: 2nd | 1st | 3rd, bottoms aligned, 1st taller. Takes the
 *  first three leaderboard places (index 0 = first); a null place renders an
 *  empty column until the backend fills it. */
export function RankingPodium({ top3 }: { top3: (RankingPlayer | null)[] }) {
  const [first = null, second = null, third = null] = top3;

  return (
    <ol
      aria-label="Podio"
      className="relative z-10 flex items-end"
      style={{ marginLeft: cq(135), width: cq(1482), marginTop: cq(-11), marginBottom: cq(33) }}
    >
      <PodiumColumn player={second} place={2} />
      <PodiumColumn player={first} place={1} />
      <PodiumColumn player={third} place={3} />
    </ol>
  );
}
