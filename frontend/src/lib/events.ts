'use client';
/**
 * events.ts — Typed system event bus
 * Living System Architecture — CiberSistema CTF
 *
 * Modules communicate via events, never via direct imports.
 * Usage:
 *   import { useSystemEvents, emitEvent } from '@/lib/events';
 *
 *   // Emit
 *   emitEvent({ type: 'crate_opened', crateId: '123' });
 *
 *   // Listen (inside a component)
 *   const { on } = useSystemEvents();
 *   useEffect(() => on('credits_updated', ({ amount }) => setCredits(amount)), []);
 */
import { create } from 'zustand';

// ── Event type definitions ────────────────────────────────────
export type SystemEvent =
  | { type: 'operation_selected'; id: string; name: string }
  | { type: 'lab_started';        labId: string }
  | { type: 'lab_stopped';        labId: string }
  | { type: 'crate_opened';       crateId: string; reward?: string }
  | { type: 'credits_updated';    amount: number; delta: number }
  | { type: 'terminal_command';   cmd: string; output?: string }
  | { type: 'koth_captured';      userId: string }
  | { type: 'notification';       message: string; level: 'info' | 'ok' | 'warn' | 'critical' };

// ── Internal store ─────────────────────────────────────────────
type Listener<T extends SystemEvent = SystemEvent> = (event: T) => void;

interface EventBusState {
  listeners: Map<SystemEvent['type'], Set<Listener>>;
  emit: (event: SystemEvent) => void;
  on:  <T extends SystemEvent['type']>(
    type: T,
    handler: Listener<Extract<SystemEvent, { type: T }>>
  ) => () => void;
}

export const useEventBus = create<EventBusState>((set, get) => ({
  listeners: new Map(),

  emit(event) {
    const handlers = get().listeners.get(event.type);
    if (handlers) {
      handlers.forEach(h => h(event as unknown as SystemEvent));
    }
  },

  on(type, handler) {
    const { listeners } = get();
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(handler as Listener);

    // return unsubscribe fn
    return () => {
      listeners.get(type)?.delete(handler as Listener);
    };
  },
}));

// ── Convenience wrappers ──────────────────────────────────────
export const emitEvent = (event: SystemEvent) =>
  useEventBus.getState().emit(event);

export const onEvent = <T extends SystemEvent['type']>(
  type: T,
  handler: Listener<Extract<SystemEvent, { type: T }>>
) => useEventBus.getState().on(type, handler);
