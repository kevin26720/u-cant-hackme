/* eslint-disable @next/next/no-img-element */
'use client';

import { useState } from 'react';
import {
  COMMUNITY_ASSETS,
  COMMUNITY_COLORS,
  MONO_BOLD,
  cq,
  fs,
  sz,
  type CommunityPost,
  type PostReactions,
} from './community-data';

type ReactionKey = keyof PostReactions;

const REACTIONS: { key: ReactionKey; label: string; emoji?: string }[] = [
  { key: 'ok', label: 'Me gusta', emoji: '👌' },
  { key: 'meh', label: 'No me convence', emoji: '😒' },
  { key: 'laugh', label: 'Me hace gracia', emoji: '😂' },
  { key: 'shares', label: 'Compartir' },
];

/** Reaction row: three emoji reactions plus the share counter. Pressing one
 *  toggles it locally (+1 while active) — nothing is persisted yet. */
function ReactionBar({ reactions }: { reactions: PostReactions }) {
  const [active, setActive] = useState<Set<ReactionKey>>(new Set());

  const toggle = (key: ReactionKey) =>
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="flex flex-wrap items-center" style={{ gap: `${cq(8)} ${cq(21)}` }}>
      {REACTIONS.map(({ key, label, emoji }) => {
        const on = active.has(key);
        return (
          <button
            key={key}
            type="button"
            aria-label={`${label}: ${reactions[key] + (on ? 1 : 0)}`}
            aria-pressed={on}
            onClick={() => toggle(key)}
            className="flex items-center gap-1.5 text-white transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ ...MONO_BOLD, fontSize: fs(24, 12), color: on ? COMMUNITY_COLORS.accent : '#fff' }}
          >
            {emoji ? (
              <span aria-hidden="true">{emoji}</span>
            ) : (
              <img
                src={COMMUNITY_ASSETS.shareIcon}
                alt=""
                aria-hidden="true"
                style={{ width: sz(24, 14), height: sz(24, 14) }}
              />
            )}
            {reactions[key] + (on ? 1 : 0)}
          </button>
        );
      })}
    </div>
  );
}

/** One feed post: avatar with the optional medal on its bottom-right corner,
 *  author, title, body, reactions and (when present) the indented replies. */
export function PostFeedCard({ post, index }: { post: CommunityPost; index: number }) {
  const avatar = post.avatarUrl ?? COMMUNITY_ASSETS.postAvatars[index % COMMUNITY_ASSETS.postAvatars.length];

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
        <img
          src={avatar}
          alt={`Avatar de ${post.author}`}
          className="h-full w-full rounded-full border-[4px] object-cover"
          style={{ borderColor: COMMUNITY_COLORS.gold }}
        />
        {post.medalUrl && (
          <img
            src={post.medalUrl}
            alt="Medalla"
            className="absolute rounded-full object-cover"
            style={{ left: '58.9%', top: '75.2%', width: '41.1%', aspectRatio: '1 / 1' }}
          />
        )}
      </div>

      <div className="min-w-0" style={{ paddingTop: cq(17) }}>
        <h3
          className="leading-normal text-white"
          style={{ ...MONO_BOLD, fontSize: fs(40, 16), textShadow: `0 2px 10px ${COMMUNITY_COLORS.shadow}` }}
        >
          {post.author}
        </h3>
        <h4 className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(36, 15), marginTop: cq(11) }}>
          {post.title}
        </h4>
        <p
          className="whitespace-pre-line break-words leading-normal text-white"
          style={{ ...MONO_BOLD, fontSize: fs(24, 12), marginTop: cq(20) }}
        >
          {post.body}
        </p>

        <div style={{ marginTop: cq(14) }}>
          <ReactionBar reactions={post.reactions} />
        </div>

        {post.comments?.map((comment) => (
          <div key={comment.id} className="flex items-start" style={{ marginTop: cq(30), marginLeft: cq(17), columnGap: cq(14) }}>
            <img
              src={comment.avatarUrl ?? COMMUNITY_ASSETS.miniAvatar}
              alt={`Avatar de ${comment.author}`}
              className="shrink-0 rounded-full border-[4px] object-cover"
              style={{ width: sz(48, 28), height: sz(44, 26), borderColor: COMMUNITY_COLORS.gold }}
            />
            <div className="min-w-0">
              <p className="leading-normal text-white" style={{ ...MONO_BOLD, fontSize: fs(24, 12) }}>
                {comment.author}
              </p>
              <p
                className="break-words leading-normal text-white"
                style={{ ...MONO_BOLD, fontSize: fs(24, 12), marginTop: cq(11) }}
              >
                {comment.body}
              </p>
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}
