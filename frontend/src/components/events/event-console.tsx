import { MONO_BOLD } from './events-data';

const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';
const TEXT_16 = 'text-[clamp(15px,1.55vw,32px)] leading-relaxed';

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
        className="flex h-[clamp(44px,8.5%,80px)] shrink-0 items-center justify-between rounded-t-[clamp(10px,1.04vw,20px)] px-[clamp(10px,1.1vw,21px)]"
        style={{ background: '#413F50' }}
      >
        <span className="flex items-center gap-[clamp(6px,0.55vw,8px)]" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/dot-rojo.svg" alt="" className="h-[clamp(14px,1.25vw,24px)] w-[clamp(14px,1.25vw,24px)]" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/dot-amarillo.svg" alt="" className="h-[clamp(14px,1.25vw,24px)] w-[clamp(14px,1.25vw,24px)]" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/eventos/dot-verde.svg" alt="" className="h-[clamp(14px,1.25vw,24px)] w-[clamp(14px,1.25vw,24px)]" />
        </span>
        <span className="text-[clamp(15px,1.5vw,28px)]" style={{ ...MONO_BOLD, color: '#686B76' }} aria-hidden="true">
          x
        </span>
      </div>

      <div
        className={`min-h-0 flex-1 overflow-y-auto rounded-b-[clamp(10px,1.04vw,20px)] bg-black px-[clamp(12px,1.1vw,22px)] py-[clamp(10px,0.9vw,18px)] ${TEXT_16}`}
        style={{ fontFamily: MONO, color: '#fff' }}
      >
        <p style={{ ...MONO_BOLD, color: '#9BE801' }}>$ {title}</p>
        <p className="mt-[1.2em]">{description}</p>
        {requirements.length > 0 && (
          <>
            <p className="mt-[3.2em]">REQUISITOS DEL EVENTO</p>
            <ol className="mt-[1.2em] list-inside list-decimal">
              {requirements.map((req, i) => (
                <li key={i}>{req}</li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}
