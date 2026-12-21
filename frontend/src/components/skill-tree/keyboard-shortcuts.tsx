'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { NavKey } from './app-shell';

/** Event the map's search box listens to; «/» fires it from anywhere in the shell. */
export const FOCUS_SEARCH_EVENT = 'uchm:focus-search';

/** `g` followed by a letter jumps to a section. Admin has none: it is not a section everybody has. */
export const GO_KEYS: Record<string, { key: Exclude<NavKey, 'admin'>; label: string }> = {
  m: { key: 'retos', label: 'Retos (mapa)' },
  e: { key: 'eventos', label: 'Eventos' },
  r: { key: 'ranking', label: 'Ranking' },
  f: { key: 'foro', label: 'Foro' },
  c: { key: 'recompensas', label: 'Recompensas' },
  h: { key: 'ayuda', label: 'Documentación y ayuda' },
  a: { key: 'ajustes', label: 'Ajustes' },
};

/** What the help dialog lists (and what the documentation repeats). */
export const SHORTCUT_LIST: { keys: string[]; what: string }[] = [
  { keys: ['/'], what: 'Buscar un reto por nombre (en el mapa)' },
  ...Object.entries(GO_KEYS).map(([k, v]) => ({ keys: ['g', k], what: `Ir a ${v.label}` })),
  { keys: ['?'], what: 'Ver esta lista de atajos' },
  { keys: ['Esc'], what: 'Cerrar el cuadro abierto' },
];

/** True while the person is typing, or a dialog is open: single-key shortcuts must not fire then. */
function shouldIgnore(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return true;
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return true;
  return !!document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]');
}

/**
 * Keyboard shortcuts for frequent users (Nielsen #7): «/» search, «g» + letter to move between sections, «?» for the
 * list. Mounted once, by the sidebar, so every signed-in screen has them. Returns the state of the help dialog.
 */
export function useKeyboardShortcuts(onNavigate: (key: NavKey) => void) {
  const [helpOpen, setHelpOpen] = useState(false);
  const goPending = useRef<number | null>(null);
  const navigate = useRef(onNavigate);
  navigate.current = onNavigate;

  useEffect(() => {
    const clearPending = () => {
      if (goPending.current !== null) window.clearTimeout(goPending.current);
      goPending.current = null;
    };
    function onKeyDown(e: KeyboardEvent) {
      if (shouldIgnore(e)) return;
      if (goPending.current !== null) {
        const target = GO_KEYS[e.key.toLowerCase()];
        clearPending();
        if (target) {
          e.preventDefault();
          navigate.current(target.key);
        }
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
      } else if (e.key === '?') {
        e.preventDefault();
        setHelpOpen(true);
      } else if (e.key.toLowerCase() === 'g' && !e.shiftKey) {
        goPending.current = window.setTimeout(clearPending, 1500);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      clearPending();
    };
  }, []);

  return { helpOpen, closeHelp: () => setHelpOpen(false) };
}

const ACCENT = '#9BE801';
const BASE = '#0C1222';
const PANEL = '#222B42';

/** The list of shortcuts, in the dark dialog of the rest of the app. Esc or a click outside closes it. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const uid = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        data-testid="shortcuts-dialog"
        className="relative max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border p-6 text-left"
        style={{ background: BASE, borderColor: 'rgba(155,232,1,0.35)', boxShadow: '0 0 24px rgba(155,232,1,0.15), 0 4px 4px #0147AD', fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace' }}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 rounded-full p-1.5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        >
          <X size={16} />
        </button>
        <h2 id={`${uid}-title`} className="pr-8 text-lg font-bold" style={{ color: ACCENT }}>
          Atajos de teclado
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-white/70">Funcionan cuando no estás escribiendo en un campo. «g» y la letra se pulsan una tras otra.</p>
        <ul className="mt-4 space-y-2">
          {SHORTCUT_LIST.map((s) => (
            <li key={s.what} className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-xs text-white/85" style={{ background: PANEL, borderColor: '#2A3350' }}>
              <span>{s.what}</span>
              <span className="flex shrink-0 items-center gap-1">
                {s.keys.map((k, i) => (
                  <kbd key={i} className="rounded border px-1.5 py-0.5 font-bold" style={{ borderColor: ACCENT, color: ACCENT }}>
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
