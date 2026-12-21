/* eslint-disable @next/next/no-img-element */
import { ProfileAvatar } from '@/components/profile-avatar';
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

// Per-place geometry from the frame: block height, name size/offset, medal size, and the gap between the avatar and
// the block. The 1st place is a little roomier than the frame (block 227 -> 270, name 18 -> 22, avatar gap 14 -> 30):
// with the frame's numbers its 48 px name ran into the top of the 194 px medal and the avatar sat on the step.
const PLACES: Record<Place, { block: number; nameSize: number; nameTop: number; medalW: number; medalH: number; avatarGap: number }> = {
  1: { block: 270, nameSize: 48, nameTop: 22, medalW: 194, medalH: 194, avatarGap: 30 },
  2: { block: 126, nameSize: 32, nameTop: 6, medalW: 110, medalH: 113, avatarGap: 14 },
  3: { block: 126, nameSize: 32, nameTop: 6, medalW: 110, medalH: 113, avatarGap: 14 },
};

function PodiumColumn({ player, place }: { player: RankingPlayer | null; place: Place }) {
  const g = PLACES[place];
  const first = place === 1;

  return (
    <li className="relative flex flex-1 flex-col items-center">
      {/* Avatar sits just above the white block (empty ring while the place is vacant). */}
      {player ? (
        <ProfileAvatar
          name={player.name}
          src={player.avatarUrl}
          className="block border-[4px]"
          style={{
            width: cq(271),
            height: cq(260),
            marginBottom: cq(g.avatarGap),
            borderColor: placeColor(place),
          }}
        />
      ) : (
        <div
          role="img"
          aria-label={`Avatar del puesto ${place}: vacío`}
          className="rounded-full border-[4px] border-dashed border-white/10 bg-white/[0.03]"
          style={{ width: cq(271), height: cq(260), marginBottom: cq(g.avatarGap) }}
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
      // 33 -> 55: the medals hang 34 below the steps, so with the frame's 33 they touched the first row of the list.
      style={{ marginLeft: cq(135), width: cq(1482), marginTop: 0, marginBottom: cq(55) }}
    >
      <PodiumColumn player={second} place={2} />
      <PodiumColumn player={first} place={1} />
      <PodiumColumn player={third} place={3} />
    </ol>
  );
}
