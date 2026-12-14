import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Activity, AlertTriangle, CheckCircle2, Layers, ShieldCheck } from 'lucide-react';
import { getServerAuthSession } from '@/lib/supabase/serverAuth';
import artifacts from '@/lib/prediction/stackerArtifacts.json';
import shadowFavRecalibration from '@/lib/prediction/shadowFavRecalibration.json';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';
import {
  BOTH_TEAMS_CARDS_LABEL,
  BOTH_TEAMS_CARDS_PLAIN_ENGLISH,
  getBothTeamsCardsArtifact,
  isBothTeamsCardsPromoted,
} from '@/lib/prediction/bothTeamsCards';
import { computeCorrectScoreBackgroundAudit } from '@/lib/markets/correctScoreService';
import AdminCorrectScoreAuditPanel from '@/components/admin/AdminCorrectScoreAuditPanel';

export const dynamic = 'force-dynamic';

function fmtUnsigned(n: number, dp = 4): string {
  if (!Number.isFinite(n)) return 'N/A';
  return n < 0 ? `\u2212${Math.abs(n).toFixed(dp)}` : n.toFixed(dp);
}

function fmtSigned(n: number, dp = 4): string {
  if (!Number.isFinite(n)) return 'N/A';
  if (n < 0) return `\u2212${Math.abs(n).toFixed(dp)}`;
  if (n > 0) return `+${n.toFixed(dp)}`;
  return n.toFixed(dp);
}

function fmtCi(ci: number[] | null | undefined, dp = 4): string {
  if (!ci || ci.length < 2) return 'N/A';
  return `[${fmtUnsigned(ci[0], dp)}, ${fmtUnsigned(ci[1], dp)}]`;
}

function fmtUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'None';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).replace(/[-_]/g, '/');
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm} UTC`;
}

function cleanBandLabel(raw: string): string {
  return raw.replace(/(\d)-(\d)/g, '$1 to $2').replace(/[_-]/g, ' ');
}

export default async function AdminModelAuditPage() {
  const session = await getServerAuthSession();
  if (!session || session.profile?.role !== 'admin') {
    redirect('/admin');
  }

  const [shadow, correctScoreAudit] = await Promise.all([
    shadowLearningLoop.loadSummaryFromDb(),
    computeCorrectScoreBackgroundAudit(),
  ]);
  const storageLabel =
    shadow.storageSource === 'supabase'
      ? 'Supabase'
      : shadow.storageSource === 'sqlite'
      ? 'Local SQLite'
      : 'in memory fallback';

  const noMktEval = shadowFavRecalibration.walkForwardEval.noMarketFull2326;
  const withMktEval = shadowFavRecalibration.walkForwardEval.withMarketHoldout55;
  const withMktByKey = new Map(
    withMktEval.worstSegments.map((s) => [`${s.market}|${s.league}|${s.band}`, s])
  );
  const btcArtifact = getBothTeamsCardsArtifact();
  const btcPromoted = isBothTeamsCardsPromoted();
  const btcPerLeague = Object.values(btcArtifact.perLeague).sort((a, b) =>
    a.league.localeCompare(b.league)
  );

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
            {artifacts.source.replace(/[-_]/g, ' ')} ({artifacts.totalMatchesLoaded} matches, {artifacts.totalSamples} walk forward rows; closing odds excluded). Shadow store: {storageLabel} ({shadow.totalRowsStored} rows, oldest {fmtUtcTimestamp(shadow.oldestTimestamp)}, newest {fmtUtcTimestamp(shadow.newestTimestamp)}).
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
                <span className="font-semibold">{a.label}:</span> {a.message.replace(/[-_]/g, ' ')}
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

      {/* Per-Market-Family Shadow Recording, Stored/Settled Counts & Promotion Status */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
            <Activity className="w-4 h-4 text-[var(--accent)]" />
            <span>Shadow recording and market family status</span>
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
              <th className="py-2 pr-3">Shadow stored</th>
              <th className="py-2 pr-3">Shadow settled</th>
              <th className="py-2 pr-3">Oldest</th>
              <th className="py-2 pr-3">Newest</th>
              <th className="py-2 pr-3">Backtest gain (95% CI)</th>
              <th className="py-2 pr-3">v2.5 Brier</th>
              <th className="py-2 pr-3">Stacked Brier</th>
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
                  <td className="py-2 pr-3 font-mono tabular-nums">{fam.shadowStoredCount}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {fam.shadowSettledTotalCount} ({fam.shadowSettledCount} / {fam.minShadowRequired} paired)
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-[11px] text-[var(--text-2)]">
                    {fmtUtcTimestamp(fam.oldestTimestamp)}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums text-[11px] text-[var(--text-2)]">
                    {fmtUtcTimestamp(fam.newestTimestamp)}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    <span className={fam.backtest.passesBacktestGate ? 'text-emerald-300' : 'text-amber-300'}>
                      {fmtSigned(fam.backtest.brierGain, 4)}
                    </span>{' '}
                    <span className="text-[11px] text-[var(--text-3)]">
                      {fmtCi([fam.backtest.ciLo, fam.backtest.ciHi], 4)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {fam.shadowCurrentBrier !== null ? fmtUnsigned(fam.shadowCurrentBrier, 4) : 'Pending'}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {fam.shadowNewBrier !== null ? fmtUnsigned(fam.shadowNewBrier, 4) : 'Pending'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Check 2: Walk-Forward Favourite & Underdog Recalibration (Shadow Only) */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 overflow-x-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            <span>Walk forward favourite recalibration (1X2 and Double Chance, shadow only)</span>
          </div>
          <span className="text-[11.5px] text-[var(--text-3)]">
            L2 regularised Platt per band and league group (pooled fallback when N below {shadowFavRecalibration.minGroupN}). Not promoted live.
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
          <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)]">
            <div className="font-semibold text-[var(--text)]">No market overall (N={noMktEval.overall.n})</div>
            <div className="font-mono tabular-nums text-[var(--text-2)] mt-1">
              {fmtUnsigned(noMktEval.overall.brierBefore)} {fmtCi(noMktEval.overall.brierBeforeCI)} to {fmtUnsigned(noMktEval.overall.brierAfter)} {fmtCi(noMktEval.overall.brierAfterCI)} (gain {fmtSigned(noMktEval.overall.brierGain)} {fmtCi(noMktEval.overall.brierGainCI)})
            </div>
          </div>
          <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)]">
            <div className="font-semibold text-[var(--text)]">With market strict 55% holdout (N={withMktEval.overall.n})</div>
            <div className="font-mono tabular-nums text-[var(--text-2)] mt-1">
              {fmtUnsigned(withMktEval.overall.brierBefore)} {fmtCi(withMktEval.overall.brierBeforeCI)} to {fmtUnsigned(withMktEval.overall.brierAfter)} {fmtCi(withMktEval.overall.brierAfterCI)} (gain {fmtSigned(withMktEval.overall.brierGain)} {fmtCi(withMktEval.overall.brierGainCI)})
            </div>
          </div>
        </div>
        <table className="w-full text-left text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
              <th className="py-2 pr-3">Market</th>
              <th className="py-2 pr-3">League</th>
              <th className="py-2 pr-3">Band</th>
              <th className="py-2 pr-3">No mkt N</th>
              <th className="py-2 pr-3">No mkt Brier before to after (gain 95% CI)</th>
              <th className="py-2 pr-3">With mkt Brier before to after (gain 95% CI)</th>
            </tr>
          </thead>
          <tbody>
            {noMktEval.worstSegments.map((seg, idx) => {
              const wm = withMktByKey.get(`${seg.market}|${seg.league}|${seg.band}`);
              return (
                <tr key={idx} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                  <td className="py-1.5 pr-3 font-medium">{seg.market.replace(/_/g, ' ')}</td>
                  <td className="py-1.5 pr-3">{seg.league}</td>
                  <td className="py-1.5 pr-3">{cleanBandLabel(seg.band)}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{seg.n}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums text-[11.5px]">
                    {seg.inScope && seg.brierBefore !== null && seg.brierAfter !== null
                      ? `${fmtUnsigned(seg.brierBefore)} to ${fmtUnsigned(seg.brierAfter)} (gain ${fmtSigned(seg.brierGain ?? 0)} ${fmtCi(seg.brierGainCI)})`
                      : 'Outside 1X2 and DC scope'}
                  </td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums text-[11.5px]">
                    {wm && wm.inScope && wm.brierBefore !== null && wm.brierAfter !== null
                      ? `${fmtUnsigned(wm.brierBefore)} to ${fmtUnsigned(wm.brierAfter)} (N=${wm.n}, ${fmtCi(wm.brierGainCI)})`
                      : 'Outside 1X2 and DC scope'}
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
                <td className="py-1.5 pr-3">{cleanBandLabel(w.band)}</td>
                <td className="py-1.5 pr-3">{w.n}</td>
                <td className="py-1.5 pr-3">{(w.predicted * 100).toFixed(1)}%</td>
                <td className="py-1.5 pr-3">{(w.actual * 100).toFixed(1)}%</td>
                <td className={`py-1.5 pr-3 font-semibold ${w.gap > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {fmtSigned(w.gap * 100, 1)}pp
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
                <td className="py-1.5 pr-3 font-medium capitalize">{a.feature.replace(/[-_]/g, ' ')}</td>
                <td className="py-1.5 pr-3">{a.n}</td>
                <td className="py-1.5 pr-3">{fmtSigned(a.brierGain, 5)}</td>
                <td className="py-1.5 pr-3">{fmtCi([a.ciLo, a.ciHi], 5)}</td>
                <td className="py-1.5 pr-3 font-semibold">{a.status.replace(/[-_]/g, ' ')}</td>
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
                <td className="py-1.5 pr-3">{fmtUnsigned(c.current.brier, 4)}</td>
                <td className="py-1.5 pr-3">{fmtUnsigned(c.stackNoMkt.brier, 4)}</td>
                <td className="py-1.5 pr-3">{c.stackWithMkt ? fmtUnsigned(c.stackWithMkt.brier, 4) : 'vs base only'}</td>
                <td className="py-1.5 pr-3">{c.marketOnly ? fmtUnsigned(c.marketOnly.brier, 4) : 'no CSV odds'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Shadow Market Audit: Both teams to receive a card */}
      <section className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-4 overflow-x-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              <span>{BOTH_TEAMS_CARDS_LABEL} ({btcPromoted ? 'Live' : 'Shadow only'})</span>
            </div>
            <p className="text-[12px] text-[var(--text-2)] mt-0.5">
              {BOTH_TEAMS_CARDS_PLAIN_ENGLISH} Valid card matches: {btcArtifact.dataAudit.validCardMatches.toLocaleString()} ({btcArtifact.dataAudit.voidedMissingCardData} voided for missing card data and excluded from all records).
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[11.5px] font-semibold text-[var(--text-2)]">
            {btcPromoted ? 'Promoted live' : 'Shadow mode (admin only until 40 settled picks)'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
          <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1">
            <div className="font-semibold text-[var(--text)]">
              OOS overall vs base rate (N={btcArtifact.oosOverall.correlationPlusPlatt.n.toLocaleString()})
            </div>
            <div className="font-mono tabular-nums text-[var(--text-2)]">
              Brier {fmtUnsigned(btcArtifact.oosOverall.correlationPlusPlatt.modelBrier, 4)} vs {fmtUnsigned(btcArtifact.oosOverall.correlationPlusPlatt.baseBrier, 4)} (BSS {fmtSigned(btcArtifact.oosOverall.correlationPlusPlatt.bss, 4)} {fmtCi([btcArtifact.oosOverall.correlationPlusPlatt.bssCiLo, btcArtifact.oosOverall.correlationPlusPlatt.bssCiHi], 4)})
            </div>
            <div className="font-mono tabular-nums text-[var(--text-2)]">
              Log loss {fmtUnsigned(btcArtifact.oosOverall.correlationPlusPlatt.modelLogLoss, 4)} vs {fmtUnsigned(btcArtifact.oosOverall.correlationPlusPlatt.baseLogLoss, 4)} (gain {fmtSigned(btcArtifact.oosOverall.correlationPlusPlatt.llGain, 4)} {fmtCi([btcArtifact.oosOverall.correlationPlusPlatt.llGainCiLo, btcArtifact.oosOverall.correlationPlusPlatt.llGainCiHi], 4)})
            </div>
          </div>
          <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1">
            <div className="font-semibold text-[var(--text)]">
              Yes gate (+{(btcArtifact.selectedGates.yes.minLiftOverBaseRate * 100).toFixed(1)}pp lift, N={btcArtifact.selectedGates.yes.oosN.toLocaleString()})
            </div>
            <div className="font-mono tabular-nums text-emerald-300">
              PASS · Hit {(btcArtifact.selectedGates.yes.oosHitRate * 100).toFixed(1)}% vs {(btcArtifact.selectedGates.yes.oosBaseRate * 100).toFixed(1)}% base
            </div>
            <div className="font-mono tabular-nums text-[var(--text-2)]">
              BSS {fmtSigned(btcArtifact.selectedGates.yes.oosBss, 4)} {fmtCi(btcArtifact.selectedGates.yes.oosBssCi95, 4)} · LL gain {fmtSigned(btcArtifact.selectedGates.yes.oosLlGain, 4)}
            </div>
          </div>
          <div className="p-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1">
            <div className="font-semibold text-[var(--text)]">
              No gate and fitted parameters
            </div>
            <div className="font-mono tabular-nums text-amber-300">
              ABSTAIN · No side N={btcArtifact.selectedGates.no.oosN ?? 0} (95% CI crosses 0)
            </div>
            <div className="font-mono tabular-nums text-[var(--text-2)]">
              Ref adj: {btcArtifact.modelParams.useRefereeAdjustment ? 'On' : 'Off'} · c0={btcArtifact.modelParams.correlationC0} · Platt ({btcArtifact.modelParams.plattA.toFixed(3)}, {btcArtifact.modelParams.plattB.toFixed(3)})
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[12.5px] font-semibold text-[var(--text)]">OOS reliability table by probability band</div>
          <table className="w-full text-left text-[12px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
                <th className="py-1.5 pr-3">Probability band</th>
                <th className="py-1.5 pr-3">N</th>
                <th className="py-1.5 pr-3">Predicted</th>
                <th className="py-1.5 pr-3">Actual</th>
                <th className="py-1.5 pr-3">Gap</th>
              </tr>
            </thead>
            <tbody>
              {btcArtifact.reliabilityTable.map((band) => (
                <tr key={band.band} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                  <td className="py-1.5 pr-3 font-medium">{band.band}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{band.n.toLocaleString()}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{(band.meanPredicted * 100).toFixed(2)}%</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{(band.actualRate * 100).toFixed(2)}%</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{fmtSigned(band.calibrationGap * 100, 2)}pp</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-1.5">
          <div className="text-[12.5px] font-semibold text-[var(--text)]">Per league base rate and OOS walk forward skill ({btcPerLeague.length} leagues)</div>
          <table className="w-full text-left text-[12px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-2)]">
                <th className="py-1.5 pr-3">League</th>
                <th className="py-1.5 pr-3">Valid N (Void)</th>
                <th className="py-1.5 pr-3">Base rate</th>
                <th className="py-1.5 pr-3">Avg cards</th>
                <th className="py-1.5 pr-3">OOS N</th>
                <th className="py-1.5 pr-3">OOS Brier (vs base)</th>
                <th className="py-1.5 pr-3">OOS BSS (95% CI)</th>
              </tr>
            </thead>
            <tbody>
              {btcPerLeague.map((lg) => (
                <tr key={lg.league} className="border-b border-[var(--border)]/50 text-[var(--text)]">
                  <td className="py-1.5 pr-3 font-medium">{lg.league}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{lg.validMatches} ({lg.voidMissingCards})</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{(lg.baseRate * 100).toFixed(2)}%</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{lg.avgTotalCards.toFixed(2)}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{lg.oosN}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">{fmtUnsigned(lg.oosBrier, 4)} vs {fmtUnsigned(lg.oosBaseBrier, 4)}</td>
                  <td className="py-1.5 pr-3 font-mono tabular-nums">
                    <span className={lg.oosBssCiLo > 0 ? 'text-emerald-300' : 'text-[var(--text-2)]'}>
                      {fmtSigned(lg.oosBss, 4)}
                    </span>{' '}
                    <span className="text-[11px] text-[var(--text-3)]">{fmtCi([lg.oosBssCiLo, lg.oosBssCiHi], 4)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <AdminCorrectScoreAuditPanel initialAudit={correctScoreAudit} />
    </div>
  );
}
