'use client';

import { Loader2, Radar } from 'lucide-react';
import { useLabsNavigation } from '@/lib/labs-navigation.store';

export function LabsLoadingOverlay() {
  const { isNavigating, targetLabName } = useLabsNavigation();

  if (!isNavigating) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#02060a]/70 backdrop-blur-sm"
    >
      <div className="w-[min(92vw,460px)] rounded-md border border-green-500/25 bg-[#081a10]/95 p-5 shadow-[0_20px_80px_rgba(0,255,120,0.2)]">
        <div className="mb-4 flex items-center gap-2 text-green-300">
          <Radar className="h-5 w-5" strokeWidth={1.5} />
          <p className="text-sm uppercase tracking-[0.24em] font-mono">Route Transition</p>
        </div>

        <div className="flex items-center gap-3 rounded-md border border-green-500/20 bg-[#0a2015] px-3 py-3">
          <Loader2 className="h-5 w-5 animate-spin text-green-300" strokeWidth={1.8} />
          <div>
            <p className="text-base uppercase tracking-[0.18em] text-green-100 font-mono">Loading challenge</p>
            <p className="mt-1 text-sm text-green-300/80">{targetLabName ?? 'Preparing operation...'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
