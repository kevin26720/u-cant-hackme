/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { withAlpha } from '@/lib/skill-tree-theme';
import { ICON_IMAGES } from './skill-node';

/** Spanish names of the official challenge icons (the keys of ICON_IMAGES, the artwork of the map's nodes). */
const ICON_LABELS: Record<string, string> = {
  shield: 'escudo',
  eye: 'ojo',
  heart: 'corazón',
  lock: 'candado',
  flag: 'bandera',
  skull: 'calavera',
  key: 'llave',
  gem: 'gema',
  chain: 'cadena',
  node: 'nodo',
  bulb: 'bombilla',
  question: 'interrogación',
};

/** The icon every new community challenge starts with. */
export const DEFAULT_CHALLENGE_ICON = 'node';

/**
 * "Selecciona un ícono para tu reto": a field that opens the list of icons the official challenges use
 * (same artwork as the map's nodes). The list opens in the flow of the form, below the field, instead
 * of floating over it, so the form's own scroll container never clips it.
 */
export function IconPicker({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Escape or a click outside closes the list.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const keys = Object.keys(ICON_IMAGES);
  const current = ICON_IMAGES[value] ? value : DEFAULT_CHALLENGE_ICON;

  return (
    <div ref={rootRef} className="flex flex-col gap-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
      <span id="challenge-icon-label">Selecciona un ícono para tu reto</span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby="challenge-icon-label"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-3 px-3 py-2 text-left text-sm outline-none focus-visible:ring-1"
        style={{
          border: `1px solid ${open ? 'var(--st-accent)' : 'var(--st-border)'}`,
          background: 'var(--st-bg-base)',
          color: 'var(--st-text-primary)',
        }}
      >
        <img src={ICON_IMAGES[current]} alt="" aria-hidden="true" className="h-8 w-8 shrink-0 object-contain" />
        <span className="min-w-0 flex-1 truncate">{ICON_LABELS[current] ?? current}</span>
        <ChevronDown size={16} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-labelledby="challenge-icon-label"
          className="grid grid-cols-3 gap-2 p-2 sm:grid-cols-4"
          style={{ border: '1px solid var(--st-border)', background: 'var(--st-bg-base)' }}
        >
          {keys.map((key) => {
            const selected = key === current;
            return (
              <li key={key} role="option" aria-selected={selected}>
                <button
                  type="button"
                  title={ICON_LABELS[key] ?? key}
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                  className="flex w-full flex-col items-center gap-1 px-1 py-2 outline-none transition-colors focus-visible:ring-1"
                  style={{
                    border: `1px solid ${selected ? 'var(--st-accent)' : 'transparent'}`,
                    background: selected ? withAlpha('#9BE801', 0.14) : 'transparent',
                    color: selected ? 'var(--st-accent)' : 'var(--st-text-secondary)',
                  }}
                >
                  <img src={ICON_IMAGES[key]} alt="" aria-hidden="true" className="h-10 w-10 object-contain" />
                  <span className="text-[10px]">{ICON_LABELS[key] ?? key}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
