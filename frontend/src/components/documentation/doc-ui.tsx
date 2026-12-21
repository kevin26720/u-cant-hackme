import type { ReactNode } from 'react';
import { FIGMA } from '@/components/skill-tree/app-shell';

/** Building blocks shared by the sections of /documentation (doc-sections.tsx, doc-legal-sections.tsx). */

export const TEXT = '#C8CBD3';

/** One block of the page: anchor target, green-edged heading and the content. The heading is the section's name. */
export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 border-b py-10 first:pt-2 last:border-b-0" style={{ borderColor: FIGMA.edge }}>
      <h2 id={`${id}-title`} className="font-terminal text-2xl font-bold" style={{ color: FIGMA.accent }}>
        {title}
      </h2>
      <div className="mt-4 space-y-4 text-base leading-relaxed" style={{ color: TEXT }}>
        {children}
      </div>
    </section>
  );
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border p-5 ${className}`} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
      {children}
    </div>
  );
}

export function SubTitle({ children }: { children: ReactNode }) {
  return <h3 className="pt-2 font-terminal text-lg font-bold text-white">{children}</h3>;
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-[#9BE801]">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}

/** A key of the keyboard, for the shortcuts. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border px-1.5 py-0.5 font-terminal text-sm font-bold" style={{ borderColor: FIGMA.accent, color: FIGMA.accent }}>
      {children}
    </kbd>
  );
}

/** Inline emphasis: white and bold against the grey body text. */
export function Strong({ children }: { children: ReactNode }) {
  return <strong className="text-white">{children}</strong>;
}
