/* eslint-disable @next/next/no-img-element */
'use client';

import { useState, type CSSProperties } from 'react';
import { COMMUNITY_ASSETS, COMMUNITY_COLORS, MONO_BOLD, cq, fs, sz } from './community-data';

/** "¿Tienes algo que compartir?" — dark box with the pill-shaped text field
 *  and the muted "Añadir imagen" action in its bottom-right corner. Layout
 *  only for now: nothing is published or uploaded yet. */
export function CreatePostBox() {
  const [draft, setDraft] = useState('');

  return (
    <section
      aria-label="Crear publicación"
      className="relative"
      style={{ background: COMMUNITY_COLORS.panel, padding: `${cq(11)} ${cq(13)} ${cq(8)}` }}
    >
      <label
        htmlFor="community-draft"
        className="block text-white"
        style={{ ...MONO_BOLD, fontSize: fs(30, 14) }}
      >
        ¿Tienes algo que compartir?
      </label>

      <textarea
        id="community-draft"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={1}
        className="mt-[var(--gap)] block w-full resize-none overflow-y-auto text-white caret-white outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        style={
          {
            ...MONO_BOLD,
            '--gap': cq(19),
            height: `max(48px, ${cq(102)})`,
            borderRadius: '9999px',
            background: COMMUNITY_COLORS.input,
            fontSize: fs(30, 14),
            padding: `max(10px, ${cq(28)}) ${cq(61)}`,
            lineHeight: 1.3,
          } as CSSProperties
        }
      />

      <div className="flex justify-end" style={{ marginTop: cq(5) }}>
        <button
          type="button"
          className="flex items-center gap-1 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
          style={{ ...MONO_BOLD, color: COMMUNITY_COLORS.muted, fontSize: fs(22, 11) }}
        >
          <img
            src={COMMUNITY_ASSETS.addImageIcon}
            alt=""
            aria-hidden="true"
            style={{ width: sz(30, 18), height: sz(30, 18) }}
          />
          Añadir imagen
        </button>
      </div>
    </section>
  );
}
