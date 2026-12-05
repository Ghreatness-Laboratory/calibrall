import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Activity, AlertTriangle, CheckCircle2, Layers } from 'lucide-react';
import { getServerAuthSession } from '@/lib/supabase/serverAuth';
import artifacts from '@/lib/prediction/stackerArtifacts.json';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';

export const dynamic = 'force-dynamic';

export default async function AdminModelAuditPage() {
  const session = await getServerAuthSession();
  if (!session || session.profile?.role !== 'admin') {
    redirect('/admin');
  }

  const shadow = shadowLearningLoop.getSummary();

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
          <h1 className="text-[20px] font-bold text-[var(--text)]">Model miss audit and shadow comparison</h1>
          <p className="text-[12.5px] text-[var(--text-2)]">
            {artifacts.source} ({artifacts.totalMatchesLoaded} matches, {artifacts.totalSamples} walk forward rows; closing odds excluded).
          </p>
        </div>
        <div className="px-3 py-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[12px] font-semibold text-[var(--accent)]">
          Mode: {shadow.mode === 'READY_FOR_PROMOTION' ? 'Ready for promotion' : 'Shadow mode active'}
        </div>
      </div>

      {/* Shadow vs Current Forward Comparison */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
          <Activity className="w-4 h-4 text-[var(--accent)]" />
          <span>Shadow vs current engine (live forward record)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
          <div className="p-3 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[var(--text-2)]">Settled paired fixtures</div>
            <div className="text-[18px] font-bold text-[var(--text)]">{shadow.settledPairs}</div>
            <div className="text-[11px] text-[var(--text-3)]">{shadow.totalFixturesLogged} logged in shadow</div>
          </div>
          <div className="p-3 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[var(--text-2)]">Current engine Brier / Hit rate</div>
            <div className="text-[18px] font-bold text-[var(--text)]">
              {shadow.currentEngine.brier !== null ? shadow.currentEngine.brier.toFixed(4) : 'Pending'}
            </div>
            <div className="text-[11px] text-[var(--text-3)]">
              Hit rate: {shadow.currentEngine.hitRate !== null ? `${(shadow.currentEngine.hitRate * 100).toFixed(1)}%` : 'Awaiting settlements'}
            </div>
          </div>
          <div className="p-3 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[var(--text-2)]">Shadow stacked engine Brier</div>
            <div className="text-[18px] font-bold text-[var(--text)]">
              {shadow.shadowEngine.brier !== null ? shadow.shadowEngine.brier.toFixed(4) : 'Pending'}
            </div>
            <div className="text-[11px] text-[var(--text-3)]">
              Abstains: {shadow.shadowEngine.abstains} (requires 100 settled pairs to promote)
            </div>
          </div>
        </div>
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
              <th className="py-2 pr-3">3pp edge ROI</th>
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
                <td className="py-1.5 pr-3">
                  {c.edge3ppRoiPct !== null ? `${c.edge3ppRoiPct.toFixed(1)}% (n=${c.edge3ppBets})` : 'n/a'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
