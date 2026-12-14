import type { CrateType, EventTaskConfig } from '@/lib/types';

/**
 * The tasks of an event, as text and as form options. Every event has exactly 3 (TASKS_PER_EVENT) and
 * today there is a single kind of task, "solve challenges"; `kind` travels with each task so other kinds
 * can be added later without touching the rest.
 */
export const TASKS_PER_EVENT = 3;
export const MAX_REQUIRED = 10;
export const MAX_POINTS = 1000;

export const TASK_CATEGORIES: { id: EventTaskConfig['category']; label: string }[] = [
  { id: 'web', label: 'web' },
  { id: 'forensics', label: 'forense' },
  { id: 'crypto', label: 'cripto' },
];

export const TASK_SOURCES: { id: EventTaskConfig['source']; label: string }[] = [
  { id: 'any', label: 'ambos' },
  { id: 'official', label: 'oficial' },
  { id: 'community', label: 'comunitario' },
];

export const TASK_REWARDS: { id: EventTaskConfig['reward']; label: string; detail: string }[] = [
  { id: 'mystery', label: 'cofre misterioso', detail: '80 % común · 20 % especial' },
  { id: 'common', label: 'cofre común asegurado', detail: 'siempre común' },
  { id: 'special', label: 'cofre especial asegurado', detail: 'siempre especial' },
];

/** The three tasks a new event starts with (the server applies the same ones when none are sent). */
export function defaultTasks(): EventTaskConfig[] {
  return TASK_CATEGORIES.map((c) => ({
    kind: 'solve_challenges',
    category: c.id,
    source: 'any',
    required: 1,
    points: 100,
    reward: 'mystery',
  }));
}

export const categoryLabel = (id: string): string => TASK_CATEGORIES.find((c) => c.id === id)?.label ?? id;
export const sourceLabel = (id: string): string => TASK_SOURCES.find((s) => s.id === id)?.label ?? id;
export const rewardLabel = (id: string): string => TASK_REWARDS.find((r) => r.id === id)?.label ?? id;

/** "Resuelve 2 retos de forense (comunitarios)". */
export function taskPrompt(t: Pick<EventTaskConfig, 'category' | 'source' | 'required'>): string {
  const many = t.required !== 1;
  const origin = t.source === 'official' ? (many ? 'oficiales' : 'oficial') : t.source === 'community' ? (many ? 'comunitarios' : 'comunitario') : '';
  return `Resuelve ${t.required} ${many ? 'retos' : 'reto'} de ${categoryLabel(t.category)}${origin ? ` (${origin})` : ''}`;
}

/** The chests a set of claimed tasks gave, in task order. */
export function chestsOf(tasks: { chest?: CrateType }[]): CrateType[] {
  return tasks.flatMap((t) => (t.chest ? [t.chest] : []));
}
