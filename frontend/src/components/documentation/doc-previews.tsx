/* eslint-disable @next/next/no-img-element */
import { SkillNodeView } from '@/components/skill-tree/skill-node';
import { BRANCH_INFO } from '@/components/skill-tree/data';
import type { Branch, NodeStatus, SkillNode } from '@/components/skill-tree/types';
import { EventBanner } from '@/components/events/event-banner';
import { EVENT_BANNERS } from '@/components/events/event-banners';
import type { CalendarEvent } from '@/components/events/events-data';
import { VpnStatusIndicator } from '@/components/skill-tree/vpn-status-indicator';
import { COSMETIC_POOL } from '@/components/rewards/cosmetics-catalog';
import { FIGMA } from '@/components/skill-tree/app-shell';

/**
 * Reference pictures for /documentation. Everything here is drawn with the platform's own pieces (the map's
 * SkillNodeView, the calendar's EventBanner, the VPN indicator, the cosmetics catalog and the artwork in public/),
 * fed with illustrative data, so the page never drifts from what the player sees in the app. None of it is
 * interactive: it is a picture, not a screen.
 */

// ── map ──────────────────────────────────────────────────────────────────────

const MAP_W = 640;
const MAP_H = 300;

interface PreviewNode {
  id: string;
  branch: Branch;
  x: number;
  y: number;
  icon: string;
  title: string;
  status: NodeStatus;
  root?: boolean;
  /** Locked but one step away: the amber state. */
  nearly?: boolean;
  from?: string;
}

const PREVIEW_NODES: PreviewNode[] = [
  { id: 'f0', branch: 'forense', x: 110, y: 250, icon: 'start', title: 'Inicio', status: 'completed', root: true },
  { id: 'f1', branch: 'forense', x: 110, y: 160, icon: 'eye', title: 'Evidencia', status: 'completed', from: 'f0' },
  { id: 'f2', branch: 'forense', x: 70, y: 70, icon: 'chain', title: 'Custodia', status: 'available', from: 'f1' },
  { id: 'w0', branch: 'web', x: 320, y: 250, icon: 'start', title: 'Inicio', status: 'completed', root: true },
  { id: 'w1', branch: 'web', x: 320, y: 160, icon: 'skull', title: 'Inyección', status: 'available', from: 'w0' },
  { id: 'w2', branch: 'web', x: 320, y: 70, icon: 'flag', title: 'Jefe final', status: 'locked', from: 'w1' },
  { id: 'c0', branch: 'cripto', x: 530, y: 250, icon: 'start', title: 'Inicio', status: 'completed', root: true },
  { id: 'c1', branch: 'cripto', x: 530, y: 160, icon: 'key', title: 'Cifrado', status: 'locked', nearly: true, from: 'c0' },
  { id: 'c2', branch: 'cripto', x: 570, y: 70, icon: 'lock', title: 'Hashes', status: 'locked', from: 'c1' },
];

const MAP_LEGEND = [
  { label: 'Resuelto', color: BRANCH_INFO.web.color, note: 'Brilla con el color de su categoría.' },
  { label: 'Disponible', color: BRANCH_INFO.web.color, note: 'Ya puedes intentarlo; late suavemente.' },
  { label: 'Casi desbloqueado', color: '#f59e0b', note: 'Le falta un solo requisito.' },
  { label: 'Bloqueado', color: '#3a3f45', note: 'Resuelve primero los retos anteriores.' },
] as const;

function toNode(p: PreviewNode): SkillNode {
  return {
    id: p.id,
    branch: p.branch,
    color: BRANCH_INFO[p.branch].color,
    x: p.x,
    y: p.y,
    size: p.root ? 60 : 52,
    icon: p.icon,
    title: p.title,
    description: '',
    status: p.status,
    isRoot: p.root,
    prerequisiteIds: p.from ? [p.from] : [],
  };
}

/** A small, static copy of the challenge tree: three branches with a node in each state. */
export function MapPreview() {
  const byId = new Map(PREVIEW_NODES.map((p) => [p.id, p]));
  return (
    <figure className="m-0">
      <div
        role="img"
        aria-label="Ejemplo del mapa de retos con tres ramas: forense, web y cripto, y nodos resueltos, disponibles y bloqueados."
        className="relative mx-auto overflow-hidden rounded-lg border"
        style={{ width: MAP_W, maxWidth: '100%', height: MAP_H, background: FIGMA.base, borderColor: FIGMA.edge }}
      >
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="absolute inset-0 h-full w-full" aria-hidden="true">
          {PREVIEW_NODES.filter((p) => p.from).map((p) => {
            const a = byId.get(p.from as string) as PreviewNode;
            const done = a.status === 'completed' && p.status !== 'locked';
            return (
              <line
                key={p.id}
                x1={a.x}
                y1={a.y}
                x2={p.x}
                y2={p.y}
                stroke={done ? BRANCH_INFO[p.branch].color : '#3a3f45'}
                strokeWidth={3}
                strokeLinecap="round"
                opacity={done ? 0.9 : 0.6}
              />
            );
          })}
        </svg>
        {/* The nodes are real buttons of the map; `inert` keeps this picture out of the tab order. */}
        <div aria-hidden="true" {...{ inert: true }} className="pointer-events-none absolute inset-0">
          {PREVIEW_NODES.map((p) => (
            <SkillNodeView key={p.id} node={toNode(p)} selected={false} nearlyUnlocked={!!p.nearly} onClick={() => {}} />
          ))}
        </div>
      </div>
      <ul className="mt-4 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
        {MAP_LEGEND.map((l) => (
          <li key={l.label} className="flex items-start gap-3 text-sm" style={{ color: '#C8CBD3' }}>
            <span aria-hidden="true" className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: l.color, boxShadow: `0 0 8px ${l.color}` }} />
            <span>
              <strong className="text-white">{l.label}.</strong> {l.note}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

// ── events ───────────────────────────────────────────────────────────────────

const clasico = EVENT_BANNERS[0];
const radar = EVENT_BANNERS.find((b) => b.id === 'radar') ?? clasico;

function sample(partial: Pick<CalendarEvent, 'title' | 'status' | 'imageUrl' | 'imagePosition' | 'imageDimmed' | 'banner'>): CalendarEvent {
  return { id: partial.banner + partial.status, description: null, startsAt: 0, endsAt: null, dateLabel: 'Lun 09:00 - Vie 18:00', tasks: [], ...partial };
}

const EVENT_SAMPLES: { note: string; event: CalendarEvent }[] = [
  {
    note: 'Activo: está en curso y puedes entrar a resolver sus tareas.',
    event: sample({ title: 'Evento activo', status: 'live', banner: clasico.id, imageUrl: clasico.live, imagePosition: clasico.position, imageDimmed: false }),
  },
  {
    note: 'Bloqueado: todavía no empieza.',
    event: sample({
      title: 'Evento próximo',
      status: 'upcoming',
      banner: radar.id,
      imageUrl: radar.idle,
      imagePosition: radar.position,
      imageDimmed: radar.dimWhenIdle,
    }),
  },
  {
    note: 'Finalizado: ya terminó; su resultado queda en tu cuenta.',
    event: sample({
      title: 'Evento finalizado',
      status: 'ended',
      banner: clasico.id,
      imageUrl: clasico.idle,
      imagePosition: clasico.position,
      imageDimmed: clasico.dimWhenIdle,
    }),
  },
];

/** The three states of an event banner, drawn with the calendar's own component. */
export function EventBannersPreview() {
  return (
    <div className="grid gap-5">
      {EVENT_SAMPLES.map(({ note, event }) => (
        <figure key={event.id} className="m-0">
          <div className="text-[0.6rem] sm:text-[0.7rem]">
            <EventBanner event={event} span={3} />
          </div>
          <figcaption className="mt-2 text-sm" style={{ color: '#C8CBD3' }}>
            {note}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

// ── rewards ──────────────────────────────────────────────────────────────────

const REWARD_ART = [
  { src: '/ranking/medalla-oro.png', label: 'Podio del ranking', note: 'Oro, plata y bronce para los tres primeros del mes.' },
  { src: '/recompensas/lootbox-comun.png', label: 'Cofre común', note: 'Se compra con puntos y se abre en Recompensas.' },
  { src: '/recompensas/lootbox-especial.png', label: 'Cofre especial', note: 'Su contenido puede incluir retos extra y cosméticos.' },
  { src: COSMETIC_POOL.badges[0].imageUrl, label: 'Insignias', note: 'Se equipan y aparecen junto a tu nombre.' },
] as const;

export function RewardsPreview() {
  return (
    <ul className="grid list-none grid-cols-2 gap-4 p-0 lg:grid-cols-4">
      {REWARD_ART.map((r) => (
        <li key={r.label} className="rounded-lg border p-4 text-center" style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
          <img src={r.src} alt="" aria-hidden="true" className="mx-auto h-24 w-24 object-contain" />
          <p className="mt-3 text-sm font-bold text-white">{r.label}</p>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: '#C8CBD3' }}>
            {r.note}
          </p>
        </li>
      ))}
    </ul>
  );
}

// ── vpn ──────────────────────────────────────────────────────────────────────

/** The connection badge in both of its states, as it shows next to a lab. */
export function VpnIndicatorsPreview() {
  return (
    <div className="flex flex-wrap items-center gap-6 rounded-lg border px-5 py-4" style={{ background: FIGMA.base, borderColor: FIGMA.edge }}>
      <VpnStatusIndicator status="disconnected" ip={null} />
      <VpnStatusIndicator status="connected" ip="10.8.0.12" />
    </div>
  );
}
