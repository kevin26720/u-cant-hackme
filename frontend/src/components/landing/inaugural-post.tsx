'use client';

import { PantherScene } from './panther-scene';

type Lang = 'es' | 'en';

export const INAUGURAL_COPY: Record<Lang, { tag: string; phrase: string; link: string; aria: string }> = {
  es: {
    tag: 'Publicación inaugural',
    phrase: 'U Can\u2019t Hack Me da inicio: laboratorios prácticos donde podrás aprender ciberseguridad.',
    link: 'Conocer la plataforma →',
    aria: 'Una cámara avanza por un túnel de luz, atraviesa cinco nodos del árbol de retos y entra en la boca de la pantera',
  },
  en: {
    tag: 'Inaugural post',
    phrase: 'U Can\u2019t Hack Me kicks off: hands-on labs where you can learn cybersecurity.',
    link: 'Discover the platform →',
    aria: 'A camera flies down a tunnel of light, through five nodes of the challenge tree, and into the panther\u2019s mouth',
  },
};

/** First entry of "Resumen de amenazas": the platform's opening note in the same green card as the news, taller than
 *  a news card to give the scene room, and narrower than the section so it never touches the edges. On the right,
 *  a wide stage (panther-scene.tsx) that replays every 20 s and rests black in between. */
export function InauguralPost({ lang = 'es' }: { lang?: Lang }) {
  const t = INAUGURAL_COPY[lang];
  return (
    <article
      className="mx-auto flex w-full max-w-[1080px] items-center gap-6 border border-green-400/20 bg-[#0d2418] p-5 md:col-span-2"
      data-testid="inaugural-post"
    >
      <div className="min-w-0 md:w-[300px] md:shrink-0">
        <p className="text-sm uppercase tracking-[0.2em] text-green-400/50">{t.tag}</p>
        <p className="mt-2 text-lg font-semibold leading-snug text-green-300">{t.phrase}</p>
        <a href="/documentation" className="mt-3 inline-block text-sm tracking-wide text-green-400/70 hover:text-green-300 hover:underline">
          {t.link}
        </a>
      </div>
      <div className="hidden aspect-[2/1] min-w-0 flex-1 overflow-hidden rounded-md border border-green-400/15 md:block" data-testid="inaugural-stage">
        <PantherScene label={t.aria} />
      </div>
    </article>
  );
}
