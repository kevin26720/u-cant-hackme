import { useEffect, useState } from 'react';
import {
  challengeDuration, challengeLevel, challengePoints, DIFFICULTY_LEVEL, DURATION_BY_LEVEL, REWARD_BY_LEVEL,
} from './data';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isStaff } from '@/lib/roles';
import type { LabInstance, LabTemplate } from '@/lib/types';
import type { SkillNode } from './types';
import { useHintState } from './use-hint-state';
import { labAddress } from './lab-address';
import type { Celebration } from './challenge-complete-overlay';
import { notifyProgress } from '@/lib/progress-events';
import { useSurveyStore } from '@/lib/survey-store';

export type Notice = { kind: 'ok' | 'warn' | 'error'; text: string };

/** Another lab of the user is running when they try to start this one (only one runs at a time). */
export type LabSwitch = { instanceId: string; title: string };

/** Shown after a correct flag closed the lab (the backend removes it in the background). */
export const LAB_RELEASED_NOTICE = 'Reto resuelto, laboratorio cerrado. Ya puedes abrir otro reto.';

/**
 * All the state + backend calls behind the "reto activo" experience —
 * pulled into one hook (instead of living inside one component) so the
 * briefing box and the stat cards can be two separate pieces of JSX,
 * rendered in two different slots of the map's own layout, without
 * duplicating the real-template fetch or the flag-submit flow.
 */
/** `onSolved` runs after a correct flag (Phase 8H: the map reloads the unlocks, so the next nodes open).
 *  `titleFor` names a challenge by its template id (the map's title), for the "switch lab" question. */
export function useChallengeSession(
  node: SkillNode | null,
  onSolved?: () => void,
  titleFor?: (templateId: string) => string | undefined,
) {
  // Session lives in an HttpOnly cookie; `user` (loaded via /auth/me) is the signed-in signal.
  const { user } = useAuth();
  const [flag, setFlag] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  // A correct flag shows the "reto completado" animation (and the chest reveal) instead of a text line.
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [realTemplate, setRealTemplate] = useState<LabTemplate | null>(null);
  const [loadingReal, setLoadingReal] = useState(!!node?.templateId);
  // This reto's running instance (if any) — its vpn_ip is the target the
  // user attacks through their VPN tunnel.
  const [instance, setInstance] = useState<LabInstance | null>(null);
  const [stopping, setStopping] = useState(false);
  // Starting this lab while another one runs asks whether to stop that one first.
  const [labSwitch, setLabSwitch] = useState<LabSwitch | null>(null);
  const [switching, setSwitching] = useState(false);
  // Hints and their penalty (Phase 8G): signed-in users only, and not on a locked node.
  const hints = useHintState(node?.templateId, !!user && node?.status !== 'locked');
  const isAdmin = isStaff(user);

  useEffect(() => {
    setRealTemplate(null);
    setNotice(null);
    setCelebration(null);
    setFlag('');
    setInstance(null);
    setLabSwitch(null);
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
  // The freshly fetched template wins; otherwise the node's own (resolved) data and its fallbacks.
  const level = realTemplate ? DIFFICULTY_LEVEL[realTemplate.difficulty] : node ? challengeLevel(node) : 'básico';
  const duration = realTemplate ? `${realTemplate.max_time_minutes} min` : node ? challengeDuration(node) : DURATION_BY_LEVEL[level];
  // After the hint penalty when known: what solving it now gives (or what it gave).
  const points = hints.state?.points_now ?? realTemplate?.flags[0]?.points ?? (node ? challengePoints(node) : REWARD_BY_LEVEL[level]);

  async function handleStart() {
    if (!node) return;
    if (!connected) {
      setStarting(true);
      setNotice(null);
      setTimeout(() => {
        setStarting(false);
        setNotice({ kind: 'warn', text: 'Este reto todavía no está conectado a un laboratorio real — vuelve pronto.' });
      }, 700);
      return;
    }
    if (!user) {
      setNotice({ kind: 'warn', text: 'Necesitas iniciar sesión para lanzar este laboratorio.' });
      return;
    }
    setStarting(true);
    setNotice(null);
    try {
      const inst = await api.labs.start(node.templateId!);
      setInstance(inst);
      setNotice({ kind: 'ok', text: `laboratorio en marcha — atácalo en ${labAddress(inst.vpn_ip, realTemplate?.ports)} a través de tu VPN.` });
    } catch (err) {
      // A first start can outlast the proxy while the lab image builds; the
      // backend still finishes it, so look for the instance before failing.
      if (!(err instanceof ApiError) || err.status >= 500) {
        const active = await api.labs.active().catch(() => null);
        if (active?.template_id === node.templateId) {
          setInstance(active);
          setNotice({ kind: 'ok', text: `laboratorio en marcha — atácalo en ${labAddress(active.vpn_ip, realTemplate?.ports)} a través de tu VPN.` });
          return;
        }
      }
      // 400 "already have a running lab" (only one at a time; StartLab checks it before anything else). If it is
      // another challenge's, offer to stop it and open this one instead of only showing the error. Other 400s
      // (a misconfigured challenge) never offer to stop a lab that works.
      if (err instanceof ApiError && err.status === 400 && /already have a running lab/i.test(err.message)) {
        const other = await api.labs.active().catch(() => null);
        if (other && other.template_id !== node.templateId) {
          const title = titleFor?.(other.template_id) ?? other.template?.name ?? 'otro reto';
          setLabSwitch({ instanceId: other.id, title });
          return;
        }
      }
      const message = err instanceof ApiError ? err.message : 'No se pudo iniciar el laboratorio.';
      setNotice({ kind: 'error', text: message });
    } finally {
      setStarting(false);
    }
  }

  /** "Detenerlo y abrir este": stops the other lab (only this user's lease, on a shared one), then starts this one. */
  async function confirmLabSwitch() {
    if (!labSwitch) return;
    setSwitching(true);
    try {
      try {
        await api.labs.stop(labSwitch.instanceId);
      } catch (err) {
        // 404: it was already gone (expired, or closed after a solve), which is what was wanted.
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      setLabSwitch(null);
      await handleStart();
    } catch (err) {
      setLabSwitch(null);
      const message = err instanceof ApiError ? err.message : 'No se pudo detener el otro laboratorio.';
      setNotice({ kind: 'error', text: message });
    } finally {
      setSwitching(false);
    }
  }

  async function handleSubmitFlag(e: React.FormEvent) {
    e.preventDefault();
    if (!node || !flag.trim()) return;

    if (!connected) {
      setNotice({ kind: 'warn', text: 'La verificación de flags todavía no está conectada a un reto real.' });
      return;
    }
    if (!user) {
      setNotice({ kind: 'warn', text: 'Necesitas iniciar sesión para enviar una flag.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await api.flags.submit(node.templateId!, flag.trim());
      // res.points is what THIS submission credited (the full award, or only the improvement on a replay);
      // res.chest only comes with the full points (no hints used).
      setCelebration({ title: node.title, points: res.points, chest: res.chest });
      setFlag('');
      // The backend closed this challenge's lab: forget the instance (stops the heartbeat, brings back
      // "iniciar reto") and say so; the notice stays under the card once the celebration is closed.
      if (res.lab_released) {
        setInstance(null);
        setNotice({ kind: 'ok', text: LAB_RELEASED_NOTICE });
      }
      void hints.refresh(); // solved: unlocks the writeup, freezes the points
      onSolved?.();
      notifyProgress(); // points changed: milestones (e.g. the creator unlock) look again
      // Official challenges only (community ones have no survey): SurveyHost offers it once every animation is over.
      if (realTemplate?.generated_by !== 'review') {
        useSurveyStore.getState().request({
          templateId: node.templateId!, title: node.title, difficulty: realTemplate?.difficulty, minutes: realTemplate?.max_time_minutes,
        });
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'No se pudo verificar la flag.';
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
      const message = err instanceof ApiError ? err.message : 'No se pudo detener el laboratorio.';
      setNotice({ kind: 'error', text: message });
    } finally {
      setStopping(false);
    }
  }

  return {
    flag, setFlag, notice, celebration, dismissCelebration: () => setCelebration(null), starting, submitting, realTemplate, loadingReal,
    connected, locked, level, duration, points, instance, stopping, hints, isAdmin,
    handleStart, handleStop, handleSubmitFlag,
    labSwitch, switching, confirmLabSwitch, cancelLabSwitch: () => setLabSwitch(null),
  };
}
