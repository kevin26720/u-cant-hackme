/* eslint-disable @next/next/no-img-element */
import type { ReactNode } from 'react';
import { withAlpha } from '@/lib/skill-tree-theme';
import {
  MONO_BOLD,
  REWARD_COLORS,
  TEXT_24,
  TEXT_36,
  type BannerReward,
  type ExtraChallengeReward,
  type NicknameReward,
  type RoundReward,
} from './rewards-data';

/** Green circular check — marks the badge / avatar / nickname currently in use. */
function ActiveCheck({ className, src = '/recompensas/check-activo.svg' }: { className: string; src?: string }) {
  return <img src={src} alt="Seleccionado" className={className} />;
}

/** RETOS EXTRAS item: the challenge's node portrait from /mapa (not a flat square image) with its
 *  title and, below, the category in the branch colour. The portrait takes all the height the title and
 *  category leave, so the item fills its cell instead of sitting small in the middle. */
export function ExtraChallengeItem({ item }: { item: ExtraChallengeReward }) {
  return (
    <article
      className="flex aspect-[233/202] flex-col items-center gap-[3%] px-[5%] py-[6%] text-center"
      style={{ background: REWARD_COLORS.base }}
    >
      <img
        src={item.image}
        alt=""
        aria-hidden="true"
        className="min-h-0 w-full flex-1 object-contain"
        style={{ filter: `drop-shadow(0 0 8px ${withAlpha(item.color, 0.7)})` }}
      />
      <p className={`${TEXT_24} w-full truncate text-white`} style={MONO_BOLD} title={item.title}>
        {item.title}
      </p>
      <p className="text-[clamp(11px,1vw,19px)] leading-none lowercase" style={{ ...MONO_BOLD, color: item.color }}>
        {item.category}
      </p>
    </article>
  );
}

/** ESTANDARTES item: wide banner inside the yellow-orange rounded frame. */
export function BannerItem({ item }: { item: BannerReward }) {
  return (
    <div
      className="aspect-[1562/251] w-full overflow-hidden rounded-[clamp(28px,4.7vw,90px)] border-[4px] border-[#FDB813]"
      style={{ background: REWARD_COLORS.base }}
    >
      <img src={item.imageUrl} alt="Estandarte" className="h-full w-full object-cover" />
    </div>
  );
}

/** INSIGNIAS / AVATAR item: round artwork, optional caption, and the green
 *  check on its top-right corner while `isSelected`. */
export function RoundRewardItem({
  item,
  isSelected,
  framed = false,
  art,
  onSelect,
}: {
  item: RoundReward;
  isSelected: boolean;
  /** Vector artwork shown instead of `item.imageUrl` (the Creador badge). */
  art?: ReactNode;
  /** Avatars carry the 4px yellow ring; badges are bare artwork. */
  framed?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className="group flex w-full flex-col items-center focus-visible:outline-none"
    >
      <span className="relative block aspect-square w-full">
        {art ? (
          <span className="block h-full w-full rounded-full transition-transform group-hover:scale-[1.02] group-focus-visible:ring-2 group-focus-visible:ring-[#9BE801]">
            {art}
          </span>
        ) : (
          <img
            src={item.imageUrl}
            alt={item.label}
            className={`h-full w-full rounded-full object-cover transition-transform group-hover:scale-[1.02] group-focus-visible:ring-2 group-focus-visible:ring-[#9BE801] ${framed ? 'border-[4px] border-[#FDB813]' : ''}`}
          />
        )}
        {isSelected && (
          <ActiveCheck className="absolute -right-[2%] -top-[7%] h-[36%] w-[36%]" />
        )}
      </span>
      {item.sublabel && (
        <span className={`${TEXT_24} mt-[clamp(6px,0.8vw,15px)] text-center text-white`} style={MONO_BOLD}>
          {item.label}
          <br />
          {item.sublabel}
        </span>
      )}
    </button>
  );
}

/** APODOS item: glowing white label on a 1px neon-green underline. */
export function NicknameItem({
  item,
  isSelected,
  onSelect,
}: {
  item: NicknameReward;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className="relative flex h-full w-full items-center justify-center border-b border-[#9BE801] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
    >
      <span className={`${TEXT_36} text-white`} style={{ ...MONO_BOLD, textShadow: '0 2px 26px #00ABDD' }}>
        {item.label}
      </span>
      {isSelected && (
        <ActiveCheck
          src="/recompensas/apodo-check.svg"
          className="absolute -top-[28%] right-[3%] h-[clamp(24px,2.6vw,50px)] w-[clamp(24px,2.6vw,50px)]"
        />
      )}
    </button>
  );
}
