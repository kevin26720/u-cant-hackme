'use client';

import { useState } from 'react';
import { ArrowLeft, ArrowUpDown, Flag, Gauge, Clock, Trophy, Lock, Play, Square, Loader2, Download, CheckCircle2, Target } from 'lucide-react';
import type { SkillNode } from './types';
import { toFlagToken } from './data';
import { GlowCard } from '@/components/ui/glow-card';
import { Typewriter } from './typewriter';
import { skillTreeTheme, withAlpha } from '@/lib/skill-tree-theme';
import { api } from '@/lib/api';
import type { useChallengeSession } from './use-challenge-session';
import { ChallengeCompleteOverlay } from './challenge-complete-overlay';
import type { VpnConnection } from './use-vpn-connection';
import { VpnStatusIndicator } from './vpn-status-indicator';
import { HintsBlock, SolutionBlock } from './challenge-guides';
import { unlockHint } from './unlock-hint';
import { labAddress } from './lab-address';
import { ReportButton } from '@/components/support/report-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { objectiveText } from './challenge-objective';

const CONSOLE_CHROME = '#e5e9f0';

type Session = ReturnType<typeof useChallengeSession>;

/** Downloads one artifact from MinIO (via the API) and saves it to disk. Says whether it worked, so the card can tell the player. */
async function saveArtifact(templateId: string, index: number, filename: string): Promise<boolean> {
  try {
    const blob = await api.labs.downloadArtifact(templateId, index);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.split('/').pop() || filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch (err) {
    console.error('No se pudo descargar el archivo', err);
    return false;
  }
}

/**
 * The "reto activo" experience is spread across two slots of the map's own
 * layout instead of a separate page/route/modal — this card takes over the
 * spot the map canvas + side panel normally occupy (inside the same
 * GlowCard), so switching into and out of it never leaves /mapa's own
 * frame (header, sidebar, legend row all stay put).
 *
 * Most map nodes are still local fixture data (see data.ts) with no real
 * backend counterpart. A handful (`node.templateId` set) are matched to a
 * real /labs template by theme — for those, `session` (useChallengeSession)
 * fetches the real template and wires "iniciar reto" / "verificar" to the
 * real api.labs.start / api.flags.submit endpoints (the same ones that spin
 * up a real, VPN-routed Docker instance). Nodes without a templateId keep
 * an honest "not connected yet" message instead of faking success.
 */
export function ChallengeBriefingCard({
  node,
  allNodes,
  session,
  vpn,
  onBack,
}: {
  node: SkillNode;
  allNodes: SkillNode[];
  session: Session;
  vpn: VpnConnection;
  onBack: () => void;
}) {
  const {
    flag, setFlag, notice, celebration, dismissCelebration, starting, submitting, realTemplate, connected, locked, level,
    instance, stopping, handleStart, handleStop, handleSubmitFlag, hints, isAdmin,
    labSwitch, switching, confirmLabSwitch, cancelLabSwitch,
  } = session;
  // What to find and the shape of the flag: specific for download challenges, general otherwise (see challenge-objective.ts).
  const objective = objectiveText(node, realTemplate, locked);
  // Stopping destroys the running lab (and whatever the player did inside it), so it asks first.
  const [confirmStop, setConfirmStop] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  // Container labs live on an isolated network reachable only through the
  // user's own VPN tunnel; file challenges don't need it.
  const needsVpn = connected && realTemplate?.delivery_mode !== 'download';
  const vpnOnline = vpn.vpnStatus === 'connected';
  const noticeColor = notice?.kind === 'ok' ? 'var(--st-accent)' : notice?.kind === 'error' ? 'var(--st-color-critical)' : 'var(--st-color-warning)';

  return (
    // pr-2: room for the briefing's corner glyphs (┐ ┘ sit 8px outside its box); without it the view
    // scrolled 7px sideways (found by ui-8g.sh, older than Phase 8G).
    <div data-testid="challenge-briefing" className="map-zoom flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
      <div className="mb-4 flex shrink-0 items-center">
        <button
          type="button"
          onClick={onBack}
          className="flex w-fit items-center gap-2 rounded text-base font-semibold tracking-wide text-[#9BE801] transition-colors hover:text-[#C6F65A] hover:underline hover:underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#9BE801]"
        >
          <ArrowLeft size={18} strokeWidth={2.5} />
          {node.author ? 'Volver a la comunidad' : 'Volver al mapa'}
        </button>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-widest"
              style={{ background: withAlpha(node.color, 0.15), color: node.color }}
            >
              {node.branch}
            </span>
            <span
              className="rounded-full px-2.5 py-1 text-xs uppercase tracking-widest"
              style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}
            >
              {level}
            </span>
            {connected && (
              <span
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs uppercase tracking-widest"
                style={{ background: withAlpha(skillTreeTheme.accent, 0.12), color: 'var(--st-accent)' }}
              >
                <CheckCircle2 size={11} />
                laboratorio real
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold" style={{ color: 'var(--st-text-primary)' }}>
            {node.title}
          </h1>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          {/* Every container lab needs the VPN tunnel up to start and reach
              it: connection status on top, the button that opens the VPN
              modal underneath. */}
          {needsVpn && (
            <>
              <VpnStatusIndicator status={vpn.vpnStatus} ip={vpn.tunnelIp} />
              <button
                type="button"
                onClick={vpn.openVpnModal}
                className="flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold tracking-wide transition-opacity hover:opacity-90"
                style={{ background: '#9BE801', color: '#0C1222' }}
              >
                <ArrowUpDown size={14} strokeWidth={2.5} aria-hidden="true" />
                Prender VPN
              </button>
            </>
          )}
        </div>
      </div>

      {/* Briefing — same vintage bash chrome as the sidebar panel, just
          bigger, so the two read as the same product. */}
      <div className="relative mt-5 border bg-black" style={{ borderColor: withAlpha(CONSOLE_CHROME, 0.4) }}>
        <span aria-hidden="true" className="absolute -top-[10px] -left-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>┌</span>
        <span aria-hidden="true" className="absolute -top-[10px] -right-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>┐</span>
        <span aria-hidden="true" className="absolute -bottom-[10px] -left-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>└</span>
        <span aria-hidden="true" className="absolute -bottom-[10px] -right-[8px] text-sm" style={{ color: withAlpha(CONSOLE_CHROME, 0.6) }}>┘</span>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'repeating-linear-gradient(0deg, #fff 0px, #fff 1px, transparent 1px, transparent 3px)' }}
        />
        <div
          className="relative flex items-center border-b px-4 py-1.5 text-xs uppercase tracking-widest"
          style={{ borderColor: withAlpha(CONSOLE_CHROME, 0.25), color: withAlpha(CONSOLE_CHROME, 0.7) }}
        >
          mission briefing
        </div>
        <div className="relative p-4 min-[1920px]:min-h-[14vh]">
          {/* The longer introduction (context + objective + where to start); a challenge with none (community) shows its
              plain description. `whitespace-pre-line` keeps the blank line between paragraphs. */}
          <p data-testid="node-intro" className="whitespace-pre-line text-sm leading-relaxed" style={{ color: '#8fb98f' }}>
            <Typewriter text={node.introDescription ?? node.description} speedMs={8} skippable />
          </p>
        </div>
      </div>

      {objective && (
        // Same console frame as the briefing. Plain text on purpose: descriptions contain "<...>" placeholders
        // (CTF{custodia_<ID ...>}) that must be read, never interpreted as HTML.
        <div data-testid="challenge-objective" className="relative mt-5 border bg-black" style={{ borderColor: withAlpha(CONSOLE_CHROME, 0.4) }}>
          <div
            className="relative flex items-center gap-2 border-b px-4 py-1.5 text-xs uppercase tracking-widest"
            style={{ borderColor: withAlpha(CONSOLE_CHROME, 0.25), color: withAlpha(CONSOLE_CHROME, 0.7) }}
          >
            <Target size={12} aria-hidden="true" />
            objetivo
          </div>
          <p className="relative whitespace-pre-line p-4 text-sm leading-relaxed" style={{ color: '#8fb98f' }}>
            {objective}
          </p>
        </div>
      )}

      {node.status === 'completed' && (
        <p className="mt-3 font-mono text-xs" style={{ color: node.color }}>
          $ {toFlagToken(node.title)} --resuelto{node.pointsAwarded != null ? ` (+${node.pointsAwarded} ptos)` : ''}
        </p>
      )}

      {locked ? (
        <div
          className="mt-4 flex items-start gap-2 border border-dashed p-3 text-xs"
          style={{ borderColor: 'var(--st-locked-border)', color: 'var(--st-text-secondary)' }}
        >
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>{unlockHint(node, allNodes)}</span>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-stretch">
          {realTemplate?.delivery_mode === 'download' ? (
            <div className="flex flex-col gap-2">
              {(realTemplate.artifact_manifest ?? [{ name: 'archivo', size: 0, content_type: '' }]).map((item, index) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    setDownloadError(null);
                    void saveArtifact(node.templateId!, index, item.name).then((ok) => {
                      if (!ok) setDownloadError(`No se pudo descargar «${item.name}». Revisa tu conexión e inténtalo de nuevo.`);
                    });
                  }}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold tracking-wide"
                  style={{ background: node.color, color: skillTreeTheme.bgBase }}
                >
                  <Download size={14} />
                  {item.name}
                </button>
              ))}
              {downloadError && (
                <p role="alert" className="text-xs" style={{ color: '#F87171' }}>
                  {downloadError}
                </p>
              )}
            </div>
          ) : instance ? (
            // Running: the target is only reachable through the VPN tunnel.
            <div className="flex flex-col gap-2">
              <p className="font-mono text-xs" style={{ color: 'var(--st-text-secondary)' }}>
                objetivo:{' '}
                <span className="select-all font-semibold" style={{ color: node.color }}>
                  {labAddress(instance.vpn_ip, realTemplate?.ports)}
                </span>
              </p>
              {!vpnOnline && (
                <p className="text-xs" style={{ color: '#F87171' }}>
                  Tu VPN está desconectada: el laboratorio sigue activo pero no es accesible.
                </p>
              )}
              {confirmStop && (
                <ConfirmDialog
                  title="¿Detener el laboratorio?"
                  confirmLabel="Detener reto"
                  busy={stopping}
                  onCancel={() => setConfirmStop(false)}
                  onConfirm={async () => {
                    await handleStop();
                    setConfirmStop(false);
                  }}
                >
                  Se apagará tu laboratorio y se perderá su estado. Si quieres volver a intentarlo, tendrás que iniciarlo de nuevo.
                </ConfirmDialog>
              )}
              <button
                type="button"
                onClick={() => setConfirmStop(true)}
                disabled={stopping}
                className="flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold lowercase tracking-wide transition-opacity disabled:cursor-wait disabled:opacity-60"
                style={{ border: `1px solid ${node.color}`, color: node.color }}
              >
                {stopping ? <Loader2 size={14} className="animate-spin" /> : <Square size={12} fill="currentColor" />}
                {stopping ? 'deteniendo…' : 'detener reto'}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={handleStart}
                disabled={starting || (needsVpn && !vpnOnline)}
                className="flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold lowercase tracking-wide transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
                style={{ background: node.color, color: skillTreeTheme.bgBase }}
              >
                {starting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} fill="currentColor" />}
                {starting ? 'iniciando…' : 'iniciar reto'}
              </button>
              {needsVpn && !vpnOnline && (
                <button
                  type="button"
                  onClick={vpn.openVpnModal}
                  className="text-left text-xs underline-offset-2 hover:underline"
                  style={{ color: '#F87171' }}
                >
                  conecta tu VPN para iniciar este reto
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmitFlag} className="flex flex-1 items-center gap-2">
            <div
              className="flex flex-1 items-center gap-2 px-3 py-2"
              style={{ border: '1px solid var(--st-border)', background: 'var(--st-bg-base)' }}
            >
              <Flag size={13} style={{ color: 'var(--st-text-secondary)' }} />
              <input
                type="text"
                value={flag}
                onChange={(e) => setFlag(e.target.value)}
                placeholder="CTF{...}"
                aria-label="Flag del reto"
                disabled={submitting}
                className="w-full bg-transparent font-mono text-xs outline-none placeholder:opacity-50 disabled:opacity-50"
                style={{ color: 'var(--st-text-primary)' }}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="shrink-0 px-4 py-2 text-xs font-semibold lowercase tracking-wide disabled:cursor-wait disabled:opacity-60"
              style={{ border: `1px solid ${node.color}`, color: node.color }}
            >
              {submitting ? 'verificando…' : 'verificar'}
            </button>
          </form>
        </div>
      )}

      {labSwitch && (
        <ConfirmDialog
          title="Ya tienes un laboratorio en marcha"
          confirmLabel="Detenerlo y abrir este"
          busy={switching}
          onCancel={cancelLabSwitch}
          onConfirm={confirmLabSwitch}
        >
          Tienes abierto «{labSwitch.title}». ¿Detenerlo y abrir este? Solo puedes tener un laboratorio a la vez, y al
          detenerlo se pierde su estado.
        </ConfirmDialog>
      )}

      {celebration && <ChallengeCompleteOverlay celebration={celebration} onClose={dismissCelebration} />}

      {notice && (
        <p role="status" aria-live="polite" className="mt-3 text-xs" style={{ color: noticeColor }}>
          {notice.text}
        </p>
      )}

      {/* Hints and writeup (Phase 8G), under the flag field. Only for signed-in users on a real,
          unlocked challenge: the hint state comes from the backend, which applies the penalty. */}
      {connected && !locked && hints.state && (
        <div
          data-testid="challenge-help-row"
          className="mt-4 grid min-w-0 grid-cols-2 items-start border-t pt-4 [&>section:first-child]:pr-8 [&>section:last-child]:border-l [&>section:last-child]:border-[color:var(--st-border)] [&>section:last-child]:pl-8"
          style={{ borderColor: 'var(--st-border)' }}
        >
          <HintsBlock state={hints.state} revealing={hints.revealing} error={hints.error} onReveal={hints.reveal} color={node.color} />
          <SolutionBlock templateId={node.templateId!} unlocked={hints.state.solved || isAdmin} color={node.color} />
        </div>
      )}

      {!connected && !locked && (
        <p className="mt-2 text-xs opacity-60" style={{ color: 'var(--st-text-secondary)' }}>
          Este nodo del mapa todavía no tiene un laboratorio real asignado.
        </p>
      )}

      {/* Report link: bottom-right corner of the card (mt-auto), out of the way of VPN / iniciar / verificar. */}
      <div className="mt-auto flex shrink-0 justify-end pt-4">
        <ReportButton
          context={{ module: 'retos', moduleLabel: 'Retos', refId: node.templateId ?? node.id, refLabel: node.title }}
        />
      </div>
    </div>
  );
}

/** Sits where the three branch-summary cards normally do — same GlowCard
 *  chrome, same "icon + label / big value / subtext" rhythm, just showing
 *  this challenge's own stats instead of per-branch progress. */
export function ChallengeStatCards({ node, session }: { node: SkillNode; session: Session }) {
  const { level, duration, points, connected, loadingReal } = session;

  const cards = [
    { icon: Gauge, label: 'nivel', value: level, sub: node.branch },
    { icon: Clock, label: 'duración', value: duration, sub: 'estimada' },
    { icon: Trophy, label: 'recompensa', value: loadingReal ? '…' : `${points} pts`, sub: connected ? 'laboratorio real' : 'ilustrativo' },
  ];

  return (
    <>
      {cards.map((c) => (
        <GlowCard key={c.label} className="!rounded-none !p-3 font-terminal">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-sm font-semibold lowercase tracking-[0.15em]" style={{ color: node.color }}>
              <c.icon size={16} />
              {c.label}
            </p>
          </div>
          <p className="mt-1 text-lg font-semibold" style={{ color: 'var(--st-text-primary)' }}>
            {c.value}
          </p>
          <p className="mt-1 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
            {c.sub}
          </p>
        </GlowCard>
      ))}
    </>
  );
}
