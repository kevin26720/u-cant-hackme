import { MONO_BOLD } from './events-data';

const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';
const TEXT_16 = 'text-[clamp(10px,0.83vw,16px)] leading-normal';

/** Linux-style terminal window: traffic-light title bar over a black body with
 *  the "$ título" prompt, the description and a numbered requirements list. */
export function EventConsole({
  title,
  description,
  requirements,
}: {
  title: string;
  description: string;
  requirements: string[];
}) {
  return (
    <section aria-label="Consola del evento" className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-[clamp(34px,7.9%,63px)] shrink-0 items-center justify-between rounded-t-[clamp(10px,1.04vw,20px)] px-[clamp(10px,1.1vw,21px)]"
        style={{ background: '#413F50' }}
      >
        <span className="flex items-center gap-[clamp(6px,0.55vw,8px)]" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/dot-rojo.svg" alt="" className="h-[13px] w-[13px]" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/dot-amarillo.svg" alt="" className="h-[13px] w-[13px]" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/dot-verde.svg" alt="" className="h-[13px] w-[13px]" />
        </span>
        <span className="text-[clamp(11px,0.94vw,18px)]" style={{ ...MONO_BOLD, color: '#686B76' }} aria-hidden="true">
          x
        </span>
      </div>

      <div
        className={`min-h-0 flex-1 overflow-y-auto rounded-b-[clamp(10px,1.04vw,20px)] bg-black px-[clamp(8px,0.73vw,14px)] py-[clamp(6px,0.52vw,10px)] ${TEXT_16}`}
        style={{ fontFamily: MONO, color: '#fff' }}
      >
        <p style={{ ...MONO_BOLD, color: '#9BE801' }}>$ {title}</p>
        <p className="mt-[1.2em]">{description}</p>
        <p className="mt-[6.4em]">REQUISITOS DEL EVENTO</p>
        <ol className="mt-[1.2em] list-inside list-decimal">
          {requirements.map((req, i) => (
            <li key={i}>{req}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
