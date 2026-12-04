import type { UploadEligibility } from '@/lib/types';

/**
 * The milestone itself: the same threshold the backend uses to open challenge uploads (points OR
 * solved challenges). Deliberately NOT `eligibility.allowed`, which also turns false for temporary
 * reasons (quota full, a review in progress, daily limit) that are not about the milestone. Admins have
 * no threshold, so there is nothing to celebrate.
 */
export function meetsCreatorThreshold(e: Pick<UploadEligibility, 'admin' | 'points' | 'solved' | 'min_points' | 'min_solved'>): boolean {
  if (e.admin) return false;
  return e.points >= e.min_points || e.solved >= e.min_solved;
}

/** What this browser remembers per account: below the threshold at the last look, or already celebrated. */
export type CreatorMark = 'below' | 'seen' | null;

export interface CreatorDecision {
  /** Show the unlock celebration now (once the screen is free of other animations). */
  celebrate: boolean;
  /** The mark to store after this look (null = leave it as it is). */
  next: CreatorMark;
}

/**
 * Celebrate only on the real transition: the player was seen BELOW the threshold and now meets it.
 *  - never seen before and already above (an existing creator, or a cleared browser): remember it
 *    silently — nothing to celebrate, and no surprise pop-up for people who unlocked it long ago;
 *  - already celebrated: never again (a reload, another tab, a later visit).
 */
export function decideCreatorUnlock(mark: CreatorMark, met: boolean): CreatorDecision {
  if (mark === 'seen') return { celebrate: false, next: null };
  if (!met) return { celebrate: false, next: 'below' };
  if (mark === 'below') return { celebrate: true, next: null };
  return { celebrate: false, next: 'seen' };
}

const key = (userId: string) => `creator-unlock:${userId}`;

export function readCreatorMark(userId: string): CreatorMark {
  try {
    const v = window.localStorage.getItem(key(userId));
    return v === 'below' || v === 'seen' ? v : null;
  } catch {
    return null;
  }
}

export function writeCreatorMark(userId: string, mark: Exclude<CreatorMark, null>): void {
  try {
    window.localStorage.setItem(key(userId), mark);
  } catch {
    // Storage blocked: the celebration may repeat on a later visit, which is harmless.
  }
}
