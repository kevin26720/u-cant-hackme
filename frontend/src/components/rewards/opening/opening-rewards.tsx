/* eslint-disable @next/next/no-img-element */
import type { ReactNode } from 'react';
import { BRANCH_INFO, getAllNodes } from '@/components/skill-tree/data';
import { resolveTemplateIds, type TemplateRef } from '@/components/skill-tree/resolve-templates';
import { ICON_IMAGES } from '@/components/skill-tree/skill-node';
import type { SkillNode } from '@/components/skill-tree/types';
import { api } from '@/lib/api';
import type { CrateOpenResult } from '@/lib/types';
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
 * (the "no quedan retos por desbloquear" case: the screen shows the server message instead). The only
 * place that knows the labs response; cosmetics will add their own mapper beside it.
 */
export function rewardFromOpenResult(res: CrateOpenResult, lookup?: ExtraNodeLookup): OpeningReward | null {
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
    note: 'ya está en tu inventario.',
  };
}
