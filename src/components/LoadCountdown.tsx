'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { countdownLabel, readLoadEstimateMs, recordLoadMs } from '@/lib/utils/loadTimeEstimate';

interface Props {
  /** True while loading. When it flips to false the real duration is remembered. */
  active: boolean;
  /** Storage key so each screen learns its own typical time. */
  storageKey: string;
  title: string;
  /** Used until the browser has seen a real load. */
  defaultEstimateMs?: number;
}

export default function LoadCountdown({ active, storageKey, title, defaultEstimateMs = 8000 }: Props) {
  const [elapsed, setElapsed] = useState(0);
  const [estimate, setEstimate] = useState(defaultEstimateMs);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) return;
    const start = Date.now();
    startRef.current = start;
    setElapsed(0);
    setEstimate(readLoadEstimateMs(storageKey, defaultEstimateMs));
    const id = window.setInterval(() => setElapsed(Date.now() - start), 200);
    // A load that ran while the tab was hidden (screen off, app minimized) says nothing
    // about how long the work really takes, so it is not remembered.
    let wasHidden = document.visibilityState === 'hidden';
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') wasHidden = true;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      if (!wasHidden) recordLoadMs(storageKey, Date.now() - start);
    };
  }, [active, storageKey, defaultEstimateMs]);

  const pct = Math.min(95, Math.round((elapsed / Math.max(1000, estimate)) * 100));
  const seconds = (elapsed / 1000).toFixed(1);

  return (
    <div
      role="status"
      aria-live="polite"
      className="border border-[var(--line)] rounded-[18px] bg-[var(--surface)] p-5 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-[13.5px] font-semibold text-[var(--text)] min-w-0">
          <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" aria-hidden="true" />
          <span className="truncate">{title}</span>
        </div>
        <span className="text-[12px] font-bold tabular-nums text-[var(--accent)] whitespace-nowrap">
          {seconds}s
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-[11.5px] text-[var(--text-2)] tabular-nums">{countdownLabel(elapsed, estimate)}</p>
    </div>
  );
}
