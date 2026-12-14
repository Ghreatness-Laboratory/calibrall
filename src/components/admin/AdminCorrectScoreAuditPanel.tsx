'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Grid3X3, RefreshCw, ShieldCheck } from 'lucide-react';
import type { CorrectScoreBackgroundAudit } from '@/lib/markets/correctScoreService';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

interface Props {
  initialAudit?: CorrectScoreBackgroundAudit | null;
}

function fmtSigned(n: number | null, dp = 4): string {
  if (n === null || !Number.isFinite(n)) return 'N/A';
  if (n < 0) return `\u2212${Math.abs(n).toFixed(dp)}`;
  if (n > 0) return `+${n.toFixed(dp)}`;
  return n.toFixed(dp);
}

function fmtCi(ci: [number, number] | null | undefined, dp = 4): string {
  if (!ci || ci.length < 2) return 'N/A';
  const f = (v: number) => (v < 0 ? `\u2212${Math.abs(v).toFixed(dp)}` : v.toFixed(dp));
  return `[${f(ci[0])}, ${f(ci[1])}]`;
}

export default function AdminCorrectScoreAuditPanel({ initialAudit = null }: Props) {
  const [audit, setAudit] = useState<CorrectScoreBackgroundAudit | null>(initialAudit);
  const [loading, setLoading] = useState<boolean>(!initialAudit);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await safeFetchJson<{ correctScoreAudit?: CorrectScoreBackgroundAudit }>(
        '/api/admin/model-audit',
        { cache: 'no-store' }
      );
      if (!res.ok || !res.data?.correctScoreAudit) {
        throw new Error(res.error || 'Failed to load Correct score calibration audit.');
      }
      setAudit(res.data.correctScoreAudit);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Correct score audit.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialAudit) {
      void loadAudit();
    }
  }, [initialAudit, loadAudit]);

  return (
    <section
      aria-label="Correct score background log loss and calibration audit"
      className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--text)] flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>Correct score matrix calibration (admin information only)</span>
          </h2>
          <p className="text-[12px] text-[var(--text-2)] mt-0.5">
            50 outcome score matrix log loss vs league empirical frequency baseline, plus low score and draw calibration. Does not gate any match on Markets.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAudit}
          disabled={loading}
          className="h-8 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)] text-[12px]">
          {error}
        </div>
      )}

      {loading && !audit ? (
        <div className="h-24 rounded-[10px] bg-[var(--surface-2)] border border-[var(--border)] animate-pulse" />
      ) : audit ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[12px]">
            <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1">
              <div className="text-[11px] font-semibold text-[var(--text-3)]">
                Log loss vs league empirical baseline
              </div>
              {audit.status === 'ready' &&
              audit.modelLogLoss !== null &&
              audit.leagueEmpiricalLogLoss !== null ? (
                <>
                  <div className="font-mono tabular-nums text-[var(--text)] font-semibold">
                    Model {audit.modelLogLoss.toFixed(4)} vs Empirical {audit.leagueEmpiricalLogLoss.toFixed(4)}
                  </div>
                  <div className="font-mono tabular-nums text-[var(--text-2)] text-[11.5px]">
                    Gain {fmtSigned(audit.logLossAdvantageVsBaseline, 4)} {fmtCi(audit.logLossAdvantageCi95, 4)} (N={audit.sampleSize.toLocaleString()}, {audit.leaguesEvaluated} leagues)
                  </div>
                </>
              ) : (
                <div className="text-[var(--text-2)]">
                  Insufficient history ({audit.sampleSize} out-of-sample matches)
                </div>
              )}
            </div>

            <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1 md:col-span-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-semibold text-[var(--text-3)] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Draw / low score correction gate (requires OOS 95% CI lower &gt; 0)</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-[6px] border text-[11px] font-semibold ${
                    audit.correctionEval.applied
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35'
                      : 'bg-[var(--surface)] text-[var(--text-2)] border-[var(--border)]'
                  }`}
                >
                  {audit.correctionEval.applied ? 'Applied' : 'Not applied'}
                </span>
              </div>
              <div className="text-[11.5px] text-[var(--text-2)]">
                {audit.correctionEval.reason}
              </div>
              {audit.correctionEval.holdoutSampleSize > 0 &&
                audit.correctionEval.baseMatrixLogLoss !== null &&
                audit.correctionEval.correctedMatrixLogLoss !== null && (
                  <div className="font-mono tabular-nums text-[11px] text-[var(--text-2)]">
                    Holdout N={audit.correctionEval.holdoutSampleSize.toLocaleString()} · Base {audit.correctionEval.baseMatrixLogLoss.toFixed(4)} vs Adjusted {audit.correctionEval.correctedMatrixLogLoss.toFixed(4)} · Multipliers 0-0:{audit.correctionEval.multipliers['0-0'].toFixed(3)} 1-1:{audit.correctionEval.multipliers['1-1'].toFixed(3)} 1-0:{audit.correctionEval.multipliers['1-0'].toFixed(3)} 0-1:{audit.correctionEval.multipliers['0-1'].toFixed(3)}
                  </div>
                )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)] mb-1.5">
              Low score &amp; draw calibration (predicted vs observed)
            </div>
            <table className="w-full text-left text-[12px] border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-3)]">
                  <th className="py-1.5 pr-3 font-medium">Outcome</th>
                  <th className="py-1.5 pr-3 font-medium">N</th>
                  <th className="py-1.5 pr-3 font-medium">Predicted</th>
                  <th className="py-1.5 pr-3 font-medium">Observed</th>
                  <th className="py-1.5 font-medium">Diff (pp)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {audit.lowScoreCalibration.map((cell) => (
                  <tr key={cell.key} className="text-[var(--text)]">
                    <td className="py-1.5 pr-3 font-medium">{cell.label}</td>
                    <td className="py-1.5 pr-3 font-mono tabular-nums">{cell.n.toLocaleString()}</td>
                    <td className="py-1.5 pr-3 font-mono tabular-nums">
                      {(cell.predictedMean * 100).toFixed(2)}%
                    </td>
                    <td className="py-1.5 pr-3 font-mono tabular-nums">
                      {(cell.observedRate * 100).toFixed(2)}%
                    </td>
                    <td className="py-1.5 font-mono tabular-nums text-[var(--text-2)]">
                      {fmtSigned(cell.diffPp, 2)}pp
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
