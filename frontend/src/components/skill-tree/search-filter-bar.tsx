'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { SkillNode, Branch } from './types';
import { FOCUS_SEARCH_EVENT } from './keyboard-shortcuts';
import { BRANCH_INFO, challengeLevel, type ChallengeLevel } from './data';
import { skillTreeTheme, withAlpha } from '@/lib/skill-tree-theme';

const LEVELS: ChallengeLevel[] = ['básico', 'intermedio', 'avanzado', 'experto'];
const MAX_SUGGESTIONS = 4;

function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/**
 * Search-by-name (with live suggestions) + a category/difficulty/status
 * filter panel, sitting where the plain branch-legend pills used to live.
 * Doesn't own selection or map state — it just reports which node ids
 * currently match (`onMatchChange`, null = no active filter) and which
 * single node the user picked from the search dropdown (`onPickNode`).
 */
export function SearchFilterBar({
  nodes,
  onPickNode,
  onMatchChange,
  showStatus = true,
  placeholder = 'buscar reto por nombre...',
}: {
  nodes: SkillNode[];
  onPickNode: (node: SkillNode) => void;
  onMatchChange: (ids: Set<string> | null) => void;
  /** The "estado" group (locked / unlocked); off for the community grid, where every challenge is open. */
  showStatus?: boolean;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [branches, setBranches] = useState<Set<Branch>>(new Set());
  const [levels, setLevels] = useState<Set<ChallengeLevel>>(new Set());
  const [statuses, setStatuses] = useState<Set<'locked' | 'unlocked'>>(new Set());
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // «/» (keyboard-shortcuts.tsx) jumps to the search box.
  useEffect(() => {
    const focus = () => inputRef.current?.focus();
    window.addEventListener(FOCUS_SEARCH_EVENT, focus);
    return () => window.removeEventListener(FOCUS_SEARCH_EVENT, focus);
  }, []);
  const filterRef = useRef<HTMLDivElement>(null);

  // Click-outside closes whichever dropdown is open, like any normal menu.
  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (searchOpen && searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
      if (filtersOpen && filterRef.current && !filterRef.current.contains(e.target as Node)) setFiltersOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [searchOpen, filtersOpen]);

  const suggestions = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return [];
    // Title, or the author of a community challenge.
    const matches = nodes.filter((n) => normalize(n.title).includes(q) || (n.author != null && normalize(n.author).includes(q)));
    // Exact/starts-with matches first, then the rest — mirrors how a
    // real search-as-you-type ranks results instead of raw array order.
    matches.sort((a, b) => {
      const an = normalize(a.title);
      const bn = normalize(b.title);
      const score = (s: string) => (s === q ? 0 : s.startsWith(q) ? 1 : 2);
      return score(an) - score(bn);
    });
    return matches.slice(0, MAX_SUGGESTIONS);
  }, [query, nodes]);

  const activeFilterCount = branches.size + levels.size + statuses.size;

  // Recompute the matching id set whenever a filter changes — null (no
  // filters at all) tells the map "show everything at full opacity".
  useEffect(() => {
    if (activeFilterCount === 0) {
      onMatchChange(null);
      return;
    }
    const ids = new Set(
      nodes
        .filter((n) => {
          if (branches.size > 0 && !branches.has(n.branch)) return false;
          if (levels.size > 0 && !levels.has(challengeLevel(n))) return false;
          if (statuses.size > 0) {
            const isLocked = n.status === 'locked';
            const matchesLocked = statuses.has('locked') && isLocked;
            const matchesUnlocked = statuses.has('unlocked') && !isLocked;
            if (!matchesLocked && !matchesUnlocked) return false;
          }
          return true;
        })
        .map((n) => n.id),
    );
    onMatchChange(ids);
    // onMatchChange intentionally excluded — it's a fresh closure from the
    // parent every render, and including it would refire this effect on
    // every parent re-render instead of only on real filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches, levels, statuses, nodes]);

  function toggle<T>(set: Set<T>, value: T, setter: (s: Set<T>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setter(next);
  }

  function clearFilters() {
    setBranches(new Set());
    setLevels(new Set());
    setStatuses(new Set());
  }

  const pillBase = 'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-terminal lowercase tracking-wide transition-colors duration-200';

  return (
    <div className="flex shrink-0 items-center gap-2">
      {/* Search — icon-triggered, expands into a text field with a live
          suggestion dropdown underneath. */}
      <div ref={searchRef} className="relative">
        <div
          className={pillBase}
          style={{
            background: searchOpen ? 'var(--st-bg-base)' : 'var(--st-bg-panel)',
            border: `1.5px solid ${searchOpen ? 'var(--st-accent)' : withAlpha(skillTreeTheme.accent, 0.4)}`,
            color: 'var(--st-text-secondary)',
            boxShadow: searchOpen ? `0 0 12px ${withAlpha(skillTreeTheme.accent, 0.35)}` : undefined,
          }}
        >
          <Search size={13} style={{ color: 'var(--st-accent)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
            placeholder={placeholder}
            className="w-40 bg-transparent font-terminal text-xs lowercase tracking-wide outline-none placeholder:opacity-60 sm:w-52"
            style={{ color: 'var(--st-text-primary)' }}
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="limpiar búsqueda" className="shrink-0">
              <X size={12} style={{ color: 'var(--st-text-secondary)' }} />
            </button>
          )}
        </div>

        {searchOpen && query.trim() && (
          <div
            className="absolute left-0 top-[calc(100%+6px)] z-30 w-64 overflow-hidden font-terminal"
            style={{ background: 'var(--st-bg-panel)', border: '1px solid var(--st-border)', boxShadow: '0 12px 32px rgba(0,0,0,0.5)' }}
          >
            {suggestions.length === 0 ? (
              <p className="px-3 py-3 text-xs lowercase" style={{ color: 'var(--st-text-secondary)' }}>
                sin coincidencias
              </p>
            ) : (
              suggestions.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => { onPickNode(n); setSearchOpen(false); setQuery(''); }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-white/5"
                >
                  <span className="truncate lowercase" style={{ color: 'var(--st-text-primary)' }}>{n.title}</span>
                  <span className="shrink-0 lowercase tracking-wide" style={{ color: BRANCH_INFO[n.branch].color }}>
                    {BRANCH_INFO[n.branch].label}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Filters — a checkbox panel grouped by category/difficulty/status,
          dimming non-matching nodes on the map instead of hiding them
          outright (the map's own edges stay legible either way). */}
      <div ref={filterRef} className="relative">
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className={pillBase}
          style={{
            background: activeFilterCount > 0 || filtersOpen ? withAlpha(skillTreeTheme.accent, 0.15) : 'var(--st-bg-panel)',
            border: `1.5px solid ${activeFilterCount > 0 || filtersOpen ? 'var(--st-accent)' : withAlpha(skillTreeTheme.accent, 0.4)}`,
            color: activeFilterCount > 0 || filtersOpen ? 'var(--st-accent)' : 'var(--st-text-secondary)',
            boxShadow: activeFilterCount > 0 || filtersOpen ? `0 0 12px ${withAlpha(skillTreeTheme.accent, 0.35)}` : undefined,
          }}
        >
          <SlidersHorizontal size={13} style={{ color: 'var(--st-accent)' }} />
          filtrar
          {activeFilterCount > 0 && (
            <span
              className="grid h-4 w-4 place-items-center rounded-full text-xs font-semibold"
              style={{ background: 'var(--st-accent)', color: skillTreeTheme.bgBase }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>

        {filtersOpen && (
          <div
            className="absolute right-0 top-[calc(100%+6px)] z-30 w-56 font-terminal"
            style={{ background: 'var(--st-bg-panel)', border: '1px solid var(--st-border)', boxShadow: '0 12px 32px rgba(0,0,0,0.5)' }}
          >
            <FilterGroup label="categoría">
              {Object.values(BRANCH_INFO).map((b) => (
                <FilterCheckbox
                  key={b.id}
                  checked={branches.has(b.id)}
                  onChange={() => toggle(branches, b.id, setBranches)}
                  label={b.label}
                  color={b.color}
                />
              ))}
            </FilterGroup>
            <FilterGroup label="dificultad" last={!showStatus}>
              {LEVELS.map((lvl) => (
                <FilterCheckbox
                  key={lvl}
                  checked={levels.has(lvl)}
                  onChange={() => toggle(levels, lvl, setLevels)}
                  label={lvl}
                />
              ))}
            </FilterGroup>
            {showStatus && (
              <FilterGroup label="estado" last>
                <FilterCheckbox
                  checked={statuses.has('unlocked')}
                  onChange={() => toggle(statuses, 'unlocked', setStatuses)}
                  label="desbloqueado"
                />
                <FilterCheckbox
                  checked={statuses.has('locked')}
                  onChange={() => toggle(statuses, 'locked', setStatuses)}
                  label="bloqueado"
                />
              </FilterGroup>
            )}

            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                className="w-full border-t px-3 py-2 text-left text-xs lowercase tracking-wide transition-colors hover:bg-white/5"
                style={{ borderColor: 'var(--st-border)', color: 'var(--st-accent)' }}
              >
                limpiar filtros
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterGroup({ label, last, children }: { label: string; last?: boolean; children: React.ReactNode }) {
  return (
    <div className={last ? 'py-2' : 'border-b py-2'} style={{ borderColor: 'var(--st-border)' }}>
      <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--st-text-secondary)' }}>
        {label}
      </p>
      {children}
    </div>
  );
}

function FilterCheckbox({
  checked,
  onChange,
  label,
  color,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  color?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs lowercase tracking-wide transition-colors hover:bg-white/5">
      <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
      <span
        className="grid h-3.5 w-3.5 shrink-0 place-items-center rounded-sm border"
        style={{
          borderColor: checked ? (color ?? 'var(--st-accent)') : 'var(--st-border)',
          background: checked ? (color ?? 'var(--st-accent)') : 'transparent',
        }}
      >
        {checked && <span className="h-1.5 w-1.5 rounded-sm" style={{ background: skillTreeTheme.bgBase }} />}
      </span>
      <span style={{ color: checked ? (color ?? 'var(--st-text-primary)') : 'var(--st-text-secondary)' }}>{label}</span>
    </label>
  );
}
