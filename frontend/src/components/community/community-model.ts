import type { CommunityAdminStat, CommunityCreatorStat } from '@/lib/types';
import { avatarUrlFor } from '@/components/rewards/cosmetics-catalog';

/** Longest post / comment the box accepts (the server enforces the same 5000 / 2000 limits). Only admins
 *  publish in the Foro (Phase 15A), so the limits are wider than the old community ones (1000 chars, 2 MB). */
export const MAX_POST_CHARS = 5000;
export const MIN_POST_CHARS = 10;
export const MAX_COMMENT_CHARS = 500;
export const MIN_COMMENT_CHARS = 2;

/** The only pictures a post may carry: by type and by size (the server checks the bytes again). */
export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const ALLOWED_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp)$/i;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_MB = MAX_IMAGE_BYTES / (1024 * 1024);

/** What a Foro post is: an admin's official announcement, the automatic notice of an uploaded challenge, or one
 *  of the older free posts (still readable). */
export type PostKind = 'user' | 'official' | 'auto_challenge';
export type OfficialCategory = 'news' | 'fix' | 'event' | 'reward' | 'update';
export const OFFICIAL_CATEGORIES: Array<{ value: OfficialCategory; label: string }> = [
  { value: 'news', label: 'Noticia' },
  { value: 'fix', label: 'Solución de errores' },
  { value: 'event', label: 'Evento' },
  { value: 'reward', label: 'Recompensas y cosméticos' },
  { value: 'update', label: 'Actualización' },
];
export const categoryLabel = (c: string | undefined) => OFFICIAL_CATEGORIES.find((x) => x.value === c)?.label ?? '';

/** The challenge an automatic post announces. `available` is false once it is deleted or disabled. */
export interface PostChallenge { id: string; name: string; difficulty: string; available: boolean }
/** Where the "ir al reto" link lands: the map opens the community tab with that challenge selected. */
export const challengeHref = (id: string) => `/mapa?reto=${encodeURIComponent(id)}`;

export type Reaction = 'ok' | 'meh' | 'laugh';
export const REACTION_KEYS: Reaction[] = ['ok', 'meh', 'laugh'];

export interface PostComment {
  id: string;
  author: string;
  avatarUrl?: string;
  badgeId: string | null;
  body: string;
}

export interface CommunityPost {
  id: string;
  authorId: string;
  author: string;
  avatarUrl?: string;
  /** Cosmetic id of the badge the author is wearing; null = none, so none is drawn. */
  badgeId: string | null;
  title: string;
  body: string;
  imageUrl?: string;
  reactions: Record<Reaction, number>;
  mine: Record<Reaction, boolean>;
  commentsCount: number;
  kind: PostKind;
  category?: OfficialCategory;
  challenge?: PostChallenge;
}

export interface CommunityUser {
  id: string;
  name: string;
  /** Challenges the player has uploaded (the Foro's "usuarios destacados"). */
  challengesCount: number;
  avatarUrl?: string;
  badgeId: string | null;
}

/** null when the picture is acceptable, otherwise the message to show the player. */
export function validateImage(file: { name: string; type: string; size: number }): string | null {
  const typeOk = (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type) && ALLOWED_IMAGE_EXTENSIONS.test(file.name);
  if (!typeOk) return 'Formato no permitido: usa una imagen PNG, JPG o WEBP.';
  if (file.size <= 0) return 'La imagen está vacía.';
  if (file.size > MAX_IMAGE_BYTES) return `La imagen supera el máximo de ${MAX_IMAGE_MB} MB.`;
  return null;
}

/** null when the text can be published, otherwise why not. */
export function validateText(text: string, min: number, max: number): string | null {
  const t = text.trim();
  if (t.length < min) return `Escribe al menos ${min} caracteres.`;
  if (text.length > max) return `El texto supera el máximo de ${max} caracteres.`;
  return null;
}

const asKind = (v: unknown): number => (typeof v === 'number' ? v : 0);

export function toPost(raw: any): CommunityPost {
  const mine = new Set<string>(Array.isArray(raw.myReactions) ? raw.myReactions : []);
  const title = String(raw.title ?? '');
  return {
    id: String(raw.id),
    authorId: String(raw.author?.id ?? raw.author_id ?? ''),
    author: String(raw.author?.nickname ?? 'anónimo'),
    avatarUrl: avatarUrlFor(raw.author?.avatar),
    badgeId: raw.author?.badge ?? null,
    title,
    body: String(raw.content ?? ''),
    imageUrl: raw.hasImage ? `/api/forum/posts/${raw.id}/image` : undefined,
    reactions: { ok: asKind(raw.likesCount), meh: asKind(raw.reactions?.meh), laugh: asKind(raw.reactions?.laugh) },
    mine: { ok: !!raw.likedByMe, meh: mine.has('meh'), laugh: mine.has('laugh') },
    commentsCount: asKind(raw.commentsCount),
    kind: raw.kind === 'official' || raw.kind === 'auto_challenge' ? raw.kind : 'user',
    category: OFFICIAL_CATEGORIES.some((c) => c.value === raw.category) ? raw.category : undefined,
    challenge: raw.challenge
      ? { id: String(raw.challenge.id), name: String(raw.challenge.name ?? ''), difficulty: String(raw.challenge.difficulty ?? ''), available: !!raw.challenge.available }
      : undefined,
  };
}

export function toComment(raw: any): PostComment {
  return {
    id: String(raw.id),
    author: String(raw.author?.nickname ?? 'anónimo'),
    avatarUrl: avatarUrlFor(raw.author?.avatar),
    badgeId: raw.author?.badge ?? null,
    body: String(raw.content ?? ''),
  };
}

export const toUser = (r: CommunityCreatorStat | CommunityAdminStat): CommunityUser => ({
  id: r.id,
  name: r.nickname,
  challengesCount: 'challengesCount' in r ? r.challengesCount : 0,
  avatarUrl: avatarUrlFor(r.avatar),
  badgeId: r.badge ?? null,
});

/** The title is derived from the first line of a post; show it only when the body does not already start with it. */
export function showsTitle(post: Pick<CommunityPost, 'title' | 'body'>): boolean {
  const stem = post.title.replace(/\.\.\.$/, '').replace(/^Publicación: /, '');
  return !!stem && !post.body.startsWith(stem);
}
