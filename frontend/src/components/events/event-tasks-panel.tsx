import { EVENT_COLORS, MONO_BOLD } from './events-data';
import type { EventTask } from './event-detail-data';
import { TaskCard } from './task-card';

/** Right column: "TAREAS" title, the stacked task cards and the wide "RECOGER TODO" button at the
 *  bottom, which collects every completed reward not collected yet (and is off when there is none). */
export function EventTasksPanel({
  tasks,
  busy,
  error,
  onClaim,
  onClaimAll,
}: {
  tasks: EventTask[];
  busy: boolean;
  error: string | null;
  onClaim: (index: number) => void;
  onClaimAll: () => void;
}) {
  const pending = tasks.filter((t) => t.canClaim).length;
  return (
    <section aria-label="Tareas" className="flex min-h-0 w-[34%] shrink-0 flex-col gap-[clamp(10px,1.6vh,22px)]">
      <h2
        className="shrink-0 text-[clamp(24px,2.7vw,52px)] leading-none text-white"
        style={{ ...MONO_BOLD, textShadow: '0 2px 10px #0147AD' }}
      >
        TAREAS
      </h2>

      <div className="flex min-h-0 flex-1 flex-col gap-[clamp(14px,3vh,28px)] overflow-y-auto px-[clamp(8px,0.8vw,16px)] pb-1 pt-[clamp(10px,1vw,20px)]">
        {tasks.length === 0 ? (
          <p className="px-2 pt-2 text-center text-[clamp(16px,1.75vw,34px)] leading-snug" style={{ ...MONO_BOLD, color: EVENT_COLORS.muted }}>
            este evento todavía no tiene tareas
          </p>
        ) : (
          tasks.map((task) => <TaskCard key={task.index} task={task} claiming={busy} onClaim={onClaim} />)
        )}
      </div>

      {error && (
        <p role="alert" className="shrink-0 text-center text-[clamp(14px,1.35vw,26px)] leading-snug" style={{ ...MONO_BOLD, color: '#FF6B6B' }}>
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={onClaimAll}
        disabled={pending === 0 || busy}
        className="flex min-h-[clamp(50px,7vh,76px)] shrink-0 items-center justify-center gap-[clamp(8px,0.8vw,16px)] rounded-full px-4 text-[clamp(16px,1.75vw,34px)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        style={{ ...MONO_BOLD, background: '#9BE801', color: '#0C1222' }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/eventos/recoger-checks.svg" alt="" aria-hidden="true" className="h-[clamp(26px,2.3vw,44px)] w-[clamp(26px,2.3vw,44px)]" />
        RECOGER TODO{pending > 0 ? ` (${pending})` : ''}
      </button>
    </section>
  );
}
