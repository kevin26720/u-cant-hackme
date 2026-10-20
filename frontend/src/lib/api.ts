import type { CrateOpenResult, CrateStatus, CrateType, LabTemplate, EventItem } from './types';

// Empty string = relative path, proxied through Next.js to the backend.
// Works on localhost, ngrok, any origin — no CORS issues.
const API_BASE = '';

// Loop breaker: a 401 sends the user to Logto sign-in, and Logto (which still
// has a session) sends them straight back. If the backend keeps rejecting the
// token, that would repeat forever, so a second 401 within the window is shown
// as an error instead of redirecting again.
const SIGNIN_ATTEMPT_KEY = 'auth:last-signin-redirect';
const SIGNIN_LOOP_WINDOW_MS = 2 * 60 * 1000;
export const AUTH_BLOCKED_EVENT = 'auth:blocked';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** True when a sign-in redirect already happened moments ago. */
function signInLoopDetected(): boolean {
  const last = Number(storage()?.getItem(SIGNIN_ATTEMPT_KEY) ?? 0);
  return last > 0 && Date.now() - last < SIGNIN_LOOP_WINDOW_MS;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: Record<string, any>,
  ) {
    super(message);
  }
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

    if (res.status === 401 && typeof window !== 'undefined') {
      if (signInLoopDetected()) {
        // Signed in at Logto but the backend still refuses the session.
        storage()?.removeItem(SIGNIN_ATTEMPT_KEY);
        window.dispatchEvent(new CustomEvent(AUTH_BLOCKED_EVENT));
        throw new ApiError(res.status, 'No se pudo validar tu sesión con el servidor.', { ...body, authLoop: true });
      }
      // The HttpOnly Logto session is gone/expired: start a fresh sign-in.
      storage()?.setItem(SIGNIN_ATTEMPT_KEY, String(Date.now()));
      const redirect = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/api/auth/sign-in?redirect=${encodeURIComponent(redirect)}`;
      throw new ApiError(res.status, 'Sesion expirada. Inicia sesion nuevamente.', body);
    }

    throw new ApiError(res.status, message, body);
  }

  // A request got through: the session is healthy, re-arm the loop breaker.
  storage()?.removeItem(SIGNIN_ATTEMPT_KEY);
  if (res.status === 204) return {} as T;
  return res.json();
}

export const api = {
  auth: {
    me: () => request<{ id: string; email: string; role: string }>('/auth/me'),
    /** Short-lived access token for the socket.io handshake (session cookie is HttpOnly). */
    socketToken: () => request<{ token: string }>('/auth/token').then((r) => r.token),
  },

  labs: {
    templates: () => request<any[]>('/labs/templates'),
    template: (id: string) => request<any>(`/labs/templates/${id}`),
    downloadArtifact: async (templateId: string, index: number) => {
      const res = await fetch(`/api/labs/templates/${templateId}/artifacts/${index}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ApiError(res.status, body.message || 'No se pudo descargar el archivo');
    /** Marks the running lab as in use; without it (or VPN traffic / a flag) it is released after a while. */
    heartbeat: () => request<any>('/labs/heartbeat', { method: 'POST' }),
      }
      return res.blob();
    },
    start: (templateId: string) =>
      request<any>('/labs/start', {
        method: 'POST',
        body: JSON.stringify({ templateId }),
      }),
    active: () => request<any | null>('/labs/active'),
    stop: (instanceId: string) =>
      request<any>(`/labs/stop/${instanceId}`, { method: 'POST' }),
    /** Retrieves the last `tail` log lines for an instance (Actividad B-12). */
    logs: (instanceId: string, tail = 200) =>
      request<{ lines: string[]; instanceId: string; containerId: string }>(
        `/labs/${instanceId}/logs?tail=${tail}`,
      ),
    templatesWithUnlocks: () => request<LabTemplate[]>('/labs/templates/unlocks'),
    crateStatus: () => request<CrateStatus>('/labs/crates/status'),
    openCrate: (type: CrateType = 'bronze') =>
      request<CrateOpenResult>('/labs/crates/open', {
        method: 'POST',
        body: JSON.stringify({ type }),
      }),
  },

  flags: {
    submit: (templateId: string, flag: string) =>
      request<{ message: string; points: number }>('/flags/submit', {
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
    get: (limit = 50) => request<any[]>(`/ranking?limit=${limit}`),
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
      return request<any>(`/community/posts${suffix}`);
    },
    post: (id: string) => request<any>(`/community/posts/${id}`),
    createPost: (data: { title: string; content: string; tags?: string[] }) =>
      request<any>('/community/posts', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    addComment: (postId: string, content: string) =>
      request<any>(`/community/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      }),
    likePost: (postId: string) =>
      request<{ liked: boolean }>(`/community/posts/${postId}/like`, { method: 'POST' }),
    unlikePost: (postId: string) =>
      request<{ liked: boolean }>(`/community/posts/${postId}/like`, { method: 'DELETE' }),
    tags: () => request<Array<{ id: string; name: string; slug: string }>>('/community/tags'),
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
    inferTemplateMetadata: async (formData: FormData) => {
      const res = await fetch('/api/admin/templates/review/metadata', {
        method: 'POST', body: formData,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.message || 'No se pudieron detectar los datos del reto', body);
      return body;
    },
    reviewTemplate: async (formData: FormData) => {
      const res = await fetch('/api/admin/templates/review', {
        method: 'POST', body: formData,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.message || 'No se pudo enviar el reto', body);
      return body;
    },
    templateReviewStatus: (jobId: string) => request<any>(`/admin/templates/review/${jobId}`),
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
    destroyInstance: (id: string) =>
      request<any>(`/admin/instances/${id}`, { method: 'DELETE' }),
    users: () => request<any[]>('/admin/users'),
    toggleUser: (id: string) =>
      request<any>(`/admin/users/${id}/toggle-active`, { method: 'PATCH' }),
    createFlag: (templateId: string, flag: string, points: number) =>
      request<any>('/admin/flags', {
        method: 'POST',
        body: JSON.stringify({ templateId, flag, points }),
      }),
    auditLogs: () => request<any[]>('/admin/audit'),
  },

  events: {
    list: () => request<EventItem[]>('/events'),
    create: (data: { title: string; description?: string; category?: string; starts_at: string; ends_at?: string }) =>
      request<EventItem>('/events', { method: 'POST', body: JSON.stringify(data) }),
    remove: (id: string) => request<{ message: string }>(`/events/${id}`, { method: 'DELETE' }),
  },
};
