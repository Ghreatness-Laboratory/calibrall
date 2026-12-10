'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Layers, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
import type { DailySlipRecordRow, SlipRecordSummary } from '@/lib/slips/types';

export default function SlipRecordSection() {
  const [summary, setSummary] = useState<SlipRecordSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedSlipId, setExpandedSlipId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await cachedFetchJson<SlipRecordSummary>('/api/v1/slips/record', {
          ttlMs: 120_000,
        });
        if (!res.ok || !res.data) return;
        if (active) setSummary(res.data);
      } catch {
        // Non-fatal
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const badgeClass = (status: DailySlipRecordRow['status']) => {
    if (status === 'WON') {
      return 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]';
    }
    if (status === 'LOST') {
      return 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-3)]';
    }
    if (status === 'VOID') {
      return 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)]';
    }
    return 'bg-[var(--medium-soft)] border-[var(--medium)]/40 text-[var(--medium)]';
  };

  return (
    <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-display text-[15px] font-bold text-[var(--text)] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent)]" />
            <span>Slip record</span>
          </h2>
          <p className="text-[11.5px] text-[var(--text-2)] leading-[1.45]">
            Tracks every built slip and daily pre kickoff snapshot through settlement with predicted vs realised hit rate.
          </p>
        </div>

        <Link
          href="/slips"
          className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[11.5px] font-semibold text-[var(--accent)] hover:bg-[var(--bg)] shrink-0"
        >
          <span>Build a slip</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {loading ? (
        <div className="space-y-2 animate-pulse">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="h-16 bg-[var(--surface-2)] rounded-[12px]" />
            <div className="h-16 bg-[var(--surface-2)] rounded-[12px]" />
            <div className="h-16 bg-[var(--surface-2)] rounded-[12px]" />
            <div className="h-16 bg-[var(--surface-2)] rounded-[12px]" />
          </div>
        </div>
      ) : summary ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] p-3">
              <div className="text-[10.5px] text-[var(--text-3)]">Tracked slips</div>
              <div className="font-display text-[18px] font-bold text-[var(--text)] tabular-nums mt-0.5">
                {summary.totalSlips}
              </div>
              <div className="text-[10.5px] text-[var(--text-2)] tabular-nums">
                {summary.builtSlipsCount ?? 0} built · {summary.dailyPresetCount ?? 0} daily
              </div>
            </div>

            <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] p-3">
              <div className="text-[10.5px] text-[var(--text-3)]">Realised hit rate</div>
              <div className="font-display text-[18px] font-bold text-[var(--accent)] tabular-nums mt-0.5">
                {summary.hitRatePct !== null ? `${summary.hitRatePct.toFixed(1)}%` : 'Pending'}
              </div>
              <div className="text-[10.5px] text-[var(--text-2)] tabular-nums">
                {summary.wonSlips}W · {summary.lostSlips}L
              </div>
            </div>

            <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] p-3">
              <div className="text-[10.5px] text-[var(--text-3)]">Predicted hit rate</div>
              <div className="font-display text-[18px] font-bold text-[var(--text)] tabular-nums mt-0.5">
                {(summary.settledPredictedAvgHitRatePct ?? summary.predictedAvgHitRatePct) !== null
                  ? `${(
                      summary.settledPredictedAvgHitRatePct ??
                      summary.predictedAvgHitRatePct ??
                      0
                    ).toFixed(1)}%`
                  : 'N/A'}
              </div>
              <div className="text-[10.5px] text-[var(--text-2)] tabular-nums">
                {summary.settledPredictedAvgHitRatePct !== null &&
                summary.settledPredictedAvgHitRatePct !== undefined
                  ? 'Settled avg'
                  : 'All tracked avg'}
              </div>
            </div>

            <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] p-3">
              <div className="text-[10.5px] text-[var(--text-3)]">Pending &amp; void</div>
              <div className="font-display text-[18px] font-bold text-[var(--text)] tabular-nums mt-0.5">
                {summary.pendingSlips}
              </div>
              <div className="text-[10.5px] text-[var(--text-2)] tabular-nums">
                {summary.voidSlips} voided
              </div>
            </div>
          </div>

          <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/35 flex items-start gap-2 text-[11.5px] text-[var(--text)]">
            <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
            <span className="leading-[1.45]">{cleanDisplayText(summary.smallSampleCaveat)}</span>
          </div>

          {summary.bandRecords &&
            summary.bandRecords.filter((b) => !b.hiddenSmallSample && b.sampleSize >= 30).length >
              0 && (
              <div className="rounded-[14px] border border-[var(--line)] bg-[var(--surface-2)]/50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11.5px] font-bold text-[var(--text)]">
                    Band record
                  </span>
                  <span className="text-[10.5px] text-[var(--text-3)]">
                    Bands with 30+ settled slips
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {summary.bandRecords
                    .filter((b) => !b.hiddenSmallSample && b.sampleSize >= 30)
                    .map((b) => (
                      <div
                        key={b.bandId}
                        className="rounded-[10px] bg-[var(--surface)] border border-[var(--line)] p-2.5 space-y-1 text-[11px] tabular-nums"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[var(--text)]">
                            {cleanDisplayText(b.bandLabel)}
                          </span>
                          <span className="font-bold text-[var(--accent)]">
                            {b.hitRatePct !== null ? `${b.hitRatePct.toFixed(1)}%` : 'Pending'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-[var(--text-2)] flex items-center justify-between gap-2 flex-wrap">
                          <span>
                            Slips {b.slips} · Hits {b.hits}
                          </span>
                          <span>Sample {b.sampleSize} settled</span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

          {summary.realisedVsPredictedOverTime && summary.realisedVsPredictedOverTime.length > 0 && (
            <div className="rounded-[14px] border border-[var(--line)] bg-[var(--surface-2)]/50 p-3 space-y-2">
              <div className="text-[11.5px] font-bold text-[var(--text)]">
                Realised vs predicted over time
              </div>
              <div className="divide-y divide-[var(--line)] text-[11px] tabular-nums">
                {summary.realisedVsPredictedOverTime.slice(-10).map((pt) => (
                  <div
                    key={pt.date}
                    className="py-1.5 flex items-center justify-between gap-2 flex-wrap"
                  >
                    <span className="font-semibold text-[var(--text)]">
                      {pt.date.replace(/-/g, '/')} ({pt.settledSlips}/{pt.totalSlips} settled)
                    </span>
                    <div className="flex items-center gap-3 text-[var(--text-2)]">
                      <span>Pred {pt.predictedHitRatePct.toFixed(1)}%</span>
                      <span className="font-semibold text-[var(--accent)]">
                        Real{' '}
                        {pt.realisedHitRatePct !== null
                          ? `${pt.realisedHitRatePct.toFixed(1)}%`
                          : 'Pending'}
                      </span>
                      {pt.cumRealisedHitRatePct !== null && pt.cumPredictedHitRatePct !== null && (
                        <span className="text-[10.5px] text-[var(--text-3)]">
                          Cum {pt.cumRealisedHitRatePct.toFixed(1)}% vs{' '}
                          {pt.cumPredictedHitRatePct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {summary.records.length > 0 && (
            <div className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-[14px] overflow-hidden">
              {summary.records.slice(0, 15).map((row) => {
                const isExpanded = expandedSlipId === row.id;
                const sourceLabel = row.recordSource === 'built_slip' ? 'Built' : 'Daily';
                return (
                  <div key={row.id} className="bg-[var(--surface-2)]/40">
                    <button
                      type="button"
                      onClick={() => setExpandedSlipId(isExpanded ? null : row.id)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-2 flex-wrap">
                          <span className="tabular-nums">{row.recordDate.replace(/-/g, '/')}</span>
                          <span>·</span>
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--surface)] border border-[var(--line)] text-[var(--text-2)]">
                            {sourceLabel}
                          </span>
                          <span className="tabular-nums">
                            {row.style === 'daily_best'
                              ? 'Daily best'
                              : row.bandId === '1.50_to_1.55' || (row.targetOdds >= 1.50 && row.targetOdds <= 1.55)
                              ? '1.50 to 1.55 band'
                              : `Target ${row.targetOdds.toFixed(1)}`}
                          </span>
                          <span>·</span>
                          <span className="tabular-nums">
                            {row.legsCount}{' '}
                            {row.style === 'daily_best'
                              ? row.legsCount === 1
                                ? 'pick'
                                : 'picks'
                              : row.legsCount === 1
                              ? 'leg'
                              : 'legs'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text-2)] tabular-nums mt-0.5">
                          {row.style === 'daily_best' ? (
                            <>
                              Avg prob {(row.combinedProbability * 100).toFixed(1)}%
                              {row.status !== 'PENDING'
                                ? ` · Won ${row.legs.filter((l) => l.legStatus === 'WON').length}/${row.activeLegsCount}`
                                : ''}
                            </>
                          ) : (
                            <>
                              Quoted {row.combinedOdds.toFixed(2)}
                              {row.settledOdds !== null && row.voidedLegsCount > 0
                                ? ` · Settled ${row.settledOdds.toFixed(2)} (${row.voidedLegsCount} void leg)`
                                : ''}
                              {' · '}
                              Pred {(row.combinedProbability * 100).toFixed(1)}%
                              {typeof row.totalMarginCostPct === 'number'
                                ? ` · Margin ${row.totalMarginCostPct.toFixed(1)}%`
                                : ''}
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-[8px] text-[10.5px] font-bold border ${badgeClass(
                            row.status
                          )}`}
                        >
                          {row.status}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[var(--text-3)]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[var(--text-3)]" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-3.5 pb-3 pt-1 space-y-1.5 border-t border-[var(--line)] bg-[var(--bg)]/40">
                        {row.legs.map((leg, i) => (
                          <div
                            key={`${row.id}_${i}`}
                            className="flex items-start justify-between gap-2 text-[11.5px] py-1.5"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-medium text-[var(--text)] flex items-center gap-1.5 flex-wrap">
                                <span className="truncate">{cleanDisplayText(leg.matchLabel)}</span>
                                {leg.isAlternate && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] shrink-0">
                                    Builder pick
                                  </span>
                                )}
                                {leg.pickUpdated && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)] shrink-0">
                                    Pick updated
                                  </span>
                                )}
                                {leg.confidenceTier === 'LOW' && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] shrink-0">
                                    Low tier
                                  </span>
                                )}
                                {leg.isSpeculative && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] shrink-0">
                                    Speculative
                                  </span>
                                )}
                                {leg.passedBacktest === false && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] shrink-0">
                                    Unvalidated market
                                  </span>
                                )}
                                {leg.isExperimental && (
                                  <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] shrink-0">
                                    Experimental
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-[var(--text-2)]">
                                {leg.marketScope ? `${cleanDisplayText(leg.marketScope)} · ` : ''}
                                {cleanDisplayText(leg.selection)} ·{' '}
                                {leg.oddsSourceType === 'real_bookmaker' && leg.decimalOdds > 1.01
                                  ? `${leg.decimalOdds.toFixed(2)} (${cleanDisplayText(leg.bookmakerName)}) · `
                                  : 'Probability only · '}
                                {(leg.calibratedProbability * 100).toFixed(1)}%
                                {leg.probabilitySourceLabel
                                  ? ` (${cleanDisplayText(leg.probabilitySourceLabel)})`
                                  : ''}
                                {leg.settledScore
                                  ? leg.settledScore === 'Awaiting goal data'
                                    ? ' · Awaiting goal data'
                                    : ` · FT ${leg.settledScore}`
                                  : ''}
                              </div>
                              {leg.isAlternate && leg.alternateReason && (
                                <div className="text-[10px] text-[var(--medium)]">
                                  {cleanDisplayText(leg.alternateReason)}
                                </div>
                              )}
                              {leg.pickUpdated && leg.fixturesCurrentSelection && (
                                <div className="text-[10px] text-[var(--medium)]">
                                  Fixtures now shows {cleanDisplayText(leg.fixturesCurrentSelection)}
                                  {typeof leg.fixturesCurrentProb === 'number'
                                    ? ` (${(leg.fixturesCurrentProb * 100).toFixed(1)}%)`
                                    : ''}
                                </div>
                              )}
                              <Link
                                href={`/matches/${leg.matchId}`}
                                className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--accent)] hover:underline"
                              >
                                <span>See analysis</span>
                                <ArrowRight className="w-3 h-3" />
                              </Link>
                            </div>
                            <span className="text-[10.5px] font-bold text-[var(--text-2)] shrink-0">
                              {leg.legStatus}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="text-[12px] text-[var(--text-2)] py-2">
          Slip record will appear once the first built slip or pre kickoff snapshot is logged.
        </div>
      )}
    </section>
  );
}
