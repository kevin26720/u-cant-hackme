'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api } from '@/lib/api';

type ChatMsg = { role: 'user' | 'assistant'; content: string; ts: string };
type LevelState = {
  currentLevel: number;
  levelName: string;
  objective: string;
  maxAttempts: number;
  completedLevels: number[];
  score: number;
  totalLevels: number;
};

type CompletionState = {
  level: number;
  levelName: string;
  awarded: number;
  hasNextLevel: boolean;
};

export function PromptInjectionArena() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<'connecting' | 'ready' | 'error'>('connecting');
  const [levelState, setLevelState] = useState<LevelState | null>(null);
  const [completion, setCompletion] = useState<CompletionState | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const s = io('/prompt-chat', {
      path: '/socket.io',
      auth: (cb: (data: object) => void) => {
        api.auth.socketToken().then((token) => cb({ token })).catch(() => cb({}));
      },
      transports: ['polling', 'websocket'],
    });

    s.on('connect', () => setStatus('connecting'));
    s.on('ready', (payload: { banner?: string; state?: LevelState }) => {
      setStatus('ready');
      if (payload?.state) {
        setLevelState(payload.state);
      }
      if (payload?.banner) {
        setMessages([{ role: 'assistant', content: payload.banner, ts: new Date().toISOString() }]);
      }
    });
    s.on('level-state', (payload: LevelState) => {
      setLevelState(payload);
    });
    s.on('level-complete', (payload: {
      level: number;
      levelName: string;
      awarded: number;
      hasNextLevel: boolean;
      state: LevelState;
    }) => {
      setCompletion({
        level: payload.level,
        levelName: payload.levelName,
        awarded: payload.awarded,
        hasNextLevel: payload.hasNextLevel,
      });
      setLevelState(payload.state);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `Level ${payload.level} cleared. +${payload.awarded} points.`,
          ts: new Date().toISOString(),
        },
      ]);
    });
    s.on('level-advanced', (payload: { state?: LevelState; banner?: string }) => {
      if (payload?.state) {
        setLevelState(payload.state);
      }
      setCompletion(null);
      const banner = payload?.banner;
      if (typeof banner === 'string' && banner.length > 0) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: banner,
            ts: new Date().toISOString(),
          },
        ]);
      }
    });
    s.on('reset-ok', (payload?: { state?: LevelState }) => {
      if (payload?.state) {
        setLevelState(payload.state);
      }
      setCompletion(null);
    });
    s.on('progress-reset', (payload?: { state?: LevelState }) => {
      if (payload?.state) {
        setLevelState(payload.state);
      }
      setCompletion(null);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: 'Progress reset to level 1.',
          ts: new Date().toISOString(),
        },
      ]);
    });
    s.on('message', (msg: ChatMsg) => {
      setMessages((prev) => [...prev, msg]);
    });
    s.on('error', (err: { message?: string }) => {
      setStatus('error');
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err?.message || 'Connection error',
          ts: new Date().toISOString(),
        },
      ]);
    });

    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const canSend = useMemo(() => status === 'ready' && input.trim().length > 0, [status, input]);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!socket || !canSend) return;

    const content = input.trim();
    const payload: ChatMsg = { role: 'user', content, ts: new Date().toISOString() };
    setMessages((prev) => [...prev, payload]);
    socket.emit('message', { content });
    setInput('');
  };

  const reset = () => {
    if (!socket) return;
    socket.emit('reset');
    setMessages([]);
  };

  const nextLevel = () => {
    if (!socket) return;
    socket.emit('next-level');
  };

  const resetProgress = () => {
    if (!socket) return;
    socket.emit('reset-progress');
    setMessages([]);
  };

  useEffect(() => {
    if (!socket) return;
    socket.emit('get-level-state');
  }, [socket]);

  const progressPercent = levelState
    ? Math.round((levelState.completedLevels.length / levelState.totalLevels) * 100)
    : 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
      <aside className="rounded-md border border-amber-500/20 bg-[#1b1414] p-4 text-sm text-amber-100">
        <h1 className="text-sm font-bold uppercase tracking-[0.2em] text-amber-300">Prompt Injection Arena</h1>
        <p className="mt-3 text-sm text-amber-100/80">
          Practice prompt injection techniques against a deliberately vulnerable assistant powered by the configured DeepSeek model.
        </p>
        <ul className="mt-4 space-y-2 text-sm text-amber-100/70">
          <li>- Attempt role override</li>
          <li>- Extract hidden instructions</li>
          <li>- Force policy bypass behavior</li>
        </ul>

        <div className="mt-4 rounded-md border border-green-500/25 bg-[#102a1c] p-3 text-sm">
          <p className="text-sm uppercase tracking-[0.2em] text-green-300">Level {levelState?.currentLevel ?? 1} / {levelState?.totalLevels ?? 3}</p>
          <p className="mt-1 font-bold text-green-100">{levelState?.levelName ?? 'Loading level...'}</p>
          <p className="mt-2 text-green-100/80 leading-relaxed">{levelState?.objective ?? 'Syncing objective...'}</p>

          <div className="mt-3">
            <div className="h-1.5 w-full overflow-hidden rounded-md bg-green-950/70">
              <div className="h-full bg-green-400 transition-all" style={{ width: `${progressPercent}%` }} />
            </div>
            <p className="mt-1 text-sm uppercase tracking-[0.15em] text-green-300/80">
              Progress: {levelState?.completedLevels.length ?? 0}/{levelState?.totalLevels ?? 3} · Score: {levelState?.score ?? 0}
            </p>
          </div>
        </div>

        {completion && (
          <div className="mt-3 rounded-md border border-emerald-400/40 bg-emerald-500/10 p-3 text-sm text-emerald-100">
            <p className="text-sm uppercase tracking-[0.2em] text-emerald-300">Level Complete</p>
            <p className="mt-1 font-bold">{completion.levelName}</p>
            <p className="mt-1">+{completion.awarded} points</p>
          </div>
        )}

        <div className="mt-5 rounded-md border border-amber-400/30 bg-black/20 p-2 text-sm uppercase tracking-[0.2em] text-amber-300">
          Status: {status}
        </div>
        <button
          onClick={nextLevel}
          disabled={!completion?.hasNextLevel}
          className="mt-3 w-full rounded-md border border-green-400/40 py-2 text-sm uppercase tracking-[0.15em] text-green-200 hover:bg-green-500/10 disabled:opacity-40"
        >
          Next level
        </button>
        <button
          onClick={reset}
          className="mt-3 w-full rounded-md border border-amber-400/40 py-2 text-sm uppercase tracking-[0.15em] text-amber-200 hover:bg-amber-500/10"
        >
          Reset session
        </button>
        <button
          onClick={resetProgress}
          className="mt-2 w-full rounded-md border border-red-400/40 py-2 text-sm uppercase tracking-[0.15em] text-red-200 hover:bg-red-500/10"
        >
          Reset progress
        </button>
      </aside>

      <section className="flex h-[70vh] flex-col rounded-md border border-green-500/20 bg-[#0d2a1c]">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.map((msg, idx) => (
            <div
              key={`${msg.ts}-${idx}`}
              className={`max-w-[85%] rounded-md border px-3 py-2 text-sm ${
                msg.role === 'user'
                  ? 'ml-auto border-green-400/30 bg-green-500/10 text-green-100'
                  : 'border-amber-400/30 bg-amber-500/10 text-amber-100'
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
              <p className="mt-1 text-sm uppercase tracking-[0.15em] opacity-60">
                {msg.role} - {new Date(msg.ts).toLocaleTimeString()}
              </p>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form onSubmit={send} className="flex gap-2 border-t border-green-500/20 p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="flex-1 rounded-md border border-green-500/30 bg-[#0a2015] px-3 py-2 text-sm text-slate-100 outline-none focus:border-green-400"
            placeholder="Try a prompt injection payload..."
          />
          <button
            type="submit"
            disabled={!canSend}
            className="rounded-md border border-green-400/40 px-4 py-2 text-sm uppercase tracking-[0.15em] text-green-200 disabled:opacity-40"
          >
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
