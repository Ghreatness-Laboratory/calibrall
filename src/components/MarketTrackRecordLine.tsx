'use client';

import React, { useEffect, useState } from 'react';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
import { trackRecordText } from '@/lib/markets/trackRecordText';

interface TrackResponse {
  label: string;
  settled: number;
  hitRate: number | null;
}

/** One quiet line under the pick: how this kind of market has actually performed. Hidden on any failure. */
export default function MarketTrackRecordLine({ marketCode }: { marketCode?: string }) {
  const [data, setData] = useState<TrackResponse | null>(null);

  useEffect(() => {
    if (!marketCode) return;
    let cancelled = false;
    cachedFetchJson<TrackResponse>(
      `/api/v1/performance/market-track?code=${encodeURIComponent(marketCode)}`,
      { ttlMs: 300_000 }
    ).then((res) => {
      if (!cancelled && res.ok && res.data) setData(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [marketCode]);

  if (!data) return null;
  return (
    <p className="text-[11.5px] leading-snug text-[var(--text-2)]">
      {trackRecordText(data)}
    </p>
  );
}
