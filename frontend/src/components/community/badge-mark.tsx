/* eslint-disable @next/next/no-img-element */
import type { CSSProperties } from 'react';
import { CreatorBadgeArt } from '@/components/creator-unlock/creator-badge';
import { COSMETIC_POOL, CREATOR_BADGE } from '@/components/rewards/cosmetics-catalog';

/** The badge a player wears, drawn small on the corner of an avatar. Nothing when no id is given (no badge
 *  equipped) or the id is unknown, so a player without a badge never shows a placeholder. */
export function BadgeMark({ id, className = '', style }: { id: string | null | undefined; className?: string; style?: CSSProperties }) {
  if (!id) return null;
  if (id === CREATOR_BADGE.id) {
    return (
      <span className={className} style={style} data-testid="author-badge" data-badge={id}>
        <CreatorBadgeArt className="h-full w-full" />
      </span>
    );
  }
  const badge = COSMETIC_POOL.badges.find((b) => b.id === id);
  if (!badge) return null;
  return (
    <img
      src={badge.imageUrl}
      alt={badge.label ? `Insignia ${badge.label}` : 'Insignia'}
      data-testid="author-badge"
      data-badge={id}
      className={`rounded-full object-cover ${className}`}
      style={style}
    />
  );
}
