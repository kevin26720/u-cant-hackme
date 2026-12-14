import { formatCountdown, formatQuitoFull } from '@/lib/quito-time';
import type { CrateType, EventProgress } from '@/lib/types';
import type { CalendarEvent } from './events-data';
import { rewardLabel, taskPrompt } from './event-tasks';

export interface EventTask {
  /** 0-2: what the claim endpoints take. */
  index: number;
  /** "Resuelve 2 retos de forense (comunitarios)". */
  prompt: string;
  solved: number;
  required: number;
  /** Done (waiting for its reward, or already collected). */
  isCompleted: boolean;
  isClaimed: boolean;
  /** Completed, not collected and the event is running: the reward can be clicked. */
  canClaim: boolean;
  points: number;
  /** "cofre misterioso" … (the kind of reward configured). */
  chestText: string;
  /** The chest the claim gave, once claimed. */
  chest?: CrateType;
}

export interface EventDetail {
  eventId: string;
  /** Title in the big header. */
  heading: string;
  /** The line over the banner's clock ("El evento terminará en:") and the clock itself. */
  statusLine: string;
  statusValue: string;
  consoleTitle: string;
  description: string;
  requirements: string[];
  /** 0–100: completed tasks out of the event's tasks (0, 33, 67, 100 with 3). */
  progress: number;
  tasks: EventTask[];
}

/**
 * What the detail screen shows for an event, from the event itself, the clock (`nowMs`; Quito time
 * matters only for the labels) and the player's progress on its tasks (`progress`, null until loaded:
 * every task then reads as not started). The platform stores no requirements per event yet, so that
 * list comes out empty rather than invented.
 */
export function buildEventDetail(event: CalendarEvent, nowMs: number | null, progress: EventProgress | null = null): EventDetail {
  let statusLine = 'El evento comenzará en:';
  let statusValue = '—';

  if (nowMs !== null) {
    if (event.status === 'upcoming') {
      statusLine = 'El evento comenzará en:';
      statusValue = formatCountdown(event.startsAt - nowMs);
    } else if (event.status === 'live') {
      if (event.endsAt !== null) {
        statusLine = 'El evento terminará en:';
        statusValue = formatCountdown(event.endsAt - nowMs);
      } else {
        statusLine = 'El evento está en curso';
        statusValue = 'sin fecha de cierre';
      }
    } else {
      statusLine = 'El evento ya terminó';
      statusValue = formatQuitoFull(event.endsAt ?? event.startsAt);
    }
  }

  const tasks: EventTask[] = event.tasks.map((cfg, index) => {
    const p = progress?.tasks.find((t) => t.index === index);
    const isClaimed = p?.claimed ?? false;
    const isCompleted = p?.completed ?? false;
    return {
      index,
      prompt: taskPrompt(cfg),
      solved: p?.solved ?? 0,
      required: cfg.required,
      isCompleted,
      isClaimed,
      canClaim: isCompleted && !isClaimed && (progress?.live ?? false),
      points: cfg.points,
      chestText: rewardLabel(cfg.reward),
      chest: p?.chest,
    };
  });
  const done = tasks.filter((t) => t.isCompleted).length;

  return {
    eventId: event.id,
    heading: event.title.toUpperCase(),
    statusLine,
    statusValue,
    consoleTitle: event.title,
    description: event.description?.trim() || 'Este evento no tiene descripción.',
    requirements: [],
    progress: tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100),
    tasks,
  };
}
