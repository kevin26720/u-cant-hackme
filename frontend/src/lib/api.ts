import type {
  CommunityAdminStat, CommunityCreatorStat, CommunityLab, CosmeticCategory, CosmeticsState, CrateOpenResult, CrateStatus, CrateType, DeleteTemplateResult, EventClaimResult, EventItem, EventProgress, EventTaskConfig, HintState, LabTemplate,
  MyChallenges, RankingEntry, SolutionResponse, TemplateReview, UploadEligibility,
} from './types';
import type { SurveyPayload, SurveySummary } from './surveys';
import type { AdminVpnSessions } from './vpn-sessions';
import type { AccessReport, AccessReportPayload, AccessReportStatus } from './access-reports';
import type { MyTicket, TicketDetail, TicketInput, TicketMessage, TicketNote, TicketPriority, TicketStatus, TicketSummary } from '@/components/support/ticket-model';

// Empty string = relative path, proxied through Next.js to the backend.
// Works on localhost, ngrok, any origin — no CORS issues.
const API_BASE = '';

// Sign-in/up are the only calls where a 401 means "wrong credentials", not "session gone".
const AUTH_ENDPOINTS = new Set(['/auth/login', '/auth/register', '/auth/nickname', '/auth/forgot-password/reset', '/auth/access-reports']);

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: Record<string, any>,
  ) {
    super(message);
  }
}

/**
 * The server rejected the session (expired and not renewable, revoked, forged).
 * Drop the cookies first — otherwise the login screen would see them and bounce
 * the user straight back — then go to the login screen and return here afterwards.
 */
async function endSession(): Promise<void> {
  if (/^\/(login|register|forgot-password)(\/|$)/.test(window.location.pathname)) return;
  await fetch('/api/auth/sign-out', { method: 'POST' }).catch(() => {});
  const redirect = `${window.location.pathname}${window.location.search}`;
  window.location.href = `/login?redirect=${encodeURIComponent(redirect)}`;
}

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}/api${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = Array.isArray(body?.message)
      ? body.message.join(', ')
      : body?.message || body?.error || 'Request failed';

    // The account has no nickname yet: it must pick one before using anything (the backend enforces it).
    if (res.status === 403 && body?.message === 'NICKNAME_REQUIRED' && typeof window !== 'undefined') {
      if (window.location.pathname !== '/auth/nickname') {
        const back = `${window.location.pathname}${window.location.search}`;
        window.location.href = `/auth/nickname?redirect=${encodeURIComponent(back)}`;
      }
      throw new ApiError(res.status, 'Elige tu nickname para continuar.', body);
    }

    if (res.status === 401 && typeof window !== 'undefined' && !AUTH_ENDPOINTS.has(endpoint)) {
      await endSession();
      throw new ApiError(res.status, 'Sesion expirada. Inicia sesion nuevamente.', body);
    }

    throw new ApiError(res.status, message, body);
  }

  if (res.status === 204) return {} as T;
  return res.json();
}

/** POSTs a multipart form (challenge uploads): no JSON Content-Type, so the browser sets the boundary. */
async function formRequest<T>(endpoint: string, formData: FormData, fallback: string): Promise<T> {
  const res = await fetch(`${API_BASE}/api${endpoint}`, { method: 'POST', body: formData });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message || fallback;
    throw new ApiError(res.status, message, body);
  }
  return body as T;
}

type SessionUser = {
  id: string; email: string; role: string; nickname?: string | null; reduce_motion?: boolean;
  /** false for accounts created through Google/GitHub (nobody knows their password). */
  has_password?: boolean;
  has_recovery_code?: boolean;
  /** Quick-access providers already linked ('google' | 'github'). */
  linked_providers?: string[];
};

export const api = {
  auth: {
    me: () => request<SessionUser>('/auth/me'),
    /** Saves the user's own settings ("menos animaciones"); answers with the updated profile. */
    updateSettings: (settings: { reduce_motion: boolean }) =>
      request<SessionUser>('/auth/me/settings', { method: 'PATCH', body: JSON.stringify(settings) }),
    /** Signs in through the backend; the session is stored in HttpOnly cookies by the server. */
    login: (identifier: string, password: string) =>
      request<{ user?: SessionUser; status?: 'needs_nickname' }>('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) }),
    /** Quick-access providers that have credentials configured (the others are shown disabled). */
    socialProviders: () => request<{ providers: string[] }>('/auth/social/providers'),
    /** Whether a nickname is valid and free (public, rate limited). */
    nicknameAvailable: (nickname: string) =>
      request<{ available: boolean; message?: string }>(`/auth/nickname/available?nickname=${encodeURIComponent(nickname)}`),
    /** Saves the mandatory nickname: with the onboarding ticket (HttpOnly cookie) or the open session. */
    setNickname: (nickname: string) =>
      request<{ user: SessionUser }>('/auth/nickname', { method: 'POST', body: JSON.stringify({ nickname }) }),
    /** Creates the account and leaves the user signed in. */
    register: (email: string, password: string, nickname: string) =>
      request<{ user: SessionUser; recovery_code?: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, nickname }),
      }),
    /** Forgot password WITHOUT e-mail: the account's e-mail + its one-time recovery code set a new password.
     *  Answers with a NEW recovery code (the used one is dead). Every failure has the same message. */
    resetPassword: (email: string, recoveryCode: string, newPassword: string) =>
      request<{ message: string; recovery_code: string }>('/auth/forgot-password/reset', {
        method: 'POST',
        body: JSON.stringify({ email, recovery_code: recoveryCode, new_password: newPassword }),
      }),
    /** Changes the password with the session open; the server swaps the cookies for a fresh session. */
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ user: SessionUser }>('/auth/password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      }),
    /** A new recovery code (shown once); the previous one stops working. Asks for the password. */
    regenerateRecoveryCode: (password: string) =>
      request<{ recovery_code: string }>('/auth/me/recovery-code', { method: 'POST', body: JSON.stringify({ password }) }),
    /** Login-problem report: no session needed. Only administrators read it (api.admin.accessReports). */
    reportAccessProblem: (payload: AccessReportPayload) =>
      request<{ id: string; message: string }>('/auth/access-reports', { method: 'POST', body: JSON.stringify(payload) }),
    logout: () => request<{}>('/auth/sign-out', { method: 'POST' }),
    /** Short-lived access token for the socket.io handshake (session cookies are HttpOnly). */
    socketToken: () => request<{ token: string }>('/auth/token').then((r) => r.token),
  },

  /** Post-challenge satisfaction survey (official challenges). */
  surveys: {
    pending: (templateId: string) => request<{ eligible: boolean }>(`/surveys/pending?template_id=${encodeURIComponent(templateId)}`),
    submit: (payload: SurveyPayload) => request<{ ok: boolean }>('/surveys', { method: 'POST', body: JSON.stringify(payload) }),
  },

  labs: {
    templates: () => request<any[]>('/labs/templates'),
    template: (id: string) => request<any>(`/labs/templates/${id}`),
    downloadArtifact: async (templateId: string, index: number) => {
      const res = await fetch(`/api/labs/templates/${templateId}/artifacts/${index}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ApiError(res.status, body.message || 'No se pudo descargar el archivo');
      }
      return res.blob();
    },
    start: (templateId: string) =>
      request<any>('/labs/start', {
        method: 'POST',
        body: JSON.stringify({ templateId }),
      }),
    active: () => request<any | null>('/labs/active'),
    /** Marks the running lab as in use; without it (or VPN traffic / a flag) it is released after a while. */
    heartbeat: () => request<any>('/labs/heartbeat', { method: 'POST' }),
    stop: (instanceId: string) =>
      request<any>(`/labs/stop/${instanceId}`, { method: 'POST' }),
    /** Retrieves the last `tail` log lines for an instance (Actividad B-12). */
    logs: (instanceId: string, tail = 200) =>
      request<{ lines: string[]; instanceId: string; containerId: string }>(
        `/labs/${instanceId}/logs?tail=${tail}`,
      ),
    templatesWithUnlocks: () => request<LabTemplate[]>('/labs/templates/unlocks'),
    /** Active community challenges, newest first, with their author's nickname. */
    community: () => request<CommunityLab[]>('/labs/community'),
    /** Whether the signed-in user may upload a challenge now (and why not). */
    communityEligibility: () => request<UploadEligibility>('/labs/community/eligibility'),
    /** AI guess of the upload's fields from its files. */
    communityMetadata: (formData: FormData) =>
      formRequest<Record<string, any>>('/labs/community/metadata', formData, 'No se pudieron detectar los datos del reto'),
    /** Sends a challenge to the AI review; published at once if approved. */
    communityReview: (formData: FormData) =>
      formRequest<{ jobId: string; review: TemplateReview }>('/labs/community/review', formData, 'No se pudo enviar el reto'),
    communityReviewStatus: (jobId: string) => request<TemplateReview>(`/labs/community/review/${jobId}`),
    /** Cancels a review that is still queued or running (409 once it finished or is publishing). */
    communityCancelReview: (jobId: string) => request<TemplateReview>(`/labs/community/review/${jobId}`, { method: 'DELETE' }),
    /** The signed-in user's own challenges with their state, and the upload quota (Phase 9A). */
    communityMine: () => request<MyChallenges>('/labs/community/mine'),
    /** Deletes one of the user's own published/disabled challenges (404 for anything else). */
    communityDelete: (id: string) =>
      request<DeleteTemplateResult>(`/labs/community/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    /** Hint progress on a challenge: total, the revealed texts and the points solving it would give (8G). */
    hints: (templateId: string) => request<HintState>(`/labs/templates/${templateId}/hints`),
    /** Reveals the next hint (in order); each one revealed before solving lowers the points. */
    nextHint: (templateId: string) =>
      request<HintState>(`/labs/templates/${templateId}/hints/next`, { method: 'POST' }),
    /** The writeup: only after solving (or for an admin / the author); 403 otherwise. */
    solution: (templateId: string) => request<SolutionResponse>(`/labs/templates/${templateId}/solution`),
    crateStatus: () => request<CrateStatus>('/labs/crates/status'),
    /** Buys one chest with points (common 300, special 500); answers with the new status. */
    redeemCrate: (type: CrateType) =>
      request<CrateStatus>('/labs/crates/redeem', { method: 'POST', body: JSON.stringify({ type }) }),
    openCrate: (type: CrateType = 'common') =>
      request<CrateOpenResult>('/labs/crates/open', {
        method: 'POST',
        body: JSON.stringify({ type }),
      }),
  },

  flags: {
    submit: (templateId: string, flag: string) =>
      request<{ message: string; points: number; chest?: CrateType }>('/flags/submit', {
        method: 'POST',
        body: JSON.stringify({ templateId, flag }),
      }),
    progress: () => request<any>('/flags/progress'),
  },

  bitacora: {
    entries: (labId?: string, limit = 50) => {
      const qs = new URLSearchParams();
      if (labId) qs.set('labId', labId);
      qs.set('limit', String(limit));
      return request<any[]>(`/bitacora/entries?${qs.toString()}`);
    },
  },

  ranking: {
    /** `month` (default): points of the current month, Quito time; `all`: lifetime points. */
    get: (limit = 50, period: 'month' | 'all' = 'month') => request<RankingEntry[]>(`/ranking?limit=${limit}&period=${period}`),
  },

  // What the player owns and wears of the cosmetic catalog (estandarte, insignia, avatar, apodo).
  cosmetics: {
    get: () => request<CosmeticsState>('/cosmetics/me'),
    /** Wears `id` in `category`; id null takes the category off. Answers the new state. */
    equip: (category: CosmeticCategory, id: string | null) =>
      request<CosmeticsState>('/cosmetics/me/equipped', { method: 'PUT', body: JSON.stringify({ category, id }) }),
  },

  community: {
    posts: (params?: { page?: number; limit?: number; q?: string; tag?: string; sort?: 'recent' | 'popular' }) => {
      const qs = new URLSearchParams();
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      if (params?.q) qs.set('q', params.q);
      if (params?.tag) qs.set('tag', params.tag);
      if (params?.sort) qs.set('sort', params.sort);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<any>(`/forum/posts${suffix}`);
    },
    /** The feed with the caller's own reactions marked (needs a session). */
    feed: (limit = 50) => request<any>(`/forum/posts/me?limit=${limit}&sort=recent`),
    /** One post with its comments, the caller's reactions marked. */
    postForMe: (id: string) => request<any>(`/forum/posts/${id}/me`),
    post: (id: string) => request<any>(`/forum/posts/${id}`),
    /** Official post: admins only (the server answers 403 to anybody else); the category is required. */
    createPost: (data: { title?: string; content: string; tags?: string[]; category?: string }) =>
      request<any>('/forum/posts', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    addComment: (postId: string, content: string) =>
      request<any>(`/forum/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      }),
    likePost: (postId: string) =>
      request<{ liked: boolean }>(`/forum/posts/${postId}/like`, { method: 'POST' }),
    unlikePost: (postId: string) =>
      request<{ liked: boolean }>(`/forum/posts/${postId}/like`, { method: 'DELETE' }),
    tags: () => request<Array<{ id: string; name: string; slug: string }>>('/forum/tags'),
    /** Adds or removes the caller's "meh" / "laugh" reaction (the like has its own calls above). */
    react: (postId: string, kind: 'meh' | 'laugh', on: boolean) =>
      request<{ ok: boolean }>(`/forum/posts/${postId}/reactions/${kind}`, { method: on ? 'POST' : 'DELETE' }),
    /** Attaches a picture (PNG/JPG/WEBP, max 2 MB; the server checks both again) to the caller's own post. */
    uploadImage: (postId: string, file: File) => {
      const form = new FormData();
      form.append('image', file);
      return formRequest<{ ok: boolean }>(`/forum/posts/${postId}/image`, form, 'No se pudo subir la imagen');
    },
    /** The 10 players with the most uploaded challenges, most first. */
    topCreators: () => request<CommunityCreatorStat[]>('/forum/top-creators'),
    /** Is there an official or automatic post the caller has not seen? (the red "!" on FORO) */
    unread: () => request<{ unread: boolean }>('/forum/unread'),
    /** The caller has just opened the Foro. */
    markSeen: () => request<{ ok: boolean }>('/forum/seen', { method: 'POST' }),
    /** Admins seen in the last minutes. */
    activeAdmins: () => request<CommunityAdminStat[]>('/forum/active-admins'),
    /** Presence heartbeat of the signed-in user. */
    presence: () => request<{ ok: boolean }>('/forum/presence', { method: 'POST' }),
  },

  /** Support tickets from the player's side (the desk itself is under `admin.tickets`). */
  tickets: {
    /** Files a ticket. The server trims, validates and limits it to 3 per 10 minutes per player. */
    create: (input: TicketInput & { path: string }) =>
      request<MyTicket>('/tickets', {
        method: 'POST',
        body: JSON.stringify({
          module: input.context.module,
          refId: input.context.refId ?? '',
          refLabel: input.context.refLabel ?? '',
          category: input.category,
          subject: input.subject,
          description: input.description,
          path: input.path,
        }),
      }),
    /** The player's own tickets, newest first (ready for the history screen; not shown anywhere yet). */
    mine: () => request<MyTicket[]>('/tickets/mine'),
    /** One own ticket with the admins' answers (never the internal notes). */
    get: (id: string) => request<MyTicket>(`/tickets/mine/${id}`),
    /** How many own tickets have an answer the player has not opened (the red "!" on AJUSTES). */
    unread: () => request<{ count: number }>('/tickets/mine/unread'),
    /** The player has read the answers of one own ticket. */
    markSeen: (id: string) => request<{ ok: boolean }>(`/tickets/mine/${id}/seen`, { method: 'POST' }),
    /** Picture an admin attached to an answer of an own ticket. */
    imageUrl: (id: string, messageId: string) => `/api/tickets/mine/${id}/messages/${messageId}/image`,
  },

  payments: {
    plans: () =>
      request<Array<{ id: string; credits: number; amountUsd: number }>>('/payments/mock/plans'),
    createCheckout: (planId: 'starter' | 'pro' | 'elite') =>
      request<{
        checkoutId: string;
        planId: string;
        credits: number;
        amountUsd: number;
        mockUrl: string;
        message: string;
      }>('/payments/mock/checkout', {
        method: 'POST',
        body: JSON.stringify({ planId }),
      }),
    confirmCheckout: (checkoutId: string) =>
      request<{
        message: string;
        paymentId: string;
        creditsAdded: number;
        newBalance: number;
      }>(`/payments/mock/checkout/${checkoutId}/confirm`, {
        method: 'POST',
      }),
    history: () => request<any[]>('/payments/mock/history'),
  },

  news: {
    latest: (limit = 20) => request<{ items: any[]; lastRefreshAt?: string }>(`/news?limit=${limit}`),
  },

  koth: {
    arenas: () => request<any[]>('/koth/arenas'),
    createArena: (data: {
      name: string;
      templateId?: string;
      scoreIntervalSeconds?: number;
      pointsPerInterval?: number;
    }) =>
      request<any>('/koth/arenas', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    claim: (arenaId: string) =>
      request<any>(`/koth/arenas/${arenaId}/claim`, { method: 'POST' }),
    heartbeat: (arenaId: string) =>
      request<any>(`/koth/arenas/${arenaId}/heartbeat`, { method: 'POST' }),
    release: (arenaId: string) =>
      request<any>(`/koth/arenas/${arenaId}/release`, { method: 'POST' }),
    verifyFlag: (arenaId: string, flag: string) =>
      request<{
        message: string;
        verified: boolean;
        verifiedAt?: string;
      }>(`/koth/arenas/${arenaId}/verify-flag`, {
        method: 'POST',
        body: JSON.stringify({ flag }),
      }),
    myStatus: (arenaId: string) =>
      request<{
        arenaId: string;
        isController: boolean;
        isVerified: boolean;
        canScore: boolean;
        verifiedAt?: string;
        currentControllerUserId?: string;
      }>(`/koth/arenas/${arenaId}/me`),
    leaderboard: (arenaId: string) =>
      request<any[]>(`/koth/arenas/${arenaId}/leaderboard`),
  },

  vpn: {
    downloadConfig: async () => {
      const res = await fetch('/api/vpn/config');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ApiError(res.status, body.message || 'Download failed');
      }
      return res.blob();
    },
    generate: () =>
      request<{ message: string }>('/vpn/generate', { method: 'POST' }),
    /** Whether the user's own OpenVPN tunnel is up (and its tunnel IP). */
    status: () =>
      request<{ available: boolean; connected: boolean; tunnel_ip: string | null }>('/vpn/status'),
  },

  admin: {
    tickets: {
      list: () => request<TicketSummary[]>('/admin/tickets'),
      get: (id: string) => request<TicketDetail>(`/admin/tickets/${id}`),
      setPriority: (id: string, priority: TicketPriority) =>
        request<{ ok: boolean }>(`/admin/tickets/${id}/priority`, { method: 'PATCH', body: JSON.stringify({ priority }) }),
      setStatus: (id: string, status: TicketStatus) =>
        request<{ ok: boolean }>(`/admin/tickets/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
      /** adminId '' leaves the ticket unassigned. */
      assign: (id: string, adminId: string) =>
        request<{ ok: boolean }>(`/admin/tickets/${id}/assign`, { method: 'PATCH', body: JSON.stringify({ adminId }) }),
      /** Answers a ticket; the picture is optional (PNG/JPG/WEBP, max 2 MB) and only admins can attach one. */
      reply: (id: string, body: string, image?: File | null) => {
        const form = new FormData();
        form.append('body', body);
        if (image) form.append('image', image);
        return formRequest<TicketMessage>(`/admin/tickets/${id}/messages`, form, 'No se pudo enviar la respuesta');
      },
      addNote: (id: string, body: string) =>
        request<TicketNote>(`/admin/tickets/${id}/notes`, { method: 'POST', body: JSON.stringify({ body }) }),
      imageUrl: (id: string, messageId: string) => `/api/admin/tickets/${id}/messages/${messageId}/image`,
    },
    inferTemplateMetadata: (formData: FormData) =>
      formRequest<Record<string, any>>('/admin/templates/review/metadata', formData, 'No se pudieron detectar los datos del reto'),
    reviewTemplate: (formData: FormData) =>
      formRequest<{ jobId: string; review: TemplateReview }>('/admin/templates/review', formData, 'No se pudo enviar el reto'),
    templateReviewStatus: (jobId: string) => request<TemplateReview>(`/admin/templates/review/${jobId}`),
    cancelTemplateReview: (jobId: string) => request<TemplateReview>(`/admin/templates/review/${jobId}`, { method: 'DELETE' }),
    /** Every template that is not deleted, disabled ones included. */
    templates: () => request<LabTemplate[]>('/admin/templates'),
    /** Switches a template off; it stays off after a restart (Phase 8C). */
    disableTemplate: (id: string) =>
      request<LabTemplate>(`/admin/templates/${id}`, { method: 'PATCH', body: JSON.stringify({ is_active: false }) }),
    enableTemplate: (id: string) =>
      request<LabTemplate>(`/admin/templates/${id}`, { method: 'PATCH', body: JSON.stringify({ is_active: true }) }),
    /** Logical delete: stops its labs and removes its files; points already earned are kept. */
    deleteTemplate: (id: string) => request<DeleteTemplateResult>(`/admin/templates/${id}`, { method: 'DELETE' }),
    createTemplate: (data: any) =>
      request<any>('/admin/templates', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    uploadMachineTemplate: async (formData: FormData) => {
      const res = await fetch(`/api/admin/templates/upload-machine`, {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const message = Array.isArray(body?.message)
          ? body.message.join(', ')
          : body?.message || body?.error || 'Upload failed';
        throw new ApiError(res.status, message);
      }

      return res.json();
    },
    updateTemplate: (id: string, data: any) =>
      request<any>(`/admin/templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    instances: () => request<any[]>('/admin/instances'),
    /** Live OpenVPN tunnels (staff only; RNF-10.1). */
    vpnSessions: () => request<AdminVpnSessions>('/admin/vpn/sessions'),
    destroyInstance: (id: string) =>
      request<any>(`/admin/instances/${id}`, { method: 'DELETE' }),
    users: () => request<any[]>('/admin/users'),
    /** Deletes a player and everything they did (the audit trail records it). */
    deleteUser: (id: string) => request<{ id: string; email: string }>(`/admin/users/${id}`, { method: 'DELETE' }),
    /** Login-problem reports (private module of administrators). */
    accessReports: {
      list: (status?: AccessReportStatus) =>
        request<{ pending: number; items: AccessReport[] }>(`/admin/access-reports${status ? `?status=${status}` : ''}`),
      update: (id: string, status: AccessReportStatus, note: string) =>
        request<AccessReport>(`/admin/access-reports/${id}`, { method: 'PATCH', body: JSON.stringify({ status, note }) }),
    },
    /** Satisfaction survey results (admins only); `templateId` narrows them to one official challenge. */
    surveys: (templateId?: string) =>
      request<SurveySummary>(`/admin/surveys${templateId ? `?template_id=${encodeURIComponent(templateId)}` : ''}`),
    toggleUser: (id: string) =>
      request<any>(`/admin/users/${id}/toggle-active`, { method: 'PATCH' }),
    createFlag: (templateId: string, flag: string, points: number) =>
      request<any>('/admin/flags', {
        method: 'POST',
        body: JSON.stringify({ templateId, flag, points }),
      }),
    /** The audit trail, newest first; `module` narrows it to one area, `role: 'staff'` to what moderadores and admins did. */
    auditLogs: (params?: { module?: string; role?: string; limit?: number }) => {
      const qs = new URLSearchParams();
      if (params?.module) qs.set('module', params.module);
      if (params?.role) qs.set('role', params.role);
      if (params?.limit) qs.set('limit', String(params.limit));
      return request<any[]>(`/admin/audit${qs.toString() ? `?${qs}` : ''}`);
    },
  },

  events: {
    list: () => request<EventItem[]>('/events'),
    create: (data: {
      title: string;
      description?: string;
      category?: string;
      starts_at: string;
      ends_at?: string;
      banner?: string;
      tasks?: EventTaskConfig[];
    }) => request<EventItem>('/events', { method: 'POST', body: JSON.stringify(data) }),
    /** The signed-in player's progress on the tasks of an event. */
    progress: (id: string) => request<EventProgress>(`/events/${id}/progress`),
    /** Collect the reward of one task. */
    claim: (id: string, index: number) =>
      request<EventClaimResult>(`/events/${id}/tasks/${index}/claim`, { method: 'POST' }),
    /** Collect every completed, unclaimed reward at once. */
    claimAll: (id: string) => request<EventClaimResult>(`/events/${id}/claim-all`, { method: 'POST' }),
    remove: (id: string) => request<{ message: string }>(`/events/${id}`, { method: 'DELETE' }),
  },
};
