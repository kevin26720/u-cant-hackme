/* eslint-disable @next/next/no-img-element */
'use client';

import { ProfileAvatar } from '@/components/profile-avatar';
import { BadgeMark } from './badge-mark';
import { COMMUNITY_COLORS, MONO_BOLD, cq, fs, sz } from './community-data';
import {
  REACTION_KEYS,
  categoryLabel,
  challengeHref,
  showsTitle,
  type CommunityPost,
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

const DIFFICULTY_LABEL: Record<string, string> = { easy: 'básico', medium: 'medio', hard: 'difícil', insane: 'insano' };

/** The small label over a post's text: "OFICIAL · NOTICIA" (loud) or "NUEVO RETO" (quiet). */
function KindChip({ post }: { post: CommunityPost }) {
  if (post.kind === 'official') {
    const cat = categoryLabel(post.category);
    return (
      <p className="mb-1 flex flex-wrap items-center gap-2" data-testid="post-chip">
        <span
          className="rounded-full px-3 py-0.5"
          style={{ ...MONO_BOLD, fontSize: fs(18, 11), background: COMMUNITY_COLORS.accent, color: '#0C1222' }}
        >
          OFICIAL
        </span>
        {cat && <span style={{ ...MONO_BOLD, fontSize: fs(18, 11), color: COMMUNITY_COLORS.accent }}>{cat.toUpperCase()}</span>}
      </p>
    );
  }
  if (post.kind === 'auto_challenge') {
    return (
      <p className="mb-1" data-testid="post-chip" style={{ ...MONO_BOLD, fontSize: fs(15, 10), color: COMMUNITY_COLORS.muted, letterSpacing: '0.08em' }}>
        NUEVO RETO DE LA COMUNIDAD
      </p>
    );
  }
  return null;
}

/** Link to the announced challenge plus the creator's credit (their name is the post's author). */
function ChallengeBlock({ post }: { post: CommunityPost }) {
  const ch = post.challenge;
  if (!ch) return null;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
      style={{ marginTop: cq(14), borderColor: '#2A3350', background: 'rgba(12,18,34,0.5)' }}
      data-testid="challenge-block"
    >
      <div className="min-w-0">
        <p className="truncate" style={{ ...MONO_BOLD, fontSize: fs(20, 12), color: '#fff' }}>
          {ch.name}
          {ch.difficulty && <span style={{ color: COMMUNITY_COLORS.muted }}> · {DIFFICULTY_LABEL[ch.difficulty] ?? ch.difficulty}</span>}
        </p>
        <p style={{ ...MONO_BOLD, fontSize: fs(15, 10), color: COMMUNITY_COLORS.muted }} data-testid="challenge-credit">
          creado por <span style={{ color: COMMUNITY_COLORS.accent }}>{post.author}</span>
        </p>
      </div>
      {ch.available ? (
        <a
          href={challengeHref(ch.id)}
          className="shrink-0 rounded-full border px-4 py-1 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
          style={{ ...MONO_BOLD, fontSize: fs(16, 11), color: COMMUNITY_COLORS.accent, borderColor: COMMUNITY_COLORS.accent }}
        >
          Ir al reto →
        </a>
      ) : (
        <span style={{ ...MONO_BOLD, fontSize: fs(14, 10), color: COMMUNITY_COLORS.muted }}>Ya no está disponible</span>
      )}
    </div>
  );
}

/** One Foro post, in one of three weights. OFFICIAL (an admin's announcement): the loudest, neon border and glow,
 *  big title and avatar. AUTOMATIC (an uploaded challenge): quiet, a compact card with a thin border, small type
 *  and the link + the creator's credit. Older free posts keep the plain look. All of them keep the reactions;
 *  there are no comments (Phase 33): the Foro is a board of announcements, not a conversation. */
export function PostFeedCard({
  post,
  onToggleReaction,
}: {
  post: CommunityPost;
  onToggleReaction: (post: CommunityPost, kind: Reaction) => void;
}) {
  const official = post.kind === 'official';
  const auto = post.kind === 'auto_challenge';
  const avatarW = auto ? sz(120, 48) : sz(231, 72);
  const avatarH = auto ? sz(113, 45) : sz(218, 68);
  return (
    <article
      data-kind={post.kind}
      className="grid items-start"
      style={{
        background: auto ? 'rgba(34,43,66,0.55)' : COMMUNITY_COLORS.panel,
        gridTemplateColumns: `${avatarW} minmax(0, 1fr)`,
        columnGap: cq(auto ? 16 : 25),
        padding: auto ? `${cq(12)} ${cq(30)} ${cq(16)} ${cq(11)}` : `${cq(21)} ${cq(60)} ${cq(30)} ${cq(11)}`,
        border: official ? `2px solid ${COMMUNITY_COLORS.accent}` : auto ? '1px solid #2A3350' : undefined,
        boxShadow: official ? `0 0 22px ${COMMUNITY_COLORS.accent}40` : undefined,
      }}
    >
      <div className="relative" style={{ width: avatarW, height: avatarH }}>
        <ProfileAvatar
          name={post.author}
          src={post.avatarUrl}
          className="h-full w-full border-[4px]"
          style={{ borderColor: auto ? COMMUNITY_COLORS.muted : COMMUNITY_COLORS.gold }}
        />
        <BadgeMark
          id={post.badgeId}
          className="absolute block"
          style={{ left: '58.9%', top: '75.2%', width: '41.1%', aspectRatio: '1 / 1' }}
        />
      </div>

      <div className="min-w-0" style={{ paddingTop: cq(auto ? 6 : 17) }}>
        <KindChip post={post} />
        <h3
          className="leading-normal text-white"
          style={{ ...MONO_BOLD, fontSize: auto ? fs(22, 12) : fs(40, 16), textShadow: auto ? undefined : `0 2px 10px ${COMMUNITY_COLORS.shadow}` }}
        >
          {post.author}
        </h3>
        {showsTitle(post) && (
          <h4 className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: auto ? fs(20, 12) : fs(36, 15), marginTop: cq(auto ? 4 : 11) }}>
            {post.title}
          </h4>
        )}
        <p
          className="whitespace-pre-line break-words leading-normal"
          style={{ ...MONO_BOLD, fontSize: auto ? fs(18, 11) : fs(24, 12), marginTop: cq(auto ? 8 : 20), color: auto ? '#C8CBD3' : '#fff' }}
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
        <ChallengeBlock post={post} />

        <div style={{ marginTop: cq(14) }}>
          <ReactionBar post={post} onToggle={(k) => onToggleReaction(post, k)} />
        </div>
      </div>
    </article>
  );
}
