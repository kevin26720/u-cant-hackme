'use client';

import Link from 'next/link';
import { MONO_BOLD } from './events-data';
import type { EventTask } from './event-detail-data';

const TEXT_BODY = 'text-[clamp(26px,1.75vw,34px)]';

/** One task: what it asks for, the progress ("1/3 retos"), the "Ir al mapa" link and the reward footer.
 *  When completed a green check circle overhangs the top-right corner and the reward footer becomes a
 *  button: clicking "Recompensa: 100 ptos" collects it. A collected reward shows "reclamada". */
export function TaskCard({ task, claiming, onClaim }: { task: EventTask; claiming: boolean; onClaim: (index: number) => void }) {
  const pct = task.required > 0 ? Math.min(100, Math.round((task.solved / task.required) * 100)) : 0;
  const state = task.isClaimed ? 'reclamada' : task.isCompleted ? 'completada' : 'en progreso';

  const reward = (
    <>
      <span>{task.canClaim ? 'Reclamar:' : 'Recompensa:'}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/eventos/cofre.svg" alt="" aria-hidden="true" className="ml-auto h-[clamp(34px,3vw,58px)] w-[clamp(34px,3vw,58px)] shrink-0" />
      <span className="w-[52%] shrink-0 leading-tight">
        {task.points} ptos
        <span className="mt-0.5 block text-[clamp(22px,1.45vw,30px)]" style={{ fontWeight: 400 }}>
          {task.isClaimed ? 'reclamada ✔' : `+ ${task.chestText}`}
        </span>
      </span>
    </>
  );
  const footerClass = `flex min-h-[clamp(54px,8.6vh,88px)] shrink-0 items-center gap-[clamp(8px,0.8vw,16px)] px-[clamp(12px,1vw,20px)] py-1 text-white ${TEXT_BODY}`;

  return (
    <article
      aria-label={`Tarea ${task.index + 1}: ${state}`}
      className="relative flex min-h-[clamp(160px,25vh,250px)] flex-1 flex-col justify-between"
      style={{ background: '#222B42', boxShadow: `0 0 10px 0 ${task.isClaimed ? '#4A5470' : '#00ABDD'}`, opacity: task.isClaimed ? 0.85 : 1 }}
    >
      {task.isCompleted && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/eventos/tarea-check.svg"
          alt="Tarea completada"
          className="absolute -right-[clamp(8px,0.8vw,16px)] -top-[clamp(10px,1vw,20px)] z-10 h-[clamp(42px,3.6vw,70px)] w-[clamp(42px,3.6vw,70px)]"
        />
      )}

      <p className={`px-[clamp(12px,1vw,20px)] pr-[clamp(24px,2.4vw,46px)] pt-[clamp(10px,1.8vh,18px)] leading-snug text-white ${TEXT_BODY}`} style={MONO_BOLD}>
        {task.prompt}
      </p>

      <div className="flex items-center justify-between gap-[clamp(10px,1vw,20px)] px-[clamp(12px,1vw,20px)] py-[clamp(8px,1.4vh,14px)]">
        <div className="min-w-0 flex-1">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={task.required}
            aria-valuenow={task.solved}
            aria-label={`Retos resueltos: ${task.solved} de ${task.required}`}
            className="h-[clamp(11px,1.9vh,20px)] w-full overflow-hidden rounded-full"
            style={{ background: '#686B76' }}
          >
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: task.isCompleted ? '#9BE801' : '#00ABDD' }} />
          </div>
          <p className="mt-1.5 text-[clamp(24px,1.6vw,32px)] leading-none text-white" style={MONO_BOLD}>
            {task.solved}/{task.required} {task.required === 1 ? 'reto' : 'retos'}
          </p>
        </div>
        <Link
          href="/mapa"
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap hover:underline ${TEXT_BODY}`}
          style={{ ...MONO_BOLD, color: '#9BE801' }}
        >
          Ir al mapa
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/ir-al-reto-chevron.svg" alt="" aria-hidden="true" className="h-[clamp(22px,2vw,38px)] w-[clamp(22px,2vw,38px)]" />
        </Link>
      </div>

      {task.canClaim ? (
        <button
          type="button"
          onClick={() => onClaim(task.index)}
          disabled={claiming}
          aria-label={`Reclamar la recompensa de la tarea ${task.index + 1}: ${task.points} ptos`}
          className={`${footerClass} w-full text-left outline-none ring-inset transition-colors hover:brightness-125 focus-visible:ring-2 focus-visible:ring-[#9BE801] disabled:cursor-wait disabled:opacity-70`}
          style={{ ...MONO_BOLD, background: '#0C1222', boxShadow: 'inset 0 0 0 2px #9BE801' }}
        >
          {reward}
        </button>
      ) : (
        <footer className={footerClass} style={{ ...MONO_BOLD, background: '#0C1222' }}>
          {reward}
        </footer>
      )}
    </article>
  );
}
