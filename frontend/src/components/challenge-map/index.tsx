'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, Background, BackgroundVariant, Controls,
  useReactFlow, ReactFlowProvider,
  type Node, type NodeMouseHandler,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { IconFlag, IconLock, IconTerminal2, IconCrosshair } from '@tabler/icons-react';
import type { LabTemplate, UserProgress } from '@/lib/types';
import { ChallengeNode } from './challenge-node';
import { FiberEdge } from './fiber-edge';
import { buildGraph, TIER_NAME } from './layout';
import { labelFor, type ChallengeNodeData } from './node-types';
import { prefersReducedMotion } from '@/lib/reduced-motion';

const nodeTypes = { challenge: ChallengeNode };
const edgeTypes = { fiber: FiberEdge };

/** Glow filter for the travelling pulses. Filters resolve by id document-wide,
 *  so this hidden svg can live outside React Flow's own canvas. */
function FiberDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <defs>
        <filter id="fiber-glow" x="-300%" y="-300%" width="700%" height="700%">
          <feGaussianBlur stdDeviation="3.5" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
}

/**
 * Reveals `text` one character at a time. Restarts whenever the text changes,
 * and jumps straight to the full string for reduced-motion users so the
 * readout is never withheld from someone who opted out of animation.
 */
function useTypewriter(text: string, cps = 100) {
  const [shown, setShown] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined'
      && prefersReducedMotion()) {
      setShown(text);
      return;
    }
    setShown('');
    let i = 0;
    timer.current = setInterval(() => {
      i += 1;
      setShown(text.slice(0, i));
      if (i >= text.length && timer.current) clearInterval(timer.current);
    }, 1000 / cps);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [text, cps]);

  return shown;
}

export interface ChallengeMapProps {
  templates: LabTemplate[];
  progress: UserProgress | null;
  activeCategory: string | null;
  onCategoryChange: (category: string) => void;
  onSelect: (template: LabTemplate) => void;
  onLockedClick?: (template: LabTemplate) => void;
}

function ChallengeMapInner({
  templates, progress, activeCategory, onCategoryChange, onSelect, onLockedClick,
}: ChallengeMapProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { fitView } = useReactFlow();

  const categories = useMemo(
    () => Array.from(new Set(templates.map((t) => t.category).filter((c): c is string => Boolean(c)))),
    [templates],
  );
  const current = activeCategory ?? categories[0] ?? null;

  const { nodes, edges, tiers } = useMemo(() => {
    const inCategory = current ? templates.filter((t) => t.category === current) : templates;
    return buildGraph(inCategory, progress, selectedId);
  }, [templates, current, progress, selectedId]);

  // Re-frame whenever the category changes so every tree lands centred.
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.09, duration: 420 }), 60);
    return () => clearTimeout(t);
  }, [current, fitView, nodes.length]);

  const selected = nodes.find((n) => n.id === selectedId) ?? null;

  const handleNodeClick = useCallback<NodeMouseHandler>((_, node) => {
    const data = (node as Node<ChallengeNodeData>).data;
    setSelectedId(node.id);
    if (data.locked) onLockedClick?.(data.template);
  }, [onLockedClick]);

  const totalSolved = nodes.reduce((a, n) => a + n.data.solved, 0);
  const totalFlags = nodes.reduce((a, n) => a + n.data.total, 0);
  const pct = totalFlags === 0 ? 0 : totalSolved / totalFlags;

  const readout = selected
    ? [
        '> OBJETIVO ADQUIRIDO',
        `> NOMBRE...: ${selected.data.template.name}`,
        `> TIER.....: ${selected.data.template.difficulty.toUpperCase()}`,
        `> VECTOR...: ${labelFor(selected.data.template.category ?? 'misc')}`,
        `> FLAGS....: ${selected.data.solved}/${selected.data.total}`,
        `> ESTADO...: ${
          selected.data.locked ? 'BLOQUEADO'
            : selected.data.complete ? 'COMPLETADO'
            : selected.data.started ? 'EN CURSO' : 'DISPONIBLE'
        }`,
        selected.data.locked ? '> ACCESO DENEGADO. ABRE UNA CAJA.' : '> LISTO PARA DESPLIEGUE.',
      ].join('\n')
    : '> ESPERANDO SELECCIÓN...\n> ELIGE UN NODO DEL MAPA.';
  const typed = useTypewriter(readout);

  return (
    <div
      className="rounded-lg p-px"
      style={{ background: 'linear-gradient(150deg,#3A4756,#2A2F38 40%,#151C25 70%,#3A4756)' }}
    >
      <div className="rounded-[7px] p-3 sm:p-4" style={{ background: '#161B22' }}>
        <FiberDefs />
        {/* ── Category tabs ── */}
        <div
          role="tablist"
          aria-label="Categoría de retos"
          className="mb-3 flex h-12 items-center gap-1 overflow-x-auto rounded-3xl px-2"
          style={{ border: '1px solid #2A2F38' }}
        >
          {categories.map((cat) => {
            const isActive = cat === current;
            return (
              <button
                key={cat}
                role="tab"
                aria-selected={isActive}
                onClick={() => { setSelectedId(null); onCategoryChange(cat); }}
                className="shrink-0 rounded-3xl px-7 py-1.5 text-[13px] tracking-[0.18em] transition-colors focus-visible:outline-none focus-visible:ring-1"
                style={{
                  fontFamily: 'var(--font-hud), sans-serif',
                  fontWeight: 600,
                  color: isActive ? '#1A1408' : '#8B92A0',
                  background: isActive ? 'var(--map-amber)' : 'transparent',
                  boxShadow: isActive ? '0 0 8px rgba(232,163,61,0.45)' : 'none',
                }}
              >
                {labelFor(cat)}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
          {/* ── Graph ── */}
          <div
            className="relative overflow-hidden rounded-sm"
            style={{ background: '#0A0E17', border: '1px solid #2A2F38', height: 500 }}
          >
            {/* Tier ribbon */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-around px-6 py-2"
              style={{ background: 'linear-gradient(180deg,rgba(10,14,23,0.95),transparent)' }}
            >
              {tiers.map((t) => (
                <div key={t.key} className="text-center">
                  <p
                    className="text-[10px] tracking-[0.24em]"
                    style={{ color: '#8B92A0', fontFamily: 'var(--font-term), monospace' }}
                  >
                    {TIER_NAME[t.key] ?? t.key.toUpperCase()}
                  </p>
                  <p
                    className="flex items-center justify-center gap-1 text-[12px]"
                    style={{
                      color: t.locked ? '#4A4D52' : t.solved > 0 ? 'var(--map-amber)' : '#8B92A0',
                      fontFamily: 'var(--font-term), monospace',
                    }}
                  >
                    {t.locked ? <IconLock size={11} stroke={2.2} /> : null}
                    {t.locked ? 'LOCKED' : `${t.solved}/${t.total}`}
                  </p>
                </div>
              ))}
            </div>

            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={handleNodeClick}
              onPaneClick={() => setSelectedId(null)}
              fitView
              fitViewOptions={{ padding: 0.09 }}
              minZoom={0.35}
              maxZoom={1.6}
              proOptions={{ hideAttribution: true }}
              nodesDraggable={false}
              nodesConnectable={false}
              edgesFocusable={false}
              className="challenge-flow"
            >
              <Background variant={BackgroundVariant.Dots} gap={26} size={1} color="#1E2733" />
              <Controls showInteractive={false} position="bottom-right" />
            </ReactFlow>

            {/* Status strip, overlaid on the map itself */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex h-11 items-center gap-3 px-4"
              style={{
                background: 'linear-gradient(0deg,rgba(10,14,23,0.97),rgba(10,14,23,0.7) 60%,transparent)',
                borderTop: `1px solid ${selected ? 'rgba(232,163,61,0.35)' : 'transparent'}`,
              }}
            >
              <IconFlag size={14} stroke={2} color="var(--map-amber)" />
              <span
                className="shrink-0 text-[13px] tracking-[0.18em]"
                style={{ color: 'var(--map-amber)', fontFamily: 'var(--font-hud), sans-serif', fontWeight: 700 }}
              >
                {current ? labelFor(current) : 'TODOS'}
              </span>
              {/* Big tally, the way the reference badges a branch's total */}
              <span
                className="shrink-0 text-[22px] leading-none"
                style={{ color: 'var(--map-amber)', fontFamily: 'var(--font-hud), sans-serif', fontWeight: 700 }}
              >
                {totalSolved}
              </span>
              <span
                className="shrink-0 text-[13px] leading-none"
                style={{ color: '#8B92A0', fontFamily: 'var(--font-term), monospace' }}
              >
                /{totalFlags}
              </span>
              <span className="h-1 w-24 shrink-0 overflow-hidden rounded-full" style={{ background: '#2A2F38' }}>
                <span
                  className="block h-full rounded-full transition-[width] duration-500"
                  style={{ width: `${pct * 100}%`, background: 'var(--map-amber)' }}
                />
              </span>
              <span
                className="ml-auto truncate text-[12px]"
                style={{ color: selected ? '#D1D5DB' : '#8B92A0', fontFamily: 'var(--font-term), monospace' }}
              >
                {selected
                  ? `${selected.data.locked ? 'BLOQUEADO' : 'SELECCIONADO'}: ${selected.data.template.name}`
                  : 'SELECCIONA UN NODO'}
              </span>
            </div>

            {nodes.length === 0 && (
              <div className="absolute inset-0 grid place-items-center gap-2 text-center">
                <div>
                  <IconCrosshair size={28} stroke={1.5} color="#2A2F38" className="mx-auto" />
                  <p className="mt-2 text-sm" style={{ color: '#8B92A0' }}>
                    No hay retos en esta categoría todavía.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ── Terminal readout ── */}
          <aside
            className="flex flex-col rounded-sm p-3"
            style={{ background: '#0A0F14', border: '1px solid #2A2F38' }}
          >
            <div className="mb-2 flex items-center gap-2 pb-2" style={{ borderBottom: '1px solid #2A2F38' }}>
              <IconTerminal2 size={15} stroke={2} color="var(--map-amber)" />
              <span
                className="text-[11px] tracking-[0.24em]"
                style={{ color: '#8B92A0', fontFamily: 'var(--font-term), monospace' }}
              >
                CONSOLA
              </span>
              <span className="hud-caret ml-auto h-2 w-2 rounded-full" style={{ background: 'var(--map-amber)' }} aria-hidden="true" />
            </div>

            <pre
              key={selectedId ?? 'idle'}
              aria-live="polite"
              className="hud-boot m-0 flex-1 whitespace-pre-wrap break-words text-[12px] leading-[1.7]"
              style={{ color: 'var(--map-amber)', fontFamily: 'var(--font-term), monospace' }}
            >
              {typed}
              <span className="hud-caret" aria-hidden="true">▌</span>
            </pre>

            {selected && !selected.data.locked && (
              <button
                onClick={() => onSelect(selected.data.template)}
                className="mt-3 w-full rounded-sm py-2 text-[13px] tracking-[0.2em] transition-transform active:scale-[0.98]"
                style={{
                  fontFamily: 'var(--font-hud), sans-serif',
                  fontWeight: 700,
                  color: '#1A1408',
                  background: 'linear-gradient(180deg,var(--map-amber-hi),var(--map-amber))',
                  border: '1px solid var(--map-amber-edge)',
                  boxShadow: '0 0 14px rgba(232,163,61,0.3)',
                }}
              >
                INICIAR RETO
              </button>
            )}

            {selected?.data.locked && (
              <div
                className="mt-3 flex items-center justify-center gap-2 rounded-sm py-2 text-[12px] tracking-[0.16em]"
                style={{ fontFamily: 'var(--font-term), monospace', color: '#4A4D52', border: '1px dashed #2A2F38' }}
              >
                <IconLock size={14} stroke={2} />
                BLOQUEADO
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

export function ChallengeMap(props: ChallengeMapProps) {
  // React Flow needs its provider in scope for useReactFlow (fitView).
  return (
    <ReactFlowProvider>
      <ChallengeMapInner {...props} />
    </ReactFlowProvider>
  );
}
