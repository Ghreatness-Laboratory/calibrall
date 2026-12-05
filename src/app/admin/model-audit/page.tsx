import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Activity, AlertTriangle, CheckCircle2, Layers, ShieldCheck } from 'lucide-react';
import { getServerAuthSession } from '@/lib/supabase/serverAuth';
import artifacts from '@/lib/prediction/stackerArtifacts.json';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';

export const dynamic = 'force-dynamic';

export default async function AdminModelAuditPage() {
  const session = await getServerAuthSession();
  if (!session || session.profile?.role !== 'admin') {
    redirect('/admin');
  }

  const shadow = await shadowLearningLoop.loadSummaryFromDb();

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-2)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to admin</span>
          </Link>
          <h1 className="text-[20px] font-bold text-[var(--text)]">Model miss audit and staged promotion</h1>
          <p className="text-[12.5px] text-[var(--text-2)]">
            {artifacts.source} ({artifacts.totalMatchesLoaded} matches, {artifacts.totalSamples} walk forward rows; closing odds excluded). Shadow store: {shadow.storageSource === 'supabase' ? 'Supabase' : 'in memory fallback'} ({shadow.estimatedMbPerMonth ?? 0.6} MB per month est., 120 day retention).
          </p>
        </div>
        <div className="px-3 py-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[12px] font-semibold text-[var(--accent)]">
          {shadow.liveFamiliesCount > 0
            ? `Staged live (${shadow.liveFamiliesCount} of ${shadow.families.length} families)`
            : `All ${shadow.families.length} families in shadow`}
        </div>
      </div>

      {/* Automatic Rollback Alerts */}
      {shadow.rollbackAlerts.length > 0 && (
        <section
          role="alert"
          className="p-4 rounded-[12px] border border-rose-500/40 bg-rose-500/10 space-y-2"
        >
          <div className="flex items-center gap-2 text-[14px] font-semibold text-rose-300">
            <AlertTriangle className="w-4 h-4 text-rose-400" />
            <span>Automatic rollback alerts ({shadow.rollbackAlerts.length})</span>
          </div>
          <ul className="space-y-1 text-[12.5px] text-[var(--text)]">
            {shadow.rollbackAlerts.map((a) => (
              <li key={a.family}>
                <span className="font-semibold">{a.label}:</span> {a.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Immediate Guardrails Shipped Without Wait */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]">
        <div className="flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-[var(--text)]">Immediate guardrails active now</div>
            <div className="text-[var(--text-2)]">{shadow.immediateGuardrails.summary}</div>
          </div>
        </div>
      </section>

      {/* Per-Market-Family Staged Promotion & Automatic Rollback Table */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
            <Activity className="w-4 h-4 text-[var(--accent)]" />
            <span>Per market family promotion status</span>
          </div>
          <span className="text-[11.5px] text-[var(--text-3)]">
            Promote: OOS 95% CI above 0 and 40 settled shadow picks. Rollback: rolling 50 Brier worse by more than 0.005.
          </span>
        </div>
        <table className="w-full text-left text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
              <th className="py-2 pr-3">Family</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Backtest gain (95% CI)</th>
              <th className="py-2 pr-3">Shadow settled</th>
              <th className="py-2 pr-3">v2.5 Brier</th>
              <th className="py-2 pr-3">Stacked Brier</th>
              <th className="py-2 pr-3">Rolling 50</th>
            </tr>
          </thead>
          <tbody>
            {shadow.families.map((fam) => {
              const badgeClass =
                fam.status === 'LIVE'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : fam.status === 'ROLLED_BACK'
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  : 'bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--border)]';
              return (
                <tr key={fam.family} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                  <td className="py-2 pr-3 font-medium">{fam.label}</td>
                  <td className="py-2 pr-3">
                    <span className={`inline-block px-2 py-0.5 rounded-[6px] border text-[11px] font-semibold ${badgeClass}`}>
                      {fam.statusLabel}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    <span className={fam.backtest.passesBacktestGate ? 'text-emerald-300' : 'text-amber-300'}>
                      {fam.backtest.brierGain >= 0 ? '+' : ''}
                      {fam.backtest.brierGain.toFixed(4)}
                    </span>{' '}
                    <span className="text-[11px] text-[var(--text-3)]">
                      [{fam.backtest.ciLo.toFixed(4)}, {fam.backtest.ciHi.toFixed(4)}]
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {fam.shadowSettledCount} / {fam.minShadowRequired}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {fam.shadowCurrentBrier !== null ? fam.shadowCurrentBrier.toFixed(4) : 'Pending'}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {fam.shadowNewBrier !== null ? fam.shadowNewBrier.toFixed(4) : 'Pending'}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-[11px] text-[var(--text-2)]">
                    {fam.status === 'SHADOW'
                      ? 'Starts when live'
                      : `${fam.rollingWindowCount}/${fam.rollingWindowSize} (${
                          fam.rollingBrierDegradation !== null
                            ? `${fam.rollingBrierDegradation > 0 ? '+' : ''}${fam.rollingBrierDegradation.toFixed(4)}`
                            : 'pending'
                        })`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Top 10 Worst-Calibrated Segments */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
          <AlertTriangle className="w-4 h-4 text-amber-400" />
          <span>Top 10 worst calibrated historical segments (N at least 40)</span>
        </div>
        <table className="w-full text-left text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
              <th className="py-2 pr-3">Market</th>
              <th className="py-2 pr-3">League</th>
              <th className="py-2 pr-3">Band</th>
              <th className="py-2 pr-3">N</th>
              <th className="py-2 pr-3">Predicted</th>
              <th className="py-2 pr-3">Actual</th>
              <th className="py-2 pr-3">Gap</th>
            </tr>
          </thead>
          <tbody>
            {artifacts.worstSegments.map((w, idx) => (
              <tr key={idx} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                <td className="py-1.5 pr-3 font-medium">{w.market.replace(/_/g, ' ')}</td>
                <td className="py-1.5 pr-3">{w.league}</td>
                <td className="py-1.5 pr-3">{w.band.replace(/[_-]/g, ' ')}</td>
                <td className="py-1.5 pr-3">{w.n}</td>
                <td className="py-1.5 pr-3">{(w.predicted * 100).toFixed(1)}%</td>
                <td className="py-1.5 pr-3">{(w.actual * 100).toFixed(1)}%</td>
                <td className={`py-1.5 pr-3 font-semibold ${w.gap > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {w.gap > 0 ? '+' : ''}{(w.gap * 100).toFixed(1)}pp
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Feature Ablation */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
          <CheckCircle2 className="w-4 h-4 text-[var(--accent)]" />
          <span>Feature ablation (bootstrap 95% CI on Brier gain)</span>
        </div>
        <table className="w-full text-left text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
              <th className="py-2 pr-3">Feature</th>
              <th className="py-2 pr-3">N</th>
              <th className="py-2 pr-3">Brier gain</th>
              <th className="py-2 pr-3">95% CI</th>
              <th className="py-2 pr-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {artifacts.ablationResults.map((a) => (
              <tr key={a.feature} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                <td className="py-1.5 pr-3 font-medium capitalize">{a.feature}</td>
                <td className="py-1.5 pr-3">{a.n}</td>
                <td className="py-1.5 pr-3">{a.brierGain >= 0 ? '+' : ''}{a.brierGain.toFixed(5)}</td>
                <td className="py-1.5 pr-3">[{a.ciLo.toFixed(5)}, {a.ciHi.toFixed(5)}]</td>
                <td className="py-1.5 pr-3 font-semibold">{a.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Four-Way Out-of-Sample Comparison */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
          <Layers className="w-4 h-4 text-[var(--accent)]" />
          <span>Four way out of sample Brier comparison (current vs stacker vs market)</span>
        </div>
        <table className="w-full text-left text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
              <th className="py-2 pr-3">Market</th>
              <th className="py-2 pr-3">N</th>
              <th className="py-2 pr-3">Current</th>
              <th className="py-2 pr-3">Stack no mkt</th>
              <th className="py-2 pr-3">Stack + mkt</th>
              <th className="py-2 pr-3">Market only</th>
            </tr>
          </thead>
          <tbody>
            {artifacts.comparison.map((c) => (
              <tr key={c.market} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                <td className="py-1.5 pr-3 font-medium">{c.market.replace(/_/g, ' ')}</td>
                <td className="py-1.5 pr-3">{c.n}</td>
                <td className="py-1.5 pr-3">{c.current.brier.toFixed(4)}</td>
                <td className="py-1.5 pr-3">{c.stackNoMkt.brier.toFixed(4)}</td>
                <td className="py-1.5 pr-3">{c.stackWithMkt ? c.stackWithMkt.brier.toFixed(4) : 'vs base only'}</td>
                <td className="py-1.5 pr-3">{c.marketOnly ? c.marketOnly.brier.toFixed(4) : 'no CSV odds'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
