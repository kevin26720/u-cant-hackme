/* eslint-disable @next/next/no-img-element */
import type { ReactNode } from 'react';
import { BRANCH_INFO, getAllNodes } from '@/components/skill-tree/data';
import { resolveTemplateIds, type TemplateRef } from '@/components/skill-tree/resolve-templates';
import { ICON_IMAGES } from '@/components/skill-tree/skill-node';
import type { SkillNode } from '@/components/skill-tree/types';
import { api } from '@/lib/api';
import type { CosmeticRarity, CrateOpenResult } from '@/lib/types';
import { MONO_BOLD } from '../rewards-data';
import type { OpeningReward } from './opening-types';

/** Receives the reward and the colour to paint it with; returns the artwork + texts of the card. */
export type RewardPresenter = (reward: OpeningReward, color: string) => ReactNode;

function GenericBody({ reward, color }: { reward: OpeningReward; color: string }) {
  return (
    <>
      {reward.image && (
        <img
          src={reward.image}
          alt=""
          aria-hidden="true"
          className="h-24 w-24 object-contain"
          style={{ filter: `drop-shadow(0 0 10px ${color}B3)` }}
        />
      )}
      <p className="mt-2 w-full break-words text-lg font-bold text-white" style={MONO_BOLD}>
        {reward.title}
      </p>
      {reward.subtitle && (
        <p className="text-xs lowercase" style={{ ...MONO_BOLD, color }}>
          {reward.subtitle}
        </p>
      )}
    </>
  );
}

/**
 * Presenters by reward type. Register a new kind here (a banner shows a wide preview, an avatar a round
 * one…) and nothing else changes; an unregistered type uses GenericBody.
 */
export const REWARD_PRESENTERS: Record<string, RewardPresenter> = {
  'extra-challenge': (reward, color) => (
    <>
      <img
        src={reward.image ?? '/nodo.png'}
        alt=""
        aria-hidden="true"
        className="h-28 w-28 object-contain"
        style={{ filter: `drop-shadow(0 0 12px ${color}CC)` }}
      />
      <p className="mt-2 w-full break-words text-lg font-bold text-white" style={MONO_BOLD}>
        {reward.title}
      </p>
      <p className="text-xs lowercase" style={{ ...MONO_BOLD, color }}>
        reto extra{reward.subtitle ? ` · ${reward.subtitle}` : ''}
      </p>
    </>
  ),
};

/** Colour and name of each rarity, for the card of a cosmetic (sentence case, as the rest of the texts). */
const RARITY_COLOR: Record<CosmeticRarity, string> = { common: '#9CA3AF', rare: '#38BDF8', epic: '#A78BFA', legendary: '#FBBF24' };
const RARITY_LABEL: Record<CosmeticRarity, string> = { common: 'Común', rare: 'Rara', epic: 'Épica', legendary: 'Legendaria' };

function CosmeticTexts({ reward, color }: { reward: OpeningReward; color: string }) {
  return (
    <>
      <p className="mt-2 w-full break-words text-lg font-bold text-white" style={MONO_BOLD}>
        {reward.title}
      </p>
      {reward.subtitle && (
        <p className="text-xs" style={{ ...MONO_BOLD, color }}>
          {reward.subtitle}
        </p>
      )}
    </>
  );
}

/** Round artwork (avatar, insignia) with the rarity's ring. */
const roundPresenter: RewardPresenter = (reward, color) => (
  <>
    {reward.image && (
      <img
        src={reward.image}
        alt=""
        aria-hidden="true"
        className="h-28 w-28 rounded-full object-cover"
        style={{ border: `4px solid ${color}`, boxShadow: `0 0 18px ${color}B3` }}
      />
    )}
    <CosmeticTexts reward={reward} color={color} />
  </>
);

REWARD_PRESENTERS.avatar = roundPresenter;
REWARD_PRESENTERS.badge = roundPresenter;
REWARD_PRESENTERS.banner = (reward, color) => (
  <>
    {reward.image && (
      <img
        src={reward.image}
        alt=""
        aria-hidden="true"
        className="h-20 w-full rounded-lg object-cover"
        style={{ border: `2px solid ${color}`, boxShadow: `0 0 14px ${color}99` }}
      />
    )}
    <CosmeticTexts reward={reward} color={color} />
  </>
);
REWARD_PRESENTERS.nickname = (reward, color) => (
  <>
    <p
      className="w-full break-words border-b-2 pb-1 text-2xl font-bold text-white"
      style={{ ...MONO_BOLD, borderColor: color, textShadow: `0 0 18px ${color}` }}
    >
      {reward.title}
    </p>
    {reward.subtitle && (
      <p className="mt-2 text-xs" style={{ ...MONO_BOLD, color }}>
        {reward.subtitle}
      </p>
    )}
  </>
);

/** Label above the card for each reward type (generic when unknown). */
const TYPE_LABEL: Record<string, string> = {
  'extra-challenge': 'nuevo reto extra',
  banner: 'nuevo estandarte',
  avatar: 'nuevo avatar',
  nickname: 'nuevo apodo',
  badge: 'nueva insignia',
};
export const rewardTypeLabel = (type: string) => TYPE_LABEL[type] ?? 'nueva recompensa';

/** The card that holds the reward in the reveal. */
export function RewardBody({ reward, fallbackColor }: { reward: OpeningReward; fallbackColor: string }) {
  const color = reward.color ?? fallbackColor;
  const presenter = REWARD_PRESENTERS[reward.type];
  return <>{presenter ? presenter(reward, color) : <GenericBody reward={reward} color={color} />}</>;
}

/** Map nodes of the extra challenges by the id of the lab they run, to borrow their portrait and colour. */
export type ExtraNodeLookup = (templateId: string) => SkillNode | undefined;

/**
 * Asks the same unlock list the map and the inventory read and links each extra node to its lab, so a
 * freshly unlocked challenge shows with the portrait it will have in the inventory. Never throws: without
 * it the reward still shows, with the generic artwork.
 */
export async function loadExtraNodeLookup(): Promise<ExtraNodeLookup> {
  try {
    const templates = (await api.labs.templatesWithUnlocks()) as TemplateRef[];
    const byId = new Map(
      resolveTemplateIds(getAllNodes().filter((n) => n.isExtra), templates)
        .filter((n) => n.templateId)
        .map((n) => [n.templateId as string, n]),
    );
    return (id) => byId.get(id);
  } catch {
    return () => undefined;
  }
}

/**
 * Maps what the open-chest endpoint returned to an OpeningReward, or null when the chest gave nothing
 * (the "ya no queda nada por obtener" case: the screen shows the server message instead). The server
 * draws the reward: a cosmetic (`reward`, shown by the presenter of its category) or an extra challenge
 * (`unlocked`, shown with the portrait of its map node).
 */
export function rewardFromOpenResult(res: CrateOpenResult, lookup?: ExtraNodeLookup): OpeningReward | null {
  const r = res.reward;
  if (r) {
    return {
      id: r.id,
      type: r.category,
      title: r.category === 'nickname' && r.label ? r.label : r.name,
      subtitle: RARITY_LABEL[r.rarity],
      image: r.asset || undefined,
      color: RARITY_COLOR[r.rarity],
      note: 'Ya está en tu inventario.',
    };
  }
  const u = res.unlocked;
  if (!u) return null;
  const node = lookup?.(u.id);
  const branch = (node?.branch ?? u.category) as keyof typeof BRANCH_INFO | undefined;
  const info = branch ? BRANCH_INFO[branch] : undefined;
  return {
    id: u.id,
    type: 'extra-challenge',
    title: node?.title ?? u.name,
    subtitle: info?.label ?? u.category,
    image: node ? (node.image ?? ICON_IMAGES[node.icon]) : undefined,
    color: node?.color ?? info?.color,
    note: 'Ya está en tu inventario.',
  };
}
