/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  COMMUNITY_ASSETS,
  COMMUNITY_COLORS,
  MONO_BOLD,
  cq,
  fs,
  sz,
} from './community-data';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_MB,
  MAX_POST_CHARS,
  MIN_POST_CHARS,
  OFFICIAL_CATEGORIES,
  type OfficialCategory,
  validateImage,
  validateText,
} from './community-model';

/** "Publicación oficial" — the box admins use to post in the Foro: a category (noticia, solución de errores,
 *  evento, recompensas, actualización), the text (counter, limited to 5000 characters) and an optional picture
 *  (PNG / JPG / WEBP up to 8 MB, validated before anything is sent). Only admins get it (see CommunityScreen);
 *  the server refuses everybody else. `onPublish` throws an Error with the message to show when it refuses. */
export function CreatePostBox({ onPublish }: { onPublish: (text: string, image: File | null, category: OfficialCategory) => Promise<void> }) {
  const [draft, setDraft] = useState('');
  const [category, setCategory] = useState<OfficialCategory>('news');
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!image || typeof URL.createObjectURL !== 'function') {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const left = MAX_POST_CHARS - draft.length;
  const textError = validateText(draft, MIN_POST_CHARS, MAX_POST_CHARS);
  const nearLimit = left <= 100;

  const pick = (file: File | undefined) => {
    if (!file) return;
    const problem = validateImage(file);
    if (fileRef.current) fileRef.current.value = '';
    if (problem) {
      setImage(null);
      setError(problem);
      return;
    }
    setError(null);
    setImage(file);
  };

  const submit = async () => {
    if (busy) return;
    if (textError) {
      setError(textError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onPublish(draft, image, category);
      setDraft('');
      setImage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo publicar.');
      // A post created without its picture still cleared the text: do not offer to resend it.
      if (err instanceof Error && err.message.startsWith('La publicación se creó')) {
        setDraft('');
        setImage(null);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Crear publicación oficial"
      className="relative"
      style={{ background: COMMUNITY_COLORS.panel, padding: `${cq(11)} ${cq(13)} ${cq(14)}` }}
    >
      <label htmlFor="community-draft" className="block text-white" style={{ ...MONO_BOLD, fontSize: fs(30, 14) }}>
        Publicación oficial
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Categoría de la publicación">
        {OFFICIAL_CATEGORIES.map((c) => {
          const on = category === c.value;
          return (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setCategory(c.value)}
              className="rounded-full border px-3 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
              style={{ ...MONO_BOLD, fontSize: fs(16, 11), background: on ? COMMUNITY_COLORS.accent : 'transparent', color: on ? '#0C1222' : '#fff', borderColor: on ? COMMUNITY_COLORS.accent : COMMUNITY_COLORS.muted }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <textarea
        id="community-draft"
        value={draft}
        maxLength={MAX_POST_CHARS}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        rows={3}
        placeholder="Escribe el anuncio…"
        aria-describedby="community-draft-help"
        className="mt-[var(--gap)] block w-full resize-none overflow-y-auto text-white caret-white outline-none placeholder:text-white/40 focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        style={
          {
            ...MONO_BOLD,
            '--gap': cq(19),
            minHeight: `max(96px, ${cq(170)})`,
            borderRadius: cq(36),
            background: COMMUNITY_COLORS.input,
            fontSize: fs(26, 13),
            padding: `max(10px, ${cq(24)}) ${cq(46)}`,
            lineHeight: 1.35,
          } as CSSProperties
        }
      />

      {preview && (
        <div className="relative inline-block" style={{ marginTop: cq(12) }}>
          <img
            src={preview}
            alt="Vista previa de la imagen"
            className="object-cover"
            style={{ maxWidth: '100%', width: sz(260, 120), maxHeight: sz(200, 100), borderRadius: cq(14) }}
          />
          <button
            type="button"
            onClick={() => setImage(null)}
            aria-label="Quitar imagen"
            className="absolute right-1 top-1 rounded-full bg-black/70 px-2 text-white hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ ...MONO_BOLD, fontSize: fs(20, 11) }}
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between" style={{ marginTop: cq(12), gap: `${cq(10)} ${cq(20)}` }}>
        <div className="flex flex-wrap items-center" style={{ gap: `${cq(8)} ${cq(22)}` }}>
          <input
            ref={fileRef}
            type="file"
            accept={ALLOWED_IMAGE_TYPES.join(',')}
            aria-label="Seleccionar imagen"
            data-testid="post-image-input"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => pick(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ ...MONO_BOLD, color: image ? COMMUNITY_COLORS.accent : COMMUNITY_COLORS.muted, fontSize: fs(22, 11) }}
          >
            <img
              src={COMMUNITY_ASSETS.addImageIcon}
              alt=""
              aria-hidden="true"
              style={{ width: sz(30, 18), height: sz(30, 18) }}
            />
            {image ? 'Cambiar imagen' : 'Añadir imagen'}
          </button>
          <span id="community-draft-help" style={{ ...MONO_BOLD, color: COMMUNITY_COLORS.muted, fontSize: fs(16, 10) }}>
            PNG, JPG o WEBP · máx. {MAX_IMAGE_MB} MB
          </span>
        </div>

        <div className="flex items-center" style={{ gap: cq(18) }}>
          <span
            aria-live="polite"
            data-testid="post-counter"
            style={{ ...MONO_BOLD, fontSize: fs(20, 11), color: nearLimit ? '#FF6B6B' : COMMUNITY_COLORS.muted }}
          >
            {draft.length}/{MAX_POST_CHARS}
          </span>
          <button
            type="button"
            onClick={submit}
            disabled={busy || !!textError}
            className="transition-[filter,opacity] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              ...MONO_BOLD,
              background: COMMUNITY_COLORS.accent,
              color: '#0C1222',
              fontSize: fs(24, 12),
              padding: `${cq(8)} ${cq(34)}`,
              borderRadius: '9999px',
              boxShadow: `0 0 14px ${COMMUNITY_COLORS.accent}66`,
            }}
          >
            {busy ? 'PUBLICANDO…' : 'PUBLICAR'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 break-words" style={{ ...MONO_BOLD, color: '#FF6B6B', fontSize: fs(20, 11) }}>
          {error}
        </p>
      )}
    </section>
  );
}
