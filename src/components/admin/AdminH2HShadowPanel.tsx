'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { GitCompareArrows, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

interface MarketMetric {
  market: string;
  family: string;
  samples: number;
  matchesWithMinH2H: number;
  baselineBrier: number;
  h2hBrier: number;
  brierImprovement: number;
  brierCi95Lower: number;
  brierCi95Upper: number;
  baselineLogLoss: number;
  h2hLogLoss: number;
  baselineEce: number;
  h2hEce: number;
  promoted: boolean;
  promotionReason: string;
}

interface LeagueRow {
  competitionCode: string;
  leagueGroup: string;
  heldOutMatches: number;
  promotedMarkets: string[];
  keptBaselineMarkets: string[];
  markets: Record<string, MarketMetric>;
  activeMode: 'baseline' | 'h2h';
  updatedAt: string | null;
  updatedBy: string | null;
}

interface ShadowPreviewRow {
  fixtureId: string;
  competitionCode: string;
  matchTitle: string;
  kickoffTime: string;
  meetingsCount: number;
  baselinePick: string | null;
  baselineProb: number | null;
  h2hShadowPick: string | null;
  h2hShadowProb: number | null;
  changedByH2H: boolean;
  conflictDetected: boolean;
  conflictReason?: string;
}

interface ForwardComparisonSummary {
  settledCount: number;
  pendingCount: number;
  cardsSettledCount: number;
  changedHeadlineSettledCount: number;
  baselineBrier: number | null;
  h2hBrier: number | null;
  brierDelta: number | null;
  baselineLogLoss: number | null;
  h2hLogLoss: number | null;
  logLossDelta: number | null;
  baselineHitRate: number | null;
  h2hHitRate: number | null;
  cardsBaselineBrier: number | null;
  cardsH2HBrier: number | null;
  cardsBaselineLogLoss: number | null;
  cardsH2HLogLoss: number | null;
  lastSettledAt: string | null;
}

export default function AdminH2HShadowPanel() {
  const [loading, setLoading] = useState(true);
  const [savingLeague, setSavingLeague] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [overall, setOverall] = useState<Record<string, MarketMetric>>({});
  const [leagues, setLeagues] = useState<LeagueRow[]>([]);
  const [shadowPreview, setShadowPreview] = useState<ShadowPreviewRow[]>([]);
  const [forwardComparison, setForwardComparison] = useState<ForwardComparisonSummary | null>(null);
  const [showOnlyChanged, setShowOnlyChanged] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await safeFetchJson<any>('/api/admin/h2h-models', { cache: 'no-store' });
      if (!res.ok || !res.data) throw new Error(res.error || 'Failed to load H2H configuration.');
      const json = res.data;
      setOverall(json.overallMarketSummary || {});
      setLeagues(Array.isArray(json.leagues) ? json.leagues : []);
      setShadowPreview(Array.isArray(json.shadowPreview) ? json.shadowPreview : []);
      setForwardComparison(json.forwardComparison || null);
    } catch (err: any) {
      setNotice({ type: 'err', text: cleanDisplayText(err?.message || 'Unable to load H2H model metrics.') });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleLeague = async (competitionCode: string, nextMode: 'baseline' | 'h2h') => {
    setSavingLeague(competitionCode);
    setNotice(null);
    try {
      const res = await safeFetchJson<any>('/api/admin/h2h-models', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ competitionCode, mode: nextMode }),
      });
      if (!res.ok || !res.data) throw new Error(res.error || 'Failed to switch model mode.');
      const json = res.data;
      setLeagues(prev =>
        prev.map(l =>
          l.competitionCode === competitionCode
            ? { ...l, activeMode: nextMode, updatedAt: json.updatedAt || l.updatedAt }
            : l
        )
      );
      setNotice({
        type: 'ok',
        text: cleanDisplayText(
          `${competitionCode} active model switched to ${nextMode === 'h2h' ? 'H2H weighted' : 'Baseline'} mode.`
        ),
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: cleanDisplayText(err?.message || 'Switch failed.') });
    } finally {
      setSavingLeague(null);
    }
  };

  const overallRows = Object.values(overall);
  const changedCount = shadowPreview.filter(r => r.changedByH2H).length;
  const visibleShadow = showOnlyChanged ? shadowPreview.filter(r => r.changedByH2H) : shadowPreview.slice(0, 15);

  return (
    <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--text)] flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4 text-[var(--accent)]" />
            <span>Head to head model shadow deployment</span>
          </h2>
          <p className="text-[12px] text-[var(--text-2)] mt-0.5">
            Compare held out Baseline vs H2H metrics and control manual per league activation. All leagues default to Baseline without auto switching.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="h-8 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {notice && (
        <div
          className={`p-2.5 rounded-[8px] text-[12px] flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30'
              : 'bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/30'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {forwardComparison && (
        <div className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">
              Forward settled comparison (Baseline vs H2H adjusted)
            </div>
            <div className="text-[11px] text-[var(--text-2)] tabular-nums">
              Settled: {forwardComparison.settledCount} · Pending: {forwardComparison.pendingCount}
              {forwardComparison.cardsSettledCount > 0
                ? ` · Cards settled: ${forwardComparison.cardsSettledCount}`
                : ''}
            </div>
          </div>

          {forwardComparison.settledCount > 0 &&
          forwardComparison.baselineBrier !== null &&
          forwardComparison.h2hBrier !== null &&
          forwardComparison.baselineLogLoss !== null &&
          forwardComparison.h2hLogLoss !== null ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[12px]">
              <div className="p-2.5 rounded-[8px] bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-3)]">Baseline Brier</div>
                <div className="text-[14px] font-semibold text-[var(--text)] tabular-nums mt-0.5">
                  {forwardComparison.baselineBrier.toFixed(5)}
                </div>
              </div>
              <div className="p-2.5 rounded-[8px] bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-3)]">H2H adjusted Brier</div>
                <div className="text-[14px] font-semibold text-[var(--text)] tabular-nums mt-0.5">
                  {forwardComparison.h2hBrier.toFixed(5)}{' '}
                  {forwardComparison.brierDelta !== null && (
                    <span
                      className={`text-[11px] font-medium ${
                        forwardComparison.brierDelta > 0
                          ? 'text-[var(--accent)]'
                          : forwardComparison.brierDelta < 0
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text-3)]'
                      }`}
                    >
                      ({forwardComparison.brierDelta >= 0 ? '+' : '\u2212'}
                      {Math.abs(forwardComparison.brierDelta).toFixed(5)})
                    </span>
                  )}
                </div>
              </div>
              <div className="p-2.5 rounded-[8px] bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-3)]">Baseline log loss</div>
                <div className="text-[14px] font-semibold text-[var(--text)] tabular-nums mt-0.5">
                  {forwardComparison.baselineLogLoss.toFixed(5)}
                </div>
              </div>
              <div className="p-2.5 rounded-[8px] bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[11px] text-[var(--text-3)]">H2H adjusted log loss</div>
                <div className="text-[14px] font-semibold text-[var(--text)] tabular-nums mt-0.5">
                  {forwardComparison.h2hLogLoss.toFixed(5)}{' '}
                  {forwardComparison.logLossDelta !== null && (
                    <span
                      className={`text-[11px] font-medium ${
                        forwardComparison.logLossDelta > 0
                          ? 'text-[var(--accent)]'
                          : forwardComparison.logLossDelta < 0
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text-3)]'
                      }`}
                    >
                      ({forwardComparison.logLossDelta >= 0 ? '+' : '\u2212'}
                      {Math.abs(forwardComparison.logLossDelta).toFixed(5)})
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-[var(--text-2)]">
              {cleanDisplayText(
                `No settled forward football picks recorded yet (${forwardComparison.pendingCount} pending). Brier and log loss scores populate automatically as tracked games settle.`
              )}
            </p>
          )}
        </div>
      )}

      {overallRows.length > 0 && (
        <div className="overflow-x-auto">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)] mb-1.5">
            Walk forward held out benchmark by market
          </div>
          <table className="w-full text-[12px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-3)]">
                <th className="py-1.5 pr-3 font-medium">Market</th>
                <th className="py-1.5 pr-3 font-medium">Held out N</th>
                <th className="py-1.5 pr-3 font-medium">Baseline Brier</th>
                <th className="py-1.5 pr-3 font-medium">H2H Brier</th>
                <th className="py-1.5 pr-3 font-medium">95% CI delta</th>
                <th className="py-1.5 pr-3 font-medium">ECE change</th>
                <th className="py-1.5 font-medium">Gate result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {overallRows.map(m => (
                <tr key={m.market} className="text-[var(--text)]">
                  <td className="py-1.5 pr-3 font-medium">{cleanDisplayText(m.market)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{m.samples.toLocaleString()}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{m.baselineBrier.toFixed(5)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{m.h2hBrier.toFixed(5)}</td>
                  <td className="py-1.5 pr-3 tabular-nums text-[var(--text-2)]">
                    [{m.brierCi95Lower.toFixed(5)}, {m.brierCi95Upper.toFixed(5)}]
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums text-[var(--text-2)]">
                    {m.baselineEce.toFixed(4)} to {m.h2hEce.toFixed(4)}
                  </td>
                  <td className="py-1.5">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-[6px] text-[11px] font-medium ${
                        m.promoted
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'bg-[var(--surface-2)] text-[var(--text-3)]'
                      }`}
                    >
                      {m.promoted ? 'Promoted' : 'Kept baseline'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {leagues.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">
            Per league model switch ({leagues.filter(l => l.activeMode === 'h2h').length} active in H2H mode)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
            {leagues.map(l => {
              const isH2H = l.activeMode === 'h2h';
              const busy = savingLeague === l.competitionCode;
              return (
                <div
                  key={l.competitionCode}
                  className="p-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-1.5">
                      <span>{cleanDisplayText(l.competitionCode)}</span>
                      <span className="text-[10.5px] font-normal text-[var(--text-3)]">
                        {l.heldOutMatches} held out
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-2)] truncate">
                      {l.promotedMarkets.length > 0
                        ? cleanDisplayText(`Promoted: ${l.promotedMarkets.join(', ')}`)
                        : 'All markets kept on baseline'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleLeague(l.competitionCode, 'baseline')}
                      className={`h-7 px-2 rounded-[6px] text-[11px] font-medium border transition-colors ${
                        !isH2H
                          ? 'bg-[var(--surface)] border-[var(--accent)] text-[var(--text)] font-semibold'
                          : 'bg-transparent border-[var(--border)] text-[var(--text-3)]'
                      }`}
                    >
                      Baseline
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleLeague(l.competitionCode, 'h2h')}
                      className={`h-7 px-2 rounded-[6px] text-[11px] font-medium border transition-colors ${
                        isH2H
                          ? 'bg-[var(--accent-fill)] border-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                          : 'bg-transparent border-[var(--border)] text-[var(--text-3)]'
                      }`}
                    >
                      H2H
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {shadowPreview.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[var(--border)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">
              Upcoming slate shadow comparison ({changedCount} of {shadowPreview.length} fixtures changed under H2H)
            </div>
            <label className="text-[11.5px] text-[var(--text-2)] flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showOnlyChanged}
                onChange={e => setShowOnlyChanged(e.target.checked)}
              />
              <span>Show only changed picks</span>
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11.5px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-3)]">
                  <th className="py-1.5 pr-2 font-medium">Match</th>
                  <th className="py-1.5 pr-2 font-medium">n</th>
                  <th className="py-1.5 pr-2 font-medium">Baseline pick</th>
                  <th className="py-1.5 pr-2 font-medium">Shadow H2H pick</th>
                  <th className="py-1.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {visibleShadow.map(r => (
                  <tr key={r.fixtureId} className="text-[var(--text)]">
                    <td className="py-1.5 pr-2 font-medium">{cleanDisplayText(r.matchTitle)}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{r.meetingsCount}</td>
                    <td className="py-1.5 pr-2 text-[var(--text-2)]">
                      {r.baselinePick
                        ? `${cleanDisplayText(r.baselinePick)} (${((r.baselineProb ?? 0) * 100).toFixed(1)}%)`
                        : 'No recommendation'}
                    </td>
                    <td className="py-1.5 pr-2">
                      {r.h2hShadowPick
                        ? `${cleanDisplayText(r.h2hShadowPick)} (${((r.h2hShadowProb ?? 0) * 100).toFixed(1)}%)`
                        : 'No recommendation'}
                    </td>
                    <td className="py-1.5">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-medium ${
                          r.changedByH2H
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : r.conflictDetected
                            ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                            : 'bg-[var(--surface-2)] text-[var(--text-3)]'
                        }`}
                      >
                        {r.changedByH2H ? 'Headline changed' : r.conflictDetected ? 'H2H conflict' : 'Unchanged'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
