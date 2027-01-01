'use client';

import React from 'react';
import MarketTrackRecordLine from '@/components/MarketTrackRecordLine';
import { selectExperimentalOptions } from '@/lib/markets/experimentalOptions';
import { cleanDisplayText } from '@/lib/utils/formatText';
import type { MarketPrediction } from '@/types';

/** Goal-run and shots options that clear their probability gates. Never the headline pick. */
export default function ExperimentalOptionsList({
  predictions,
  topPick,
}: {
  predictions: MarketPrediction[];
  topPick?: MarketPrediction | null;
}) {
  const options = selectExperimentalOptions(predictions, topPick);
  if (options.length === 0) return null;
  return (
    <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-[14px] font-semibold text-[var(--text)]">Experimental options</h3>
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30">
          Experimental
        </span>
      </div>
      <p className="text-[12px] leading-snug text-[var(--text-2)]">
        These clear the same probability gate as other picks but are still being proven, so they are never the
        headline pick.
      </p>
      <ul className="space-y-2.5">
        {options.map((p) => {
          const pct = (p.calibratedProbability ?? p.modelProbability) * 100;
          return (
            <li key={p.id || p.marketCode} className="border-t border-[var(--line)] pt-2.5 first:border-t-0 first:pt-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] text-[var(--text-2)] leading-tight">
                    {cleanDisplayText(String(p.marketName || ''))}
                  </div>
                  <div className="text-[14px] font-semibold text-[var(--text)] break-words">
                    {cleanDisplayText(String(p.selection || ''))}
                  </div>
                </div>
                <div className="font-display text-[18px] font-bold text-[var(--text)] tabular-nums shrink-0">
                  {pct.toFixed(1)}%
                </div>
              </div>
              <MarketTrackRecordLine marketCode={p.marketCode} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
