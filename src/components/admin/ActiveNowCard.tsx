'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Activity } from 'lucide-react';

interface PresenceResponse {
  available: boolean;
  reason?: string;
  activeNow?: number;
  signedIn?: number;
  guests?: number;
  last24h?: number;
  windowMinutes?: number;
}

export default function ActiveNowCard() {
  const [data, setData] = useState<PresenceResponse | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/presence', { cache: 'no-store' });
      if (!res.ok) return;
      setData((await res.json()) as PresenceResponse);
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

  return (
    <div
      data-testid="admin-active-now"
      className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] flex items-center gap-4"
    >
      <div className="w-9 h-9 rounded-[10px] bg-[var(--accent-soft,var(--surface-2))] flex items-center justify-center shrink-0">
        <Activity className="w-4 h-4 text-[var(--accent)]" />
      </div>
      {!data ? (
        <div className="text-[12.5px] text-[var(--text-2)]">Loading active visitors...</div>
      ) : !data.available ? (
        <div className="text-[12.5px] text-[var(--text-2)]">{data.reason || 'Active visitors unavailable.'}</div>
      ) : (
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-[26px] font-bold text-[var(--text)] tabular-nums">
              {data.activeNow}
            </span>
            <span className="text-[13px] text-[var(--text-2)]">active now</span>
          </div>
          <div className="text-[11.5px] text-[var(--text-3)]">
            {data.signedIn} signed in, {data.guests} guests · {data.last24h} visitors in the last 24 hours ·
            seen in the last {data.windowMinutes} minutes
          </div>
        </div>
      )}
    </div>
  );
}
