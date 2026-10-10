'use client';

import { useEffect, useState, useImperativeHandle, forwardRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BookOpen, Flag, Search, Wrench, Crosshair, Crown, Zap,
  FileText, Clock, ChevronDown, ChevronUp, RefreshCw, Loader2,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { BitacoraEntry, BitacoraEntryType, PentestPhase } from '@/lib/types';

const PHASE_META: Record<PentestPhase, { icon: typeof Search; label: string; color: string }> = {
  reconnaissance:    { icon: Search,    label: 'Recon',      color: 'text-blue-400' },
  scanning:          { icon: Crosshair, label: 'Scanning',   color: 'text-green-400' },
  gaining_access:    { icon: Flag,      label: 'Access',     color: 'text-amber-400' },
  maintaining_access:{ icon: Crown,     label: 'Persist',    color: 'text-purple-400' },
  covering_tracks:   { icon: Wrench,    label: 'Cover',      color: 'text-slate-400' },
};

const TYPE_ICON: Record<BitacoraEntryType, typeof FileText> = {
  note: FileText,
  flag_captured: Flag,
  tool_used: Wrench,
  recon: Search,
  exploit: Zap,
  privesc: Crown,
  custom: Crosshair,
};

const TYPE_COLOR: Record<BitacoraEntryType, string> = {
  note: 'border-slate-500/30 text-slate-400',
  flag_captured: 'border-amber-400/40 text-amber-400',
  tool_used: 'border-green-400/30 text-green-400',
  recon: 'border-blue-400/30 text-blue-400',
  exploit: 'border-red-400/30 text-red-400',
  privesc: 'border-purple-400/30 text-purple-400',
  custom: 'border-emerald-400/30 text-emerald-400',
};

export interface BitacoraPanelHandle {
  refresh: () => void;
}

interface BitacoraPanelProps {
  labId: string;
}

export const BitacoraPanel = forwardRef<BitacoraPanelHandle, BitacoraPanelProps>(
  function BitacoraPanel({ labId }, ref) {
    const [entries, setEntries] = useState<BitacoraEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [collapsed, setCollapsed] = useState(false);
    const [expandedId, setExpandedId] = useState<string | null>(null);

    const load = useCallback(async () => {
      setLoading(true);
      try {
        const data = await api.bitacora.entries(labId);
        setEntries(data);
      } catch {
        /* silent — panel is supplementary */
      } finally {
        setLoading(false);
      }
    }, [labId]);

    useEffect(() => { load(); }, [load]);

    useImperativeHandle(ref, () => ({ refresh: load }), [load]);

    const flagCount = entries.filter(e => e.entry_type === 'flag_captured').length;

    return (
      <div className="border border-green-500/15 bg-[#0f2418]">
        {/* ── Header ── */}
        <button
          onClick={() => setCollapsed(prev => !prev)}
          className="w-full flex items-center justify-between px-5 py-3 border-b border-green-500/10 hover:bg-green-500/5 transition-colors"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-green-400/60" strokeWidth={1.5} />
            <span className="text-sm tracking-[0.3em] text-slate-300 uppercase font-bold font-heading">
              Bitácora de Pentesting
            </span>
            {entries.length > 0 && (
              <span className="ml-2 px-2 py-0.5 text-xs tracking-[0.15em] uppercase border border-green-500/20 bg-green-500/10 text-green-300">
                {entries.length} {entries.length === 1 ? 'entrada' : 'entradas'}
              </span>
            )}
            {flagCount > 0 && (
              <span className="px-2 py-0.5 text-xs tracking-[0.15em] uppercase border border-amber-400/30 bg-amber-400/10 text-amber-300">
                🏴 {flagCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={(e) => { e.stopPropagation(); load(); }}
              className="p-1.5 text-slate-500 hover:text-green-400 transition-colors"
              title="Refrescar bitácora"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            </button>
            {collapsed
              ? <ChevronDown className="h-5 w-5 text-slate-500" strokeWidth={1.5} />
              : <ChevronUp className="h-5 w-5 text-slate-500" strokeWidth={1.5} />}
          </div>
        </button>

        {/* ── Body ── */}
        <AnimatePresence initial={false}>
          {!collapsed && (
            <motion.div
              key="body"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden"
            >
              <div className="p-5 space-y-3 max-h-[420px] overflow-y-auto custom-scrollbar">
                {loading && entries.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500 tracking-wide">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Cargando bitácora…
                  </div>
                ) : entries.length === 0 ? (
                  <div className="text-center py-8 space-y-2">
                    <BookOpen className="h-8 w-8 text-slate-600 mx-auto" strokeWidth={1} />
                    <p className="text-sm text-slate-500 tracking-wide">
                      Sin entradas aún. Captura una flag para iniciar tu bitácora.
                    </p>
                  </div>
                ) : (
                  <AnimatePresence initial={false}>
                    {entries.map((entry, idx) => {
                      const TypeIcon = TYPE_ICON[entry.entry_type] ?? FileText;
                      const typeColor = TYPE_COLOR[entry.entry_type] ?? TYPE_COLOR.note;
                      const phaseMeta = PHASE_META[entry.phase];
                      const PhaseIcon = phaseMeta?.icon ?? FileText;
                      const isExpanded = expandedId === entry.id;
                      const isFlag = entry.entry_type === 'flag_captured';
                      const date = new Date(entry.created_at);
                      const timeStr = date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
                      const dateStr = date.toLocaleDateString('es', { day: '2-digit', month: 'short' });

                      return (
                        <motion.div
                          key={entry.id}
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ delay: idx * 0.05 }}
                          className={`border ${isFlag ? 'border-amber-400/25 bg-amber-500/5' : 'border-green-500/10 bg-[#0a2015]'} hover:border-green-500/25 transition-colors group`}
                        >
                          <button
                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                            className="w-full text-left px-4 py-3 flex items-start gap-3"
                          >
                            {/* Type badge */}
                            <div className={`shrink-0 h-8 w-8 border ${typeColor} bg-black/20 flex items-center justify-center mt-0.5`}>
                              <TypeIcon className="h-4 w-4" strokeWidth={1.5} />
                            </div>

                            {/* Title + meta */}
                            <div className="flex-1 min-w-0">
                              <p className={`text-sm font-bold uppercase tracking-wide ${isFlag ? 'text-amber-300' : 'text-slate-200'}`}>
                                {entry.title}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                {/* Phase */}
                                <span className={`flex items-center gap-1 text-xs tracking-[0.12em] uppercase ${phaseMeta?.color ?? 'text-slate-500'}`}>
                                  <PhaseIcon className="h-3 w-3" strokeWidth={2} />
                                  {phaseMeta?.label ?? entry.phase}
                                </span>
                                {/* Timestamp */}
                                <span className="flex items-center gap-1 text-xs text-slate-600 tracking-wider">
                                  <Clock className="h-3 w-3" strokeWidth={2} />
                                  {dateStr} {timeStr}
                                </span>
                                {/* Entry type tag */}
                                <span className={`text-xs px-1.5 py-0.5 border ${typeColor} tracking-[0.12em] uppercase`}>
                                  {entry.entry_type.replace('_', ' ')}
                                </span>
                              </div>
                            </div>

                            {/* Expand indicator */}
                            <ChevronDown
                              className={`h-4 w-4 text-slate-600 shrink-0 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                              strokeWidth={2}
                            />
                          </button>

                          {/* Expanded content */}
                          <AnimatePresence>
                            {isExpanded && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.2 }}
                                className="overflow-hidden"
                              >
                                <div className="px-4 pb-4 pt-0 space-y-3 border-t border-green-500/10 mx-4 pt-3">
                                  {/* Content */}
                                  <div className="text-sm text-slate-400 leading-relaxed whitespace-pre-wrap">
                                    {entry.content}
                                  </div>

                                  {/* Tools used */}
                                  {entry.tools_used && entry.tools_used.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-xs text-slate-500 tracking-[0.15em] uppercase font-bold">Tools:</span>
                                      {entry.tools_used.map(tool => (
                                        <span key={tool} className="px-2 py-0.5 text-xs border border-green-500/20 bg-green-500/5 text-green-300 tracking-wider">
                                          {tool}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {/* Commands */}
                                  {entry.commands_executed && entry.commands_executed.length > 0 && (
                                    <div className="bg-[#05130b] border border-green-500/10 p-3">
                                      <p className="text-xs text-slate-500 tracking-[0.15em] uppercase font-bold mb-1.5">Commands:</p>
                                      <pre className="text-xs text-green-400 font-mono overflow-x-auto">
                                        {entry.commands_executed.join('\n')}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }
);
