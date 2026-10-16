'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { X, Minus, Wifi, Shield, Cpu, TerminalSquare, Trash2, Maximize2, Minimize2 } from 'lucide-react';
import { api } from '@/lib/api';
import { motion, AnimatePresence } from 'framer-motion';
import { emitEvent } from '@/lib/events';

interface Props {
  isRunning: boolean;
  labName?: string;
  hostPort?: number;
  targetInternalIp?: string;
}

function normalizePrintableKeyFromCode(ev: KeyboardEvent): string | null {
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.isComposing) {
    return null;
  }

  if (ev.code.startsWith('Key') && ev.code.length === 4) {
    const letter = ev.code.slice(3).toLowerCase();
    return ev.shiftKey ? letter.toUpperCase() : letter;
  }

  if (ev.code.startsWith('Digit') && ev.code.length === 6) {
    const digit = ev.code.slice(5);
    const shifted = ')!@#$%^&*(';
    return ev.shiftKey ? shifted[Number(digit)] : digit;
  }

  return null;
}

const SESSION_ID = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return '#' + Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

function getQuickScripts(targetIp: string): Record<string, string> {
  return {
    RECON_TARGET: `echo "[+] target=${targetIp}" && nmap -Pn -sC -sV ${targetIp}\r`,
    CURL_TARGET: `curl -i http://${targetIp} 2>/dev/null | head -40\r`,
    DIR_LIST: 'ls -la /\r',
    NETSTAT: '(netstat -tulpn 2>/dev/null || ss -tulpn 2>/dev/null || ss -tunlp 2>/dev/null || echo "netstat/ss not available")\r',
    CHECK_PRIVS: 'id && cat /etc/passwd | head -20 && find / -perm -4000 2>/dev/null | head -10\r',
  };
}

export default function TerminalConsole({ isRunning, labName, hostPort, targetInternalIp }: Props) {
  const [open, setOpen]           = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [displayMode, setDisplayMode] = useState<'panel' | 'full'>('panel');
  const [status, setStatus]       = useState<'offline' | 'connecting' | 'active' | 'error'>('offline');
  const [terminalMode, setTerminalMode] = useState<'attacker' | 'target'>('target');
  const [sessionId]               = useState(SESSION_ID);
  const [targetHost, setTargetHost] = useState('localhost');
  const [liveTargetIp, setLiveTargetIp] = useState(targetInternalIp ?? '');

  const termDivRef = useRef<HTMLDivElement>(null);
  const termRef    = useRef<any>(null);
  const socketRef  = useRef<any>(null);
  const fitRef     = useRef<any>(null);

  useEffect(() => {
    setLiveTargetIp(targetInternalIp ?? '');
  }, [targetInternalIp]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setTargetHost(window.location.hostname || 'localhost');
    }
  }, []);

  const quickScripts = useMemo(() => {
    const target = liveTargetIp.trim() || '127.0.0.1';
    return getQuickScripts(target);
  }, [liveTargetIp]);

  useEffect(() => {
    if (isRunning) {
      setOpen(true);
    }
    if (!isRunning) {
      setStatus('offline');
    }
  }, [isRunning]);

  // ── Init / destroy terminal ────────────────────────────────────────────────
  useEffect(() => {
    if (!open) return;
    let disposed = false;

    const init = async () => {
      await new Promise(r => setTimeout(r, 80));
      if (disposed || !termDivRef.current) return;

      const [{ Terminal }, { FitAddon }, { io }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
        import('socket.io-client'),
      ]);
      if (disposed) return;

      const term = new Terminal({
        fontFamily: '"Fira Code", "Cascadia Code", "Courier New", monospace',
        fontSize: 14,
        lineHeight: 1.4,
        letterSpacing: 0.4,
        theme: {
          background:          '#000000',
          foreground:          '#c8f0d8',
          cursor:              '#00ff78',
          cursorAccent:        '#000000',
          selectionBackground: '#00ff7830',
          black:   '#000000', red:     '#f87171', green:   '#4ade80',
          yellow:  '#fbbf24', blue:    '#60a5fa', magenta: '#c084fc',
          cyan:    '#22d3ee', white:   '#cbd5e1',
          brightBlack:   '#1a1a1a', brightRed:     '#fca5a5',
          brightGreen:   '#86efac', brightYellow:  '#fde68a',
          brightBlue:    '#93c5fd', brightMagenta: '#d8b4fe',
          brightCyan:    '#67e8f9', brightWhite:   '#f1f5f9',
        },
        cursorStyle: 'block',
        cursorBlink: true,
        scrollback:  5000,
        convertEol:  true,
        allowTransparency: true,
      });

      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(termDivRef.current!);
      fit.fit();
      termRef.current = term;
      fitRef.current  = fit;

      setStatus('connecting');

      const w = (s: string) => term.writeln(s);
      w('');
      w('\x1b[0;36m[*]\x1b[0m Terminal session started.');
      w('');

      const socket = io('/terminal', {
        path: '/socket.io',
        auth: (cb: (data: object) => void) => {
        api.auth.socketToken().then((token) => cb({ token })).catch(() => cb({}));
      },
        transports: ['polling', 'websocket'],
      });
      socketRef.current = socket;

      socket.on('connect',       () => { if (!disposed) socket.emit('start'); });
      socket.on('ready',         (payload?: { mode?: 'attacker' | 'target'; targetIp?: string }) => {
        if (!disposed) {
          if (payload?.mode === 'attacker' || payload?.mode === 'target') {
            setTerminalMode(payload.mode);
          }
          if (typeof payload?.targetIp === 'string' && payload.targetIp.trim().length > 0) {
            setLiveTargetIp(payload.targetIp.trim());
          }
          setStatus('active');
          fit.fit();
          term.focus();
          term.writeln(`\x1b[0;36m[mode]\x1b[0m ${payload?.mode === 'attacker' ? 'KALI-OPS' : 'TARGET-SHELL'}`);
          if (payload?.targetIp) {
            term.writeln(`\x1b[0;36m[target]\x1b[0m ${payload.targetIp}`);
          }
        }
      });
      socket.on('data',          (d: string) => { if (!disposed) { term.write(d); } });
      socket.on('close',         () => { if (!disposed) { setStatus('offline'); term.writeln('\r\n\x1b[0;31m[session terminated]\x1b[0m'); } });
      socket.on('err',           (msg: string) => { if (!disposed) { setStatus('error'); term.writeln(`\r\n\x1b[0;31m[fault] ${msg}\x1b[0m`); } });
      socket.on('connect_error', () => { if (!disposed) { setStatus('error'); term.writeln('\x1b[0;31m[fault] cannot reach terminal server\x1b[0m'); } });
      socket.on('disconnect',    () => { if (!disposed) { setStatus('offline'); term.writeln('\r\n\x1b[0;31m[link lost — disconnected]\x1b[0m'); } });

      term.attachCustomKeyEventHandler((ev: KeyboardEvent) => {
        if (ev.type !== 'keydown' || !socket.connected) {
          return true;
        }

        const normalized = normalizePrintableKeyFromCode(ev);
        if (!normalized) {
          return true;
        }

        if (ev.key.length === 1 && ev.key !== normalized) {
          socket.emit('data', normalized);
          return false;
        }

        return true;
      });

      term.onData((d: string) => { if (socket.connected) socket.emit('data', d); });
      term.onResize(({ cols, rows }: { cols: number; rows: number }) => { socket.emit('resize', { cols, rows }); });
    };

    init().catch(err => { console.error('Terminal init error', err); setStatus('error'); });

    return () => {
      disposed = true;
      if (termRef.current)   { termRef.current.dispose();     termRef.current  = null; }
      if (socketRef.current) { socketRef.current.disconnect(); socketRef.current = null; }
      fitRef.current = null;
      setStatus('offline');
    };
  }, [open, labName]);

  useEffect(() => {
    if (!minimized) setTimeout(() => { try { fitRef.current?.fit(); } catch {} }, 80);
  }, [minimized]);

  useEffect(() => {
    const h = () => { try { fitRef.current?.fit(); } catch {} };
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);

  const sendScript = (key: string) => {
    if (socketRef.current?.connected && termRef.current) {
      socketRef.current.emit('data', quickScripts[key]);
      emitEvent({ type: 'terminal_command', cmd: key });
    }
  };

  const handleToggle = () => {
    if (!isRunning) return;
    if (open) {
      setOpen(false);
      setStatus('offline');
      setMinimized(false);
    } else {
      setOpen(true);
      setMinimized(false);
    }
  };

  const sigColor = status === 'active' ? '#4ade80' : status === 'connecting' ? '#fbbf24' : status === 'error' ? '#f87171' : '#475569';
  const sigLabel = status === 'active' ? 'STRONG (24ms)' : status === 'connecting' ? 'SYNCING...' : status === 'error' ? 'FAULT' : 'OFFLINE';

  const modeBadge = terminalMode === 'attacker' ? 'KALI-OPS MODE' : 'TARGET SHELL';
  const modeBadgeStyle = terminalMode === 'attacker'
    ? {
        border: '1px solid rgba(74,222,128,0.35)',
        background: 'rgba(16,185,129,0.12)',
        color: '#86efac',
      }
    : {
        border: '1px solid rgba(251,191,36,0.35)',
        background: 'rgba(245,158,11,0.12)',
        color: '#fcd34d',
      };

  // In fullscreen mode, respect the sidebar width via CSS variable set by dashboard-shell
  const sidebarOffset = `var(--sidebar-w, 256px)`;
  const panelWidth  = displayMode === 'full' ? `calc(100vw - ${sidebarOffset})` : 'min(520px, calc(100vw - 16px))';
  const panelRight  = displayMode === 'full' ? '0'      : '8px';
  const panelLeft   = displayMode === 'full' ? sidebarOffset : 'auto';
  const panelTop    = displayMode === 'full' ? '0'      : '72px';
  const panelBottom = displayMode === 'full' ? '0'      : '8px';
  const panelZ      = displayMode === 'full' ? '20000'  : '12000';

  return (
    <>
      {/* ── Floating chat-widget FAB ─────────────────────────────────────────── */}
      <div style={{
        position: 'fixed',
        bottom: 28,
        right: 28,
        zIndex: 10000,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        fontFamily: '"Fira Code", monospace',
      }}>
        {/* Label */}
        {!open && (
          <div style={{
            background: '#000',
            border: '1px solid rgba(0,255,120,0.35)',
            color: isRunning ? '#22d3ee' : '#475569',
            fontSize: 10,
            letterSpacing: '0.2em',
            padding: '3px 10px',
            fontWeight: 700,
            whiteSpace: 'nowrap',
          }}>
            {isRunning ? 'TERMINAL' : 'OFFLINE'}
          </div>
        )}

        {/* FAB button */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={handleToggle}
            title={!isRunning ? 'Start lab to open terminal' : open ? 'Close terminal' : 'Open terminal'}
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              border: open
                ? '2px solid rgba(248,113,113,0.65)'
                : isRunning
                  ? '2px solid rgba(0,255,120,0.7)'
                  : '2px solid rgba(71,85,105,0.4)',
              background: open
                ? 'rgba(248,113,113,0.12)'
                : isRunning
                  ? 'rgba(0,255,120,0.1)'
                  : 'rgba(10,22,40,0.9)',
              color: open ? '#f87171' : isRunning ? '#22d3ee' : '#475569',
              cursor: isRunning ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: open
                ? '0 0 22px rgba(248,113,113,0.35), 0 4px 20px rgba(0,0,0,0.7)'
                : isRunning
                  ? '0 0 26px rgba(0,255,120,0.4), 0 4px 20px rgba(0,0,0,0.7)'
                  : '0 4px 14px rgba(0,0,0,0.5)',
              transition: 'all 0.2s ease',
            }}
            onMouseEnter={e => { if (isRunning) (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1.1)'; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)'; }}
          >
            {open ? <X size={22} strokeWidth={2} /> : <TerminalSquare size={22} strokeWidth={1.5} />}
          </button>

          {/* Pulse ring when running & closed */}
          {isRunning && !open && (
            <div style={{
              position: 'absolute',
              inset: -2,
              borderRadius: '50%',
              border: '2px solid rgba(0,255,120,0.45)',
              animation: 'termPulse 2.2s ease-out infinite',
              pointerEvents: 'none',
            }} />
          )}
        </div>
      </div>

      <style>{`
        @keyframes termPulse {
          0%   { transform: scale(1);   opacity: 0.7; }
          70%  { transform: scale(1.55); opacity: 0; }
          100% { transform: scale(1.55); opacity: 0; }
        }
      `}</style>

      <AnimatePresence>
      {open && (
        <motion.div
          key="terminal-panel"
          initial={{ opacity: 0, x: 40, scale: 0.97 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 40, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          style={{
          position: 'fixed',
          right: panelRight,
          left: panelLeft,
          top: panelTop,
          bottom: panelBottom,
          width: panelWidth,
          height: displayMode === 'full' ? '100dvh' : 'calc(100dvh - 80px)',
          maxHeight: displayMode === 'full' ? '100dvh' : 'calc(100dvh - 80px)',
          zIndex: Number(panelZ),
          fontFamily: '"Fira Code", monospace',
          display: 'flex',
          flexDirection: 'column',
          pointerEvents: 'auto',
          minHeight: 0,
          overflow: 'hidden',
          overscrollBehavior: 'contain',
        }}>
          <div style={{
            background: '#000000',
            border: '1px solid rgba(0,255,120,0.25)',
            boxShadow: '0 30px 90px rgba(0,0,0,0.97), 0 0 60px rgba(0,255,120,0.12), 0 0 1px rgba(0,255,120,0.3)',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            maxHeight: '100%',
            minHeight: 0,
            borderRadius: 0,
            overflow: 'hidden',
          }}>

            {/* Signal bar */}
            <div style={{
              background: '#0a0a0a',
              borderBottom: '1px solid rgba(0,255,120,0.1)',
              padding: '6px 10px',
              display: 'flex', alignItems: 'center', gap: 16,
              fontSize: 12,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: sigColor }}>
                <Wifi size={12} strokeWidth={2} />
                <span style={{ letterSpacing: '0.15em', fontWeight: 700 }}>SIGNAL: {sigLabel}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'rgba(0,255,120,0.45)' }}>
                <Shield size={12} strokeWidth={2} />
                <span style={{ letterSpacing: '0.12em' }}>TERMINAL LINK</span>
              </div>
              {(labName || hostPort) && (
                <div style={{
                  marginLeft: 4,
                  padding: '2px 8px',
                  background: 'rgba(0,255,120,0.08)',
                  border: '1px solid rgba(0,255,120,0.22)',
                  color: '#22d3ee',
                  letterSpacing: '0.08em',
                  fontWeight: 700,
                  fontSize: 12,
                }}>
                  TARGET: {hostPort ? `${targetHost}:${hostPort}` : ''} {labName ? `(${labName.toUpperCase().replace(/ /g, '-')})` : ''}
                </div>
              )}
              {liveTargetIp && (
                <div style={{
                  padding: '2px 8px',
                  background: 'rgba(15,23,42,0.85)',
                  border: '1px solid rgba(0,255,120,0.22)',
                  color: '#7dd3fc',
                  letterSpacing: '0.08em',
                  fontWeight: 700,
                  fontSize: 11,
                }}>
                  LAB_IP: {liveTargetIp}
                </div>
              )}
              <div style={{ marginLeft: 'auto', color: 'rgba(148,163,184,0.35)', fontSize: 11, letterSpacing: '0.08em' }}>
                SESSION: {sessionId}
              </div>
            </div>

            {/* Title bar */}
            <div
              style={{
                background: '#0d0d0d',
                borderBottom: '1px solid rgba(0,255,120,0.1)',
                padding: '6px 10px',
                display: 'flex', alignItems: 'center', gap: 10,
                userSelect: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
                <div style={{ background: '#22d3ee', color: '#000', fontSize: 11, fontWeight: 900, padding: '2px 8px', letterSpacing: '0.16em' }}>
                  OPS:RANGE
                </div>
                <span style={{ color: 'rgba(0,255,120,0.3)', fontSize: 16 }}>//</span>
                <span style={{ color: '#67e8f9', fontSize: 13, fontWeight: 700, letterSpacing: '0.12em' }}>TERMINAL</span>
                <span style={{
                  marginLeft: 8,
                  padding: '2px 8px',
                  fontSize: 10,
                  letterSpacing: '0.12em',
                  fontWeight: 700,
                  ...modeBadgeStyle,
                }}>
                  {modeBadge}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 2 }}>
                <button
                  onClick={() => setMinimized(m => !m)}
                  title="Minimize"
                  style={{ background: 'none', border: '1px solid rgba(148,163,184,0.15)', cursor: 'pointer', padding: '3px 7px', color: 'rgba(148,163,184,0.5)', lineHeight: 1, display: 'flex', alignItems: 'center' }}
                  onMouseEnter={e => ((e.currentTarget as HTMLButtonElement).style.color = '#cbd5e1')}
                  onMouseLeave={e => ((e.currentTarget as HTMLButtonElement).style.color = 'rgba(148,163,184,0.5)')}
                ><Minus size={10} /></button>
                <button
                  onClick={() => setDisplayMode(m => m === 'panel' ? 'full' : 'panel')}
                  title={displayMode === 'full' ? 'Exit fullscreen' : 'Fullscreen'}
                  style={{ background: 'none', border: '1px solid rgba(96,165,250,0.2)', cursor: 'pointer', padding: '3px 7px', color: 'rgba(96,165,250,0.5)', lineHeight: 1, display: 'flex', alignItems: 'center' }}
                  onMouseEnter={e => ((e.currentTarget as HTMLButtonElement).style.color = '#60a5fa')}
                  onMouseLeave={e => ((e.currentTarget as HTMLButtonElement).style.color = 'rgba(96,165,250,0.5)')}
                >{displayMode === 'full' ? <Minimize2 size={10} /> : <Maximize2 size={10} />}</button>
                <button
                  onClick={handleToggle}
                  title="Close"
                  style={{ background: 'none', border: '1px solid rgba(248,113,113,0.25)', cursor: 'pointer', padding: '3px 7px', color: 'rgba(248,113,113,0.5)', lineHeight: 1, display: 'flex', alignItems: 'center' }}
                  onMouseEnter={e => ((e.currentTarget as HTMLButtonElement).style.color = '#f87171')}
                  onMouseLeave={e => ((e.currentTarget as HTMLButtonElement).style.color = 'rgba(248,113,113,0.5)')}
                ><X size={10} /></button>
              </div>
            </div>

            {/* Quick scripts */}
            {!minimized && (
              <div style={{
                background: '#080808',
                borderBottom: '1px solid rgba(0,255,120,0.08)',
                padding: '4px 10px',
                display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
              }}>
                <span style={{ color: 'rgba(148,163,184,0.5)', fontSize: 11, letterSpacing: '0.1em', marginRight: 2 }}>TOOLS:</span>
                {Object.keys(quickScripts).map(key => (
                  <button
                    key={key}
                    onClick={() => sendScript(key)}
                    disabled={status !== 'active'}
                    style={{
                      background: 'rgba(0,255,120,0.06)',
                      border: '1px solid rgba(0,255,120,0.18)',
                      color: status === 'active' ? '#22d3ee' : 'rgba(0,255,120,0.25)',
                      fontSize: 11, letterSpacing: '0.08em', padding: '4px 9px',
                      cursor: status === 'active' ? 'pointer' : 'not-allowed',
                      fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 5,
                      transition: 'all 0.15s',
                    }}
                    onMouseEnter={e => { if (status === 'active') (e.currentTarget as HTMLButtonElement).style.background = 'rgba(0,255,120,0.12)'; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(0,255,120,0.06)'; }}
                  >
                    <Cpu size={11} strokeWidth={2} style={{ flexShrink: 0 }} />{key}
                  </button>
                ))}
                <div style={{ flex: 1 }} />
                <button
                  onClick={() => termRef.current?.clear()}
                  style={{ background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.15)', color: 'rgba(248,113,113,0.6)', fontSize: 11, letterSpacing: '0.08em', padding: '4px 9px', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 5 }}
                  onMouseEnter={e => ((e.currentTarget as HTMLButtonElement).style.background = 'rgba(248,113,113,0.12)')}
                  onMouseLeave={e => ((e.currentTarget as HTMLButtonElement).style.background = 'rgba(248,113,113,0.06)')}
                >
                  <Trash2 size={11} strokeWidth={2} />CLEAR_LOGS
                </button>
              </div>
            )}

            {/* xterm area */}
            <div style={{ display: minimized ? 'none' : 'flex', flexDirection: 'column', flex: 1, position: 'relative', minHeight: 0, overflow: 'hidden' }}>
              <div
                ref={termDivRef}
                onClick={() => termRef.current?.focus?.()}
                style={{
                  flex: 1,
                  height: '100%',
                  maxHeight: '100%',
                  minHeight: 0,
                  background: '#000000',
                  padding: '8px 4px 8px 4px',
                  boxSizing: 'border-box',
                  overflow: 'hidden',
                }}
              />
            </div>

            {/* Status bar */}
            {!minimized && (
              <div style={{
                background: '#050505',
                borderTop: '1px solid rgba(0,255,120,0.08)',
                padding: '6px 10px',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                fontSize: 11, gap: 8,
              }}>
                <div style={{ display: 'flex', gap: 10, color: 'rgba(148,163,184,0.55)' }}>
                  <span><span style={{ color: 'rgba(0,255,120,0.5)' }}>[TAB]</span> autocomplete</span>
                  <span><span style={{ color: 'rgba(0,255,120,0.5)' }}>[CTRL+C]</span> abort</span>
                </div>
                <span style={{ color: 'rgba(148,163,184,0.45)', letterSpacing: '0.08em' }}>session {sessionId}</span>
              </div>
            )}
          </div>
        </motion.div>
      )}
      </AnimatePresence>
    </>
  );
}
