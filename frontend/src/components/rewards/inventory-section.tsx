import type { ReactNode } from 'react';
import { MONO_BOLD, REWARD_COLORS, TEXT_36 } from './rewards-data';

/** Dark #222b42 container with the cyan section heading ("RETOS EXTRAS", …). */
export function InventorySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="px-[clamp(8px,0.8vw,15px)] pb-[clamp(14px,1.6vw,30px)] pt-[clamp(8px,0.6vw,11px)]" style={{ background: REWARD_COLORS.panel }}>
      <h3
        className={`${TEXT_36} mb-[clamp(10px,1.4vw,26px)]`}
        style={{ ...MONO_BOLD, color: REWARD_COLORS.cyan, textShadow: '0 2px 4px rgba(0,171,221,0.5)' }}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Faint empty slot marking where a future reward will go. */
export function InventorySlot({ className = '', label }: { className?: string; label: string }) {
  return (
    <div
      role="img"
      aria-label={`${label}: espacio vacío`}
      className={`border border-dashed border-white/10 bg-white/[0.03] ${className}`}
    />
  );
}
