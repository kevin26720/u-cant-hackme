import { MONO_BOLD } from './events-data';
import type { EventTask } from './event-detail-data';
import { TaskCard } from './task-card';

/** Right column: "TAREAS" title, the stacked task cards and the wide
 *  "RECOGER TODO" button at the bottom. */
export function EventTasksPanel({ tasks }: { tasks: EventTask[] }) {
  return (
    <section aria-label="Tareas" className="flex min-h-0 w-[34%] shrink-0 flex-col gap-[clamp(8px,1.5vh,20px)]">
      <h2
        className="shrink-0 text-[clamp(18px,2.08vw,40px)] leading-none text-white"
        style={{ ...MONO_BOLD, textShadow: '0 2px 10px #0147AD' }}
      >
        TAREAS
      </h2>

      <div className="flex min-h-0 flex-1 flex-col gap-[clamp(10px,3vh,24px)] overflow-y-auto px-[clamp(6px,0.7vw,13px)] pt-[clamp(8px,0.85vw,16px)]">
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} />
        ))}
      </div>

      <button
        type="button"
        className="flex h-[clamp(32px,5.1vh,41px)] shrink-0 items-center justify-center gap-2 rounded-full text-[clamp(11px,1.04vw,20px)] transition-opacity hover:opacity-90"
        style={{ ...MONO_BOLD, background: '#9BE801', color: '#0C1222' }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/eventos/recoger-checks.svg" alt="" aria-hidden="true" className="h-[clamp(18px,1.56vw,30px)] w-[clamp(18px,1.56vw,30px)]" />
        RECOGER TODO
      </button>
    </section>
  );
}
