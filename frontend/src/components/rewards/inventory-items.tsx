/* eslint-disable @next/next/no-img-element */
import type { ReactNode } from 'react';
import { withAlpha } from '@/lib/skill-tree-theme';
import {
  MONO_BOLD,
  REWARD_COLORS,
  TEXT_24,
  TEXT_CAPTION,
  TEXT_36,
  type BannerReward,
  type ExtraChallengeReward,
  type NicknameReward,
  type RoundReward,
} from './rewards-data';

/** Neon-green outline that marks the cosmetic currently equipped (estandarte, insignia, avatar or apodo):
 *  a solid ring plus a soft glow around the asset's own contour, with a slow pulse (off with "menos
 *  animaciones"). Apply it to the element whose shape is the asset's (round, pill, card). */
const EQUIPPED_CLASS = 'inv-equipped';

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
      <p className={`${TEXT_24} line-clamp-2 w-full break-words text-white`} style={MONO_BOLD} title={item.title}>
        {item.title}
      </p>
      <p className={`${TEXT_CAPTION} lowercase`} style={{ ...MONO_BOLD, color: item.color }}>
        {item.category}
      </p>
    </article>
  );
}

/** ESTANDARTES item: wide banner inside the yellow-orange rounded frame. Click equips it; click again
 *  on the equipped one unequips it. The equipped banner gets the neon-green outline. */
export function BannerItem({ item, isSelected, onSelect }: { item: BannerReward; isSelected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      aria-label={isSelected ? 'Estandarte equipado (clic para desequipar)' : 'Estandarte (clic para equipar)'}
      className={`block aspect-[1562/251] w-full overflow-hidden rounded-[clamp(28px,4.7vw,90px)] border-[4px] border-[#FDB813] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] ${isSelected ? EQUIPPED_CLASS : ''}`}
      style={{ background: REWARD_COLORS.base }}
    >
      <img src={item.imageUrl} alt="" aria-hidden="true" className="h-full w-full object-cover" />
    </button>
  );
}

/** INSIGNIAS / AVATAR item: round artwork and optional caption. Click equips it, click again on the
 *  equipped one unequips it; while `isSelected` the artwork carries the neon-green outline. */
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
          <span className={`block h-full w-full rounded-full transition-transform group-hover:scale-[1.02] group-focus-visible:ring-2 group-focus-visible:ring-[#9BE801] ${isSelected ? EQUIPPED_CLASS : ''}`}>
            {art}
          </span>
        ) : (
          <img
            src={item.imageUrl}
            alt={item.label}
            className={`h-full w-full rounded-full object-cover transition-transform group-hover:scale-[1.02] group-focus-visible:ring-2 group-focus-visible:ring-[#9BE801] ${framed ? 'border-[4px] border-[#FDB813]' : ''} ${isSelected ? EQUIPPED_CLASS : ''}`}
          />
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

/** APODOS item: glowing white label on a 1px neon-green underline; equipped = neon-green outline too. */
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
      className={`relative flex h-full w-full items-center justify-center border-b border-[#9BE801] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801] ${isSelected ? EQUIPPED_CLASS : ''}`}
    >
      <span className={`${TEXT_36} text-white`} style={{ ...MONO_BOLD, textShadow: '0 2px 26px #00ABDD' }}>
        {item.label}
      </span>
    </button>
  );
}
