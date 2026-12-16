import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useNotices } from '@/lib/notices.store';
import { PROGRESS_EVENT } from '@/lib/progress-events';
import {
  toComment,
  toPost,
  toUser,
  type CommunityPost,
  type CommunityUser,
  type PostComment,
  type Reaction,
} from './community-model';

const REFRESH_MS = 30_000;

/** Turns whatever the server or the network threw into a sentence for the player. */
const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/**
 * Everything the Foro (/foro) shows, read from the API: the feed, the 10 players with most uploaded
 * challenges and the moderators active right now (all re-read every 30 s and when the tab comes back), plus the
 * actions: publish an official post (admins; text + category + optional picture), react and comment. Opening the
 * Foro marks it as seen, which clears the red "!" of the sidebar. Reactions are shown at once and rolled back if the server refuses.
 */
export function useCommunity() {
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [featured, setFeatured] = useState<CommunityUser[]>([]);
  const [moderators, setModerators] = useState<CommunityUser[]>([]);
  const [error, setError] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    const [feed, top, admins] = await Promise.allSettled([
      api.community.feed(50),
      api.community.topCreators(),
      api.community.activeAdmins(),
    ]);
    if (!alive.current) return;
    if (feed.status === 'fulfilled') {
      setPosts((feed.value.items ?? []).map(toPost));
      setError(false);
    } else {
      setError(true);
    }
    if (top.status === 'fulfilled') setFeatured(top.value.slice(0, 10).map(toUser));
    if (admins.status === 'fulfilled') setModerators(admins.value.map(toUser));
  }, []);

  useEffect(() => {
    alive.current = true;
    // Opening the Foro is what "sees" the new official / automatic posts: the sidebar's "!" goes away now.
    useNotices.getState().setForumUnread(false);
    void api.community.markSeen().catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener(PROGRESS_EVENT, load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener(PROGRESS_EVENT, load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  /** Publishes the official post (text + category) and, when there is one, the picture. Throws a readable Error when something fails. */
  const publish = useCallback(
    async (text: string, image: File | null, category: string) => {
      let created: any;
      try {
        created = await api.community.createPost({ content: text.trim(), category });
      } catch (err) {
        throw new Error(messageOf(err, 'No se pudo publicar. Inténtalo de nuevo.'));
      }
      let imageError: string | null = null;
      if (image) {
        try {
          await api.community.uploadImage(String(created.id), image);
        } catch (err) {
          imageError = messageOf(err, 'No se pudo subir la imagen.');
        }
      }
      await load();
      if (imageError) throw new Error(`La publicación se creó, pero la imagen no se subió: ${imageError}`);
    },
    [load],
  );

  const toggleReaction = useCallback(async (post: CommunityPost, kind: Reaction) => {
    const on = !post.mine[kind];
    const patch = (value: boolean) =>
      setPosts((list) =>
        list
          ? list.map((p) =>
              p.id === post.id
                ? {
                    ...p,
                    mine: { ...p.mine, [kind]: value },
                    reactions: { ...p.reactions, [kind]: Math.max(0, p.reactions[kind] + (value ? 1 : -1)) },
                  }
                : p,
            )
          : list,
      );
    patch(on);
    try {
      if (kind === 'ok') await (on ? api.community.likePost(post.id) : api.community.unlikePost(post.id));
      else await api.community.react(post.id, kind, on);
    } catch {
      patch(!on);
    }
  }, []);

  const loadComments = useCallback(async (postId: string): Promise<PostComment[]> => {
    const detail = await api.community.postForMe(postId);
    return (detail.comments ?? []).map(toComment);
  }, []);

  const comment = useCallback(async (postId: string, text: string): Promise<PostComment[]> => {
    const list = await api.community.addComment(postId, text.trim());
    setPosts((l) => (l ? l.map((p) => (p.id === postId ? { ...p, commentsCount: list.length } : p)) : l));
    return (list as any[]).map(toComment);
  }, []);

  return { posts, featured, moderators, error, publish, toggleReaction, loadComments, comment };
}
