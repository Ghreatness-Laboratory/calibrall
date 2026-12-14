import React from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Scale, Target } from 'lucide-react';

export interface PublicRecordCardProps {
  settledCount: number;
  hitRate: number | null;
  brierScore: number | null;
  href?: string;
}

const MIN_SAMPLE_FOR_METRICS = 30;
const BRIER_SCALE_MAX = 0.25;

export default function PublicRecordCard({
  settledCount,
  hitRate,
  brierScore,
  href = '/performance',
}: PublicRecordCardProps) {
  const safeSettled = Number.isFinite(settledCount) && settledCount > 0 ? Math.floor(settledCount) : 0;
  const hasFullRecord =
    safeSettled >= MIN_SAMPLE_FOR_METRICS &&
    hitRate !== null &&
    Number.isFinite(hitRate) &&
    brierScore !== null &&
    Number.isFinite(brierScore);

  const hitRatePct =
    hasFullRecord && hitRate !== null ? Math.max(0, Math.min(100, hitRate * 100)) : null;
  const brierFormatted =
    hasFullRecord && brierScore !== null ? Math.max(0, brierScore).toFixed(3) : null;
  const brierMarkerPct =
    hasFullRecord && brierScore !== null
      ? Math.max(0, Math.min(100, (brierScore / BRIER_SCALE_MAX) * 100))
      : null;

  return (
    <section
      aria-label="Public record"
      data-testid="public-record-card"
      className="bg-[var(--surface)] border border-[var(--line)] rounded-[20px] p-4 sm:p-6 space-y-4 min-w-0"
    >
      {/* 1. Header: Public record + Live pill with lime dot */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <h2 className="font-display text-[17px] sm:text-[18px] font-bold text-[var(--text)] leading-tight">
          Public record
        </h2>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[11px] font-semibold text-[var(--accent)] shrink-0 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-fill)]" aria-hidden="true" />
          <span>Live</span>
        </span>
      </div>

      {/* 2. 3-column metrics row with vertical hairline dividers */}
      <div className="grid grid-cols-3 divide-x divide-[var(--line)] rounded-[14px] bg-[var(--surface-2)]/55 border border-[var(--line)] py-3.5">
        {/* Column 1: Settled picks */}
        <div className="px-2 sm:px-4 flex flex-col items-start gap-2 min-w-0">
          <div
            className="w-8 h-8 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <Check className="w-4 h-4" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 w-full space-y-1">
            <div className="font-display text-[20px] sm:text-[24px] font-bold leading-none tracking-[-0.02em] text-[var(--text)] tabular-nums whitespace-nowrap">
              {safeSettled.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] sm:text-[12px] text-[var(--text-2)] leading-tight">
              Settled picks
            </div>
          </div>
        </div>

        {hasFullRecord && hitRatePct !== null && brierFormatted !== null ? (
          <>
            {/* Column 2: Hit rate */}
            <div className="px-2 sm:px-4 flex flex-col items-start gap-2 min-w-0">
              <div
                className="w-8 h-8 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <Target className="w-4 h-4" strokeWidth={2} />
              </div>
              <div className="min-w-0 w-full space-y-1">
                <div className="font-display text-[20px] sm:text-[24px] font-bold leading-none tracking-[-0.02em] text-[var(--text)] tabular-nums whitespace-nowrap">
                  {hitRatePct.toFixed(1)}%
                </div>
                <div className="text-[11px] sm:text-[12px] text-[var(--text-2)] leading-tight">
                  Hit rate
                </div>
                <div
                  className="w-full h-1 rounded-full bg-[var(--surface)] overflow-hidden"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full bg-[var(--accent-fill)]"
                    style={{ width: `${hitRatePct.toFixed(1)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Column 3: Brier score */}
            <div className="px-2 sm:px-4 flex flex-col items-start gap-2 min-w-0">
              <div
                className="w-8 h-8 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <Scale className="w-4 h-4" strokeWidth={2} />
              </div>
              <div className="min-w-0 w-full space-y-1">
                <div className="font-display text-[20px] sm:text-[24px] font-bold leading-none tracking-[-0.02em] text-[var(--text)] tabular-nums whitespace-nowrap">
                  {brierFormatted}
                </div>
                <div className="text-[11px] sm:text-[12px] text-[var(--text-2)] leading-tight">
                  Brier score
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="col-span-2 px-3 sm:px-4 flex flex-col justify-center min-w-0">
            <div className="flex items-center gap-2 mb-1.5" aria-hidden="true">
              <div className="w-8 h-8 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Target className="w-4 h-4" strokeWidth={2} />
              </div>
              <div className="w-8 h-8 rounded-[9px] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Scale className="w-4 h-4" strokeWidth={2} />
              </div>
            </div>
            <div className="font-display text-[15px] sm:text-[17px] font-bold text-[var(--text)] leading-tight">
              Record building
            </div>
            <div className="text-[11px] text-[var(--text-3)] leading-tight mt-0.5">
              Hit rate and Brier score unlock at 30 settled picks
            </div>
          </div>
        )}
      </div>

      {/* 3. Calibration gradient row */}
      <div className="space-y-2 pt-0.5 min-w-0">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-[var(--text)]">Calibration</span>
          <span className="text-[11.5px] text-[var(--text-2)]">
            {hasFullRecord ? 'Lower is better' : 'Record building'}
          </span>
        </div>

        <div className="relative h-2.5 w-full rounded-full bg-[linear-gradient(90deg,#A6E04A_0%,#E8B65B_55%,#E5684F_100%)]">
          {brierMarkerPct !== null && (
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0A0E0D] shadow-sm"
              style={{ left: `clamp(7px, ${brierMarkerPct.toFixed(2)}%, calc(100% - 7px))` }}
              aria-label={`Brier score ${brierFormatted}`}
            />
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)] tabular-nums">
          <span>0.00 perfect</span>
          <span>0.25 = guessing 50/50</span>
        </div>
      </div>

      {/* 4. Full-width CTA button */}
      <Link
        href={href}
        className="w-full min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[13px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 transition-colors touch-press"
      >
        <span>View the full record</span>
        <ArrowRight className="w-4 h-4 text-[var(--accent)]" strokeWidth={2} />
      </Link>

      {/* 5. Muted accountability note */}
      <p className="text-[11.5px] leading-[1.5] text-[var(--text-3)]">
        Every pick is saved before kickoff and scored after full time. Losses are included.
      </p>
    </section>
  );
}
