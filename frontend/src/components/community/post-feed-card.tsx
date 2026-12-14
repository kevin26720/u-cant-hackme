/* eslint-disable @next/next/no-img-element */
'use client';

import { useState } from 'react';
import { ProfileAvatar } from '@/components/profile-avatar';
import { BadgeMark } from './badge-mark';
import { COMMUNITY_COLORS, MONO_BOLD, cq, fs, sz } from './community-data';
import {
  MAX_COMMENT_CHARS,
  MIN_COMMENT_CHARS,
  REACTION_KEYS,
  showsTitle,
  validateText,
  type CommunityPost,
  type PostComment,
  type Reaction,
} from './community-model';

const REACTIONS: Record<Reaction, { label: string; emoji: string }> = {
  ok: { label: 'Me gusta', emoji: '👌' },
  meh: { label: 'No me convence', emoji: '😒' },
  laugh: { label: 'Me hace gracia', emoji: '😂' },
};

/** Reaction row: the three reactions of a post with their real counters (no share button). */
function ReactionBar({ post, onToggle }: { post: CommunityPost; onToggle: (kind: Reaction) => void }) {
  return (
    <div className="flex flex-wrap items-center" style={{ gap: `${cq(8)} ${cq(21)}` }}>
      {REACTION_KEYS.map((key) => {
        const on = post.mine[key];
        return (
          <button
            key={key}
            type="button"
            aria-label={`${REACTIONS[key].label}: ${post.reactions[key]}`}
            aria-pressed={on}
            onClick={() => onToggle(key)}
            className="flex items-center gap-1.5 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ ...MONO_BOLD, fontSize: fs(24, 12), color: on ? COMMUNITY_COLORS.accent : '#fff' }}
          >
            <span aria-hidden="true">{REACTIONS[key].emoji}</span>
            {post.reactions[key]}
          </button>
        );
      })}
    </div>
  );
}

/** Comment area of one post: closed until the player opens it, then the real replies (none by default)
 *  and a field to answer. */
function Comments({
  post,
  loadComments,
  onComment,
}: {
  post: CommunityPost;
  loadComments: (postId: string) => Promise<PostComment[]>;
  onComment: (postId: string, text: string) => Promise<PostComment[]>;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PostComment[] | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && items === null) {
      try {
        setItems(await loadComments(post.id));
      } catch {
        setError('No se pudieron cargar los comentarios.');
      }
    }
  };

  const send = async () => {
    const problem = validateText(draft, MIN_COMMENT_CHARS, MAX_COMMENT_CHARS);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      setItems(await onComment(post.id, draft));
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo comentar.');
    } finally {
      setBusy(false);
    }
  };

  const count = items ? items.length : post.commentsCount;

  return (
    <div style={{ marginTop: cq(14) }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
        style={{ ...MONO_BOLD, fontSize: fs(22, 11), color: COMMUNITY_COLORS.muted }}
      >
        {open ? 'Ocultar comentarios' : `Comentarios (${count})`}
      </button>

      {open && (
        <div>
          {items?.map((c) => (
            <div key={c.id} className="flex items-start" style={{ marginTop: cq(22), marginLeft: cq(17), columnGap: cq(14) }}>
              <div className="relative shrink-0" style={{ width: sz(48, 28), height: sz(44, 26) }}>
                <ProfileAvatar
                  name={c.author}
                  src={c.avatarUrl}
                  className="h-full w-full border-[4px]"
                  style={{ borderColor: COMMUNITY_COLORS.gold }}
                />
                <BadgeMark id={c.badgeId} className="absolute block" style={{ left: '58.9%', top: '70%', width: '41%', aspectRatio: '1 / 1' }} />
              </div>
              <div className="min-w-0">
                <p className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(24, 12) }}>
                  {c.author}
                </p>
                <p className="whitespace-pre-line break-words leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(24, 12), marginTop: cq(8) }}>
                  {c.body}
                </p>
              </div>
            </div>
          ))}

          <div className="flex items-start" style={{ marginTop: cq(20), marginLeft: cq(17), gap: cq(12) }}>
            <label className="sr-only" htmlFor={`comment-${post.id}`}>
              Escribe un comentario
            </label>
            <input
              id={`comment-${post.id}`}
              value={draft}
              maxLength={MAX_COMMENT_CHARS}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && send()}
              placeholder="Escribe un comentario…"
              className="min-w-0 flex-1 text-white outline-none placeholder:text-white/40 focus-visible:ring-2 focus-visible:ring-[#9BE801]"
              style={{ ...MONO_BOLD, background: COMMUNITY_COLORS.input, fontSize: fs(22, 12), padding: `${cq(8)} ${cq(22)}`, borderRadius: '9999px' }}
            />
            <button
              type="button"
              onClick={send}
              disabled={busy || !draft.trim()}
              className="shrink-0 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={{ ...MONO_BOLD, background: COMMUNITY_COLORS.accent, color: '#0C1222', fontSize: fs(20, 11), padding: `${cq(8)} ${cq(22)}`, borderRadius: '9999px' }}
            >
              ENVIAR
            </button>
          </div>
          <p className="mt-1 text-right" style={{ ...MONO_BOLD, fontSize: fs(14, 10), color: COMMUNITY_COLORS.muted }}>
            {draft.length}/{MAX_COMMENT_CHARS}
          </p>
          {error && (
            <p role="alert" style={{ ...MONO_BOLD, color: '#FF6B6B', fontSize: fs(20, 11) }}>
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** One feed post: the author's avatar (equipped one or the green initial) with their equipped badge — and
 *  only that — on its corner, author, text, optional picture, reactions and comments. */
export function PostFeedCard({
  post,
  onToggleReaction,
  loadComments,
  onComment,
}: {
  post: CommunityPost;
  onToggleReaction: (post: CommunityPost, kind: Reaction) => void;
  loadComments: (postId: string) => Promise<PostComment[]>;
  onComment: (postId: string, text: string) => Promise<PostComment[]>;
}) {
  return (
    <article
      className="grid items-start"
      style={{
        background: COMMUNITY_COLORS.panel,
        gridTemplateColumns: `${sz(231, 72)} minmax(0, 1fr)`,
        columnGap: cq(25),
        padding: `${cq(21)} ${cq(60)} ${cq(30)} ${cq(11)}`,
      }}
    >
      <div className="relative" style={{ width: sz(231, 72), height: sz(218, 68) }}>
        <ProfileAvatar
          name={post.author}
          src={post.avatarUrl}
          className="h-full w-full border-[4px]"
          style={{ borderColor: COMMUNITY_COLORS.gold }}
        />
        <BadgeMark
          id={post.badgeId}
          className="absolute block"
          style={{ left: '58.9%', top: '75.2%', width: '41.1%', aspectRatio: '1 / 1' }}
        />
      </div>

      <div className="min-w-0" style={{ paddingTop: cq(17) }}>
        <h3
          className="leading-normal text-white"
          style={{ ...MONO_BOLD, fontSize: fs(40, 16), textShadow: `0 2px 10px ${COMMUNITY_COLORS.shadow}` }}
        >
          {post.author}
        </h3>
        {showsTitle(post) && (
          <h4 className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(36, 15), marginTop: cq(11) }}>
            {post.title}
          </h4>
        )}
        <p
          className="whitespace-pre-line break-words leading-normal text-white"
          style={{ ...MONO_BOLD, fontSize: fs(24, 12), marginTop: cq(20) }}
        >
          {post.body}
        </p>
        {post.imageUrl && (
          <img
            src={post.imageUrl}
            alt={`Imagen de la publicación de ${post.author}`}
            loading="lazy"
            className="object-contain"
            style={{ marginTop: cq(16), maxWidth: '100%', maxHeight: sz(520, 200), borderRadius: cq(14) }}
          />
        )}

        <div style={{ marginTop: cq(14) }}>
          <ReactionBar post={post} onToggle={(k) => onToggleReaction(post, k)} />
        </div>

        <Comments post={post} loadComments={loadComments} onComment={onComment} />
      </div>
    </article>
  );
}
