import type { SkillNode } from './types';

/** The part of a lab template the objective block needs. */
export interface ObjectiveTemplate {
  delivery_mode?: string | null;
  description?: string | null;
}

/** General objective, by delivery mode, for a challenge with no specific one. Every flag is CTF{...}. */
export const GENERAL_OBJECTIVE = {
  download: 'Analiza los archivos del reto hasta dar con la flag y escríbela en el campo de verificación tal como la encuentres. Todas las flags tienen la forma CTF{...}.',
  container: 'Encuentra la flag escondida en el laboratorio y escríbela en el campo de verificación tal como la encuentres. Todas las flags tienen la forma CTF{...}.',
} as const;

/**
 * Text of the "objetivo" block under the mission briefing, or null when the block is not shown (a locked node, or
 * the template is not loaded yet).
 *
 * Download challenges (forensics and crypto files) use their backend description: it says exactly what to find and
 * the shape of the flag, which the briefing (an anti-spoiler introduction) never says. Every other challenge gets
 * the general objective of its delivery mode: container labs, whose descriptions often name the vulnerability and
 * the way to exploit it; and challenges whose description would repeat the briefing (community challenges use
 * their description as the briefing).
 */
export function objectiveText(node: SkillNode, template: ObjectiveTemplate | null, locked: boolean): string | null {
  if (!template || locked) return null;
  if (template.delivery_mode !== 'download') return GENERAL_OBJECTIVE.container;
  const text = template.description?.trim() ?? '';
  if (!text || text === node.description.trim()) return GENERAL_OBJECTIVE.download;
  return text;
}
