'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MONO_BOLD } from './events-data';
import type { EventTask } from './event-detail-data';

const TEXT_16 = 'text-[clamp(10px,0.83vw,16px)]';

/** One task: prompt, flag input, "Ir al reto >" link and reward footer.
 *  When `isCompleted` a green check circle overhangs the top-right corner. */
export function TaskCard({ task }: { task: EventTask }) {
  const [flag, setFlag] = useState('');

  return (
    <article
      className="relative flex min-h-[clamp(120px,22.7vh,181px)] flex-1 flex-col justify-between"
      style={{ background: '#222B42', boxShadow: '0 0 10px 0 #00ABDD' }}
    >
      {task.isCompleted && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/eventos/tarea-check.svg"
          alt="Tarea completada"
          className="absolute -right-[clamp(6px,0.7vw,13px)] -top-[clamp(8px,0.85vw,16px)] z-10 h-[clamp(30px,2.6vw,50px)] w-[clamp(30px,2.6vw,50px)]"
        />
      )}

      <p className={`px-3 pt-[clamp(6px,1.4vh,11px)] text-white ${TEXT_16}`} style={MONO_BOLD}>
        Completa el reto <em style={{ fontWeight: 400 }}>{task.challengeName}</em>{' '}
        <span style={{ fontWeight: 400 }}>
          {task.kind === 'flag'
            ? 'y coloca la bandera encontrada:'
            : 'y concatena la bandera encontrada a la del reto anterior:'}
        </span>
      </p>

      <div className="flex items-center justify-between gap-2 px-3 pb-[clamp(6px,1.2vh,12px)]">
        <input
          type="text"
          value={flag}
          onChange={(e) => setFlag(e.target.value)}
          placeholder={task.inputPlaceholder}
          aria-label={`Bandera: ${task.inputPlaceholder}`}
          disabled={task.isCompleted}
          className="h-[clamp(20px,3.6vh,29px)] w-[58%] min-w-0 rounded-full px-[clamp(8px,0.9vw,17px)] text-[clamp(9px,0.73vw,14px)] text-white outline-none placeholder:text-white focus-visible:ring-2 focus-visible:ring-[#9BE801] disabled:opacity-70"
          style={{ ...MONO_BOLD, background: '#686B76' }}
        />
        <Link
          href={task.challengeHref}
          className={`flex shrink-0 items-center gap-0.5 hover:underline ${TEXT_16}`}
          style={{ ...MONO_BOLD, color: '#9BE801' }}
        >
          Ir al reto
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/ir-al-reto-chevron.svg" alt="" aria-hidden="true" className="h-[clamp(14px,1.25vw,24px)] w-[clamp(14px,1.25vw,24px)]" />
        </Link>
      </div>

      <footer
        className={`flex h-[clamp(30px,5.6vh,45px)] shrink-0 items-center gap-2 px-3 text-white ${TEXT_16}`}
        style={{ ...MONO_BOLD, background: '#0C1222' }}
      >
        <span>Recompensa:</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/eventos/cofre.svg" alt="" aria-hidden="true" className="ml-auto h-[clamp(24px,2.1vw,40px)] w-[clamp(24px,2.1vw,40px)] shrink-0" />
        <span className="w-[36%] shrink-0 leading-tight">{task.rewardText}</span>
      </footer>
    </article>
  );
}
