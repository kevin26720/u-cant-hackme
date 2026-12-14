import type { VpnStatus } from './use-vpn-connection';

const MONO = 'var(--font-jetbrains-mono), ui-monospace, monospace';

/** Lab connectivity badge: solid red dot + OFFLINE, or a pulsing neon-green
 *  dot + ONLINE with the tunnel IP the VPN server assigned this user. */
export function VpnStatusIndicator({ status, ip }: { status: VpnStatus; ip: string | null }) {
  const online = status === 'connected';

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 items-center gap-2 text-xs font-bold uppercase tracking-wide"
      style={{ fontFamily: MONO, color: online ? '#9BE801' : '#F87171' }}
    >
      <span
        aria-hidden="true"
        className={`h-2.5 w-2.5 rounded-full ${online ? 'animate-pulse' : ''}`}
        style={{
          background: online ? '#9BE801' : '#EF4444',
          boxShadow: online ? '0 0 8px 2px rgba(155,232,1,0.6)' : undefined,
        }}
      />
      <span>{online ? 'ONLINE' : 'OFFLINE'}</span>
      {online && ip && (
        <span className="font-normal normal-case text-white/80">IP: {ip}</span>
      )}
    </div>
  );
}
