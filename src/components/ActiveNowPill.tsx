'use client';

import React, { useCallback, useEffect, useState } from 'react';

/** Small public "active now" count. Shows nothing until a real number is available. */
export default function ActiveNowPill() {
  const [count, setCount] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/presence/count', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.available && typeof json.activeNow === 'number') setCount(json.activeNow);
    } catch {
      /* keep the last value */
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load();
    }, 30_000);
    return () => clearInterval(t);
  }, [load]);

  if (count === null || count < 1) return null;

  return (
    <div className="flex justify-end pb-2" data-testid="active-now-pill">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)]">
        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
        </span>
        <span className="tabular-nums">{count.toLocaleString()}</span> active now
      </span>
    </div>
  );
}
