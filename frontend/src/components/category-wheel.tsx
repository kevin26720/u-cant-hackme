'use client';

import { useMemo, useRef, useState } from 'react';
import {
  Search, Globe, Lock, FileSearch, Cpu, Terminal,
  Network, Cloud, Package, MessageSquareWarning,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useReducedMotionSafe } from '@/lib/motion';

const CATEGORY_ICONS: Record<string, typeof Search> = {
  osint: Search,
  web: Globe,
  crypto: Lock,
  forensics: FileSearch,
  reversing: Cpu,
  pwn: Terminal,
  network: Network,
  cloud: Cloud,
  linux: Terminal,
  'prompt-injection': MessageSquareWarning,
  misc: Package,
};

function iconFor(category: string) {
  return CATEGORY_ICONS[category.toLowerCase()] ?? Package;
}

const OUTER_R = 100;
const INNER_R = 25;
const CENTER = 100;
const ICON_R = OUTER_R * 0.65;

function point(r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: CENTER + r * Math.cos(rad), y: CENTER + r * Math.sin(rad) };
}

function sectorPath(startAngle: number, endAngle: number) {
  const large = endAngle - startAngle > 180 ? 1 : 0;
  const oStart = point(OUTER_R, startAngle);
  const oEnd = point(OUTER_R, endAngle);
  const iEnd = point(INNER_R, endAngle);
  const iStart = point(INNER_R, startAngle);
  return [
    `M ${oStart.x} ${oStart.y}`,
    `A ${OUTER_R} ${OUTER_R} 0 ${large} 1 ${oEnd.x} ${oEnd.y}`,
    `L ${iEnd.x} ${iEnd.y}`,
    `A ${INNER_R} ${INNER_R} 0 ${large} 0 ${iStart.x} ${iStart.y}`,
    'Z',
  ].join(' ');
}

interface CategoryWheelProps {
  categories: string[];
  counts?: Record<string, number>;
  onSelect: (category: string) => void;
  onClose?: () => void;
  className?: string;
}

/**
 * GTA-style category selector wheel: N equal segments around a center HUD.
 * Tap a segment or drag around the center to preview, release/click to
 * lock a selection (segment "puffs" + snap-rotates into place), then
 * confirm with the pill button below to actually filter the labs list.
 */
export function CategoryWheel({ categories, counts, onSelect, onClose, className }: CategoryWheelProps) {
  const reduced = useReducedMotionSafe();
  const wheelRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const items = useMemo(() => categories.map((cat) => ({ cat, Icon: iconFor(cat) })), [categories]);
  const n = items.length;
  const segmentAngle = 360 / Math.max(n, 1);

  if (n === 0) return null;

  const displayIndex = hoverIndex ?? activeIndex;
  const current = items[displayIndex];

  const targetRotation = -90 - (activeIndex * segmentAngle + segmentAngle / 2);

  // Screen-space angle -> original (pre-rotation) segment index. The ring is
  // visually rotated by `targetRotation`, so that offset must be undone first.
  function angleToIndex(screenAngleDeg: number) {
    const local = screenAngleDeg - targetRotation;
    const norm = ((local % 360) + 360) % 360;
    return Math.floor(norm / segmentAngle) % n;
  }

  function pointerAngle(clientX: number, clientY: number) {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  }

  function handlePointerDown(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    setHoverIndex(angleToIndex(pointerAngle(e.clientX, e.clientY)));
  }

  function handlePointerMove(e: React.PointerEvent) {
    setHoverIndex(angleToIndex(pointerAngle(e.clientX, e.clientY)));
  }

  function handlePointerUp(e: React.PointerEvent) {
    if (dragging) {
      setActiveIndex(angleToIndex(pointerAngle(e.clientX, e.clientY)));
    }
    setDragging(false);
    setHoverIndex(null);
  }

  function handleMouseLeave() {
    if (!dragging) setHoverIndex(null);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowRight') { e.preventDefault(); setActiveIndex((i) => (i + 1) % n); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setActiveIndex((i) => (i - 1 + n) % n); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(items[activeIndex].cat); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose?.(); }
  }

  const wheelSize = 'clamp(260px, min(85vw, 60vmin), 480px)';

  return (
    <div className={className ?? 'flex flex-col items-center'}>
      <div
        ref={wheelRef}
        role="listbox"
        aria-label="Selector de categoría de retos"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onMouseLeave={handleMouseLeave}
        className="relative touch-none select-none outline-none cursor-pointer rounded-full"
        style={{ width: wheelSize, height: wheelSize, filter: 'none', boxShadow: '0 0 60px rgba(0,0,0,0.6)' }}
      >
        <motion.div
          className="absolute inset-0"
          animate={{ rotate: reduced ? 0 : targetRotation }}
          initial={false}
          transition={{ duration: reduced ? 0 : 0.25, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <svg viewBox="0 0 200 200" className="pointer-events-none h-full w-full">
            {items.map((it, i) => {
              const start = i * segmentAngle;
              const end = start + segmentAngle;
              const isSelected = i === activeIndex;
              const isHover = i === hoverIndex && i !== activeIndex;
              return (
                <path
                  key={it.cat}
                  d={sectorPath(start, end)}
                  fill={isSelected ? 'rgba(159,239,0,0.25)' : isHover ? 'rgba(159,239,0,0.15)' : '#141A21'}
                  stroke="#1F2937"
                  strokeWidth="1"
                  style={{
                    transformBox: 'view-box',
                    transformOrigin: `${CENTER}px ${CENTER}px`,
                    transform: isSelected ? 'scale(1.03)' : 'scale(1)',
                    transition: 'fill 150ms ease-out, transform 150ms ease-out',
                  }}
                />
              );
            })}
          </svg>

          {items.map((it, i) => {
            const mid = i * segmentAngle + segmentAngle / 2;
            const p = point(ICON_R, mid);
            const leftPct = (p.x / 200) * 100;
            const topPct = (p.y / 200) * 100;
            const isActive = i === activeIndex;
            const isHover = i === hoverIndex && i !== activeIndex;
            const { Icon } = it;
            return (
              <div
                key={it.cat}
                aria-hidden="true"
                className="pointer-events-none absolute"
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  transform: `translate(-50%, -50%) rotate(${reduced ? 0 : -targetRotation}deg)`,
                }}
              >
                <Icon
                  width={32}
                  height={32}
                  strokeWidth={2}
                  color={isActive || isHover ? '#9FEF00' : '#EAEAEA'}
                  style={{ transition: 'color 150ms ease-out' }}
                />
              </div>
            );
          })}
        </motion.div>

        {/* Center HUD — fixed, does not rotate with the ring */}
        <div
          className="pointer-events-none absolute rounded-full flex flex-col items-center justify-center text-center px-2"
          style={{
            left: '50%',
            top: '50%',
            width: `${(INNER_R * 2 * 100) / 200}%`,
            height: `${(INNER_R * 2 * 100) / 200}%`,
            transform: 'translate(-50%, -50%)',
            background: '#0D1117',
            border: '1px solid #1F2937',
          }}
        >
          <span className="font-hud text-xl font-extrabold text-white leading-tight">{current.cat}</span>
          <span className="font-hud mt-1 text-xs font-bold text-[#8B949E]">
            {counts ? `${counts[current.cat] ?? 0} retos` : ''}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onSelect(items[activeIndex].cat)}
        className="mt-8 font-sans text-sm font-semibold transition-transform active:scale-[0.97] active:opacity-85"
        style={{ minWidth: 220, padding: '12px 28px', borderRadius: 24, backgroundColor: '#9FEF00', color: '#0D1117', filter: 'none' }}
      >
        Seleccionar {items[activeIndex].cat}
      </button>
    </div>
  );
}
