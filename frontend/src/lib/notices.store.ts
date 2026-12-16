import { create } from 'zustand';
import { api } from './api';
import { useAuth } from './auth';

/**
 * What the red "!" badges of the sidebar depend on, kept in one place so any screen can tell the sidebar
 * the moment something changes (opening a chest, reading an answer) without waiting for the next poll.
 *  - `chests`: chests (common + special) the player has and has not opened yet → "!" on RECOMPENSAS.
 *    Points never count: only chests waiting to be opened.
 *  - `ticketReplies`: own tickets with an admin answer not opened yet → "!" on AJUSTES.
 *  - `forumUnread`: an official or automatic Foro post the player has not seen yet → "!" on FORO.
 */
interface NoticesState {
  chests: number;
  ticketReplies: number;
  forumUnread: boolean;
  setForumUnread: (v: boolean) => void;
  setChests: (n: number) => void;
  setTicketReplies: (n: number) => void;
  /** Asks the server for both counters; a failure keeps the last known values (a badge is never worth an error). */
  refresh: () => Promise<void>;
}

export const useNotices = create<NoticesState>((set) => ({
  chests: 0,
  ticketReplies: 0,
  forumUnread: false,
  setForumUnread: (v) => set({ forumUnread: v }),
  setChests: (n) => set({ chests: Math.max(0, n) }),
  setTicketReplies: (n) => set({ ticketReplies: Math.max(0, n) }),
  refresh: async () => {
    if (!useAuth.getState().user) return;
    try {
      const [crates, tickets, forum] = await Promise.allSettled([api.labs.crateStatus(), api.tickets.unread(), api.community.unread()]);
      set((cur) => ({
        chests: crates.status === 'fulfilled' ? crates.value.common + crates.value.special : cur.chests,
        ticketReplies: tickets.status === 'fulfilled' ? tickets.value.count : cur.ticketReplies,
        forumUnread: forum.status === 'fulfilled' ? !!forum.value.unread : cur.forumUnread,
      }));
    } catch {
      /* the badges simply keep what they showed */
    }
  },
}));

/** Refresh interval of the badges while a screen with the sidebar is open. */
export const NOTICES_POLL_MS = 60_000;
