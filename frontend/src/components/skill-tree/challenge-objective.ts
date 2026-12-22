import type { SkillNode } from './types';

/** The part of a lab template the objective block needs. */
export interface ObjectiveTemplate {
  delivery_mode?: string | null;
  description?: string | null;
}

/**
 * Text of the "objetivo" block under the mission briefing, or null when the block is not shown.
 *
 * Only for download challenges (forensics and crypto files): their backend description says exactly what to
 * find and the shape of the flag, which the briefing (an anti-spoiler introduction) never says. It is not
 * shown for container labs, whose descriptions often name the vulnerability and the way to exploit it; nor on
 * a locked node; nor when it would repeat what the briefing already shows (community challenges use their
 * description as the briefing).
 */
export function objectiveText(node: SkillNode, template: ObjectiveTemplate | null, locked: boolean): string | null {
  if (!template || locked || template.delivery_mode !== 'download') return null;
  const text = template.description?.trim() ?? '';
  if (!text || text === node.description.trim()) return null;
  return text;
}
