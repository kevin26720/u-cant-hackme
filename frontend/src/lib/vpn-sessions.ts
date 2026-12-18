/** What GET /admin/vpn/sessions returns for each live tunnel (RNF-10.1). */
export interface AdminVpnSession {
  user_id: string;
  email: string;
  nickname: string;
  node: string;
  tunnel_ip: string;
  bytes_received: number;
  bytes_sent: number;
  /** Unix seconds; 0 when the node did not report it. */
  connected_since: number;
}

export interface AdminVpnSessions {
  /** False when no VPN node answers: "the VPN is down", not "nobody is connected". */
  available: boolean;
  count: number;
  sessions: AdminVpnSession[];
}

/** 0 B, 1.5 KB, 3.2 MB… (binary units, one decimal from KB up). */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const v = n / 1024 ** i;
  return i === 0 ? `${Math.round(v)} B` : `${v.toFixed(1)} ${units[i]}`;
}

/** "hace 5 s", "hace 3 min", "hace 2 h 5 min"; "—" when the node gave no start time. */
export function formatSince(unixSeconds: number, nowMs: number = Date.now()): string {
  if (!unixSeconds) return '—';
  const s = Math.max(0, Math.floor(nowMs / 1000 - unixSeconds));
  if (s < 60) return `hace ${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  return `hace ${h} h ${m % 60} min`;
}
