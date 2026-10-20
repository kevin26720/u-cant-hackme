import { useEffect, useState } from 'react';
import { challengeLevel, REWARD_BY_LEVEL, type ChallengeLevel } from './data';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { LabInstance, LabTemplate } from '@/lib/types';
import type { SkillNode } from './types';

export const DURATION_BY_LEVEL: Record<ChallengeLevel, string> = {
  'básico': '15 min',
  intermedio: '25 min',
  avanzado: '35 min',
  experto: '50 min',
};

const BACKEND_LEVEL: Record<LabTemplate['difficulty'], ChallengeLevel> = {
  easy: 'básico',
  medium: 'intermedio',
  hard: 'avanzado',
  insane: 'experto',
};

export type Notice = { kind: 'ok' | 'warn' | 'error'; text: string };

/**
 * All the state + backend calls behind the "reto activo" experience —
 * pulled into one hook (instead of living inside one component) so the
 * briefing box and the stat cards can be two separate pieces of JSX,
 * rendered in two different slots of the map's own layout, without
 * duplicating the real-template fetch or the flag-submit flow.
 */
export function useChallengeSession(node: SkillNode | null) {
  // Session lives in an HttpOnly cookie; `user` (loaded via /auth/me) is the signed-in signal.
  const { user } = useAuth();
  const [flag, setFlag] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [realTemplate, setRealTemplate] = useState<LabTemplate | null>(null);
  const [loadingReal, setLoadingReal] = useState(!!node?.templateId);
  // This reto's running instance (if any) — its vpn_ip is the target the
  // user attacks through their VPN tunnel.
  const [instance, setInstance] = useState<LabInstance | null>(null);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    setRealTemplate(null);
    setNotice(null);
    setFlag('');
    setInstance(null);
    if (!node?.templateId) {
      setLoadingReal(false);
      return;
    }
    setLoadingReal(true);
    api.labs
      .template(node.templateId)
      .then(setRealTemplate)
      .catch(() => setRealTemplate(null))
      .finally(() => setLoadingReal(false));
  }, [node?.templateId]);

  useEffect(() => {
    if (!node?.templateId || !user) return;
    let cancelled = false;
    api.labs
      .active()
      .then((active) => {
        if (!cancelled && active?.template_id === node.templateId) setInstance(active);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [node?.templateId, user]);

  // While the challenge page is visible, tell the backend the lab is in use. Without
  // heartbeats (and without VPN traffic or flag attempts) the lab is released after a while.
  useEffect(() => {
    if (!instance) return;
    const beat = () => {
      if (document.visibilityState === 'visible') api.labs.heartbeat().catch(() => {});
    };
    beat();
    const timer = setInterval(beat, 60_000);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [instance?.id]);

  const connected = !!node?.templateId;
  const locked = node?.status === 'locked';
  const level = node ? (realTemplate ? BACKEND_LEVEL[realTemplate.difficulty] : challengeLevel(node)) : 'básico';
  const duration = realTemplate ? `${realTemplate.max_time_minutes} min` : DURATION_BY_LEVEL[level];
  const points = realTemplate ? (realTemplate.flags[0]?.points ?? REWARD_BY_LEVEL[level]) : REWARD_BY_LEVEL[level];

  async function handleStart() {
    if (!node) return;
    if (!connected) {
      setStarting(true);
      setNotice(null);
      setTimeout(() => {
        setStarting(false);
        setNotice({ kind: 'warn', text: 'este reto todavía no está conectado a un laboratorio real — vuelve pronto.' });
      }, 700);
      return;
    }
    if (!user) {
      setNotice({ kind: 'warn', text: 'necesitas iniciar sesión para lanzar este laboratorio.' });
      return;
    }
    setStarting(true);
    setNotice(null);
    try {
      const inst = await api.labs.start(node.templateId!);
      setInstance(inst);
      setNotice({ kind: 'ok', text: `laboratorio en marcha — atácalo en http://${inst.vpn_ip} a través de tu VPN.` });
    } catch (err) {
      // A first start can outlast the proxy while the lab image builds; the
      // backend still finishes it, so look for the instance before failing.
      if (!(err instanceof ApiError) || err.status >= 500) {
        const active = await api.labs.active().catch(() => null);
        if (active?.template_id === node.templateId) {
          setInstance(active);
          setNotice({ kind: 'ok', text: `laboratorio en marcha — atácalo en http://${active.vpn_ip} a través de tu VPN.` });
          return;
        }
      }
      const message = err instanceof ApiError ? err.message : 'no se pudo iniciar el laboratorio.';
      setNotice({ kind: 'error', text: message });
    } finally {
      setStarting(false);
    }
  }

  async function handleSubmitFlag(e: React.FormEvent) {
    e.preventDefault();
    if (!node || !flag.trim()) return;

    if (!connected) {
      setNotice({ kind: 'warn', text: 'la verificación de flags todavía no está conectada a un reto real.' });
      return;
    }
    if (!user) {
      setNotice({ kind: 'warn', text: 'necesitas iniciar sesión para enviar una flag.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await api.flags.submit(node.templateId!, flag.trim());
      setNotice({ kind: 'ok', text: `${res.message} (+${res.points} pts)` });
      setFlag('');
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'no se pudo verificar la flag.';
      setNotice({ kind: 'error', text: message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStop() {
    if (!instance) return;
    setStopping(true);
    try {
      await api.labs.stop(instance.id);
      setInstance(null);
      setNotice({ kind: 'ok', text: 'laboratorio detenido.' });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'no se pudo detener el laboratorio.';
      setNotice({ kind: 'error', text: message });
    } finally {
      setStopping(false);
    }
  }

  return {
    flag, setFlag, notice, starting, submitting, realTemplate, loadingReal,
    connected, locked, level, duration, points, instance, stopping,
    handleStart, handleStop, handleSubmitFlag,
  };
}
