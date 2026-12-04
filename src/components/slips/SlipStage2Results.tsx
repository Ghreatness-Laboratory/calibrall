'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  HelpCircle,
  Loader2,
  RefreshCw,
  Share2,
  ShieldAlert,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  XCircle,
} from 'lucide-react';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  buildConfirmedLegsFromToggles,
  buildDefaultToggles,
  formatImprovedSlipAsText,
  HONEST_SLIP_NOTICE,
  recomputeSlipSummaryFromToggles,
  RESPONSIBLE_GAMBLING_LINE,
} from '@/lib/slips/slipStage2Summary';
import type {
  ConfirmedScannedSlipLeg,
  SavedScannedSlip,
  Stage2AnalysisResult,
  Stage2LegAnalysis,
  Stage2SlipSummaryMetrics,
  Stage2SuggestionToggleMap,
} from '@/lib/slips/scannerTypes';

interface SlipStage2ResultsProps {
  analysis: Stage2AnalysisResult;
  confirmedLegs: ConfirmedScannedSlipLeg[];
  toggles: Stage2SuggestionToggleMap;
  onChangeToggles: (next: Stage2SuggestionToggleMap) => void;
  onSavedSlip: (slip: SavedScannedSlip) => void;
  onReCheck?: () => void;
  isReChecking?: boolean;
}

function fmtPct(prob: number | null | undefined): string {
  if (typeof prob !== 'number' || !Number.isFinite(prob)) return 'N/A';
  return `${(prob * 100).toFixed(1)}%`;
}

function fmtOdds(odds: number | null | undefined): string {
  if (typeof odds !== 'number' || !Number.isFinite(odds)) return 'N/A';
  return odds.toFixed(2);
}

function fmtSignedPts(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/A';
  if (val > 0) return `+${val.toFixed(1)} pts`;
  if (val < 0) return `−${Math.abs(val).toFixed(1)} pts`;
  return '0.0 pts';
}

function fmtEv(ev: number | null | undefined): string {
  if (typeof ev !== 'number' || !Number.isFinite(ev)) return 'N/A';
  const pct = Math.abs(ev * 100).toFixed(1);
  if (ev >= 0) return `+${pct}%`;
  return `−${pct}%`;
}

function verdictStyle(verdict: Stage2LegAnalysis['verdict']) {
  if (verdict === 'KEEP') {
    return {
      badge:
        'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]',
      card: 'border-[var(--accent)]/35 bg-[var(--surface-2)]',
      icon: CheckCircle2,
    };
  }
  if (verdict === 'REMOVE') {
    return {
      badge:
        'bg-[var(--danger-soft)] border-[var(--danger)]/45 text-[var(--danger)]',
      card: 'border-[var(--danger)]/35 bg-[var(--danger-soft)]/20',
      icon: XCircle,
    };
  }
  if (verdict === 'CHANGE') {
    return {
      badge:
        'bg-[var(--medium-soft)] border-[var(--medium)]/45 text-[var(--medium)]',
      card: 'border-[var(--medium)]/35 bg-[var(--medium-soft)]/15',
      icon: Sparkles,
    };
  }
  return {
    badge: 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]',
    card: 'border-[var(--line)] bg-[var(--surface-2)]/70',
    icon: HelpCircle,
  };
}

function differsFromCurrentSlip(
  candidate: Stage2SlipSummaryMetrics,
  current: Stage2SlipSummaryMetrics
): boolean {
  if (candidate.droppedLegIds.length > 0 || candidate.swappedLegIds.length > 0) {
    return true;
  }
  if (candidate.legsCount !== current.legsCount) return true;
  return candidate.includedLegIds.join(',') !== current.includedLegIds.join(',');
}

function SummaryComparisonCard({
  summary,
  isActivePreset,
  onSelectPreset,
  presetLabel,
}: {
  summary: Stage2SlipSummaryMetrics;
  isActivePreset?: boolean;
  onSelectPreset?: () => void;
  presetLabel?: string;
}) {
  return (
    <div
      className={`p-3.5 rounded-[14px] border space-y-2.5 flex flex-col justify-between min-w-0 max-w-full overflow-hidden ${
        isActivePreset
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/20'
          : 'border-[var(--line)] bg-[var(--surface-2)]'
      }`}
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-bold text-[var(--text)] break-words">
              {cleanDisplayText(summary.title)}
            </div>
            <div className="text-[11.5px] text-[var(--text-2)] leading-[1.4] break-words">
              {cleanDisplayText(summary.subtitle)}
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--line)] text-[11px] font-semibold text-[var(--text)] tabular-nums shrink-0 whitespace-nowrap">
            {summary.legsCount} {summary.legsCount === 1 ? 'leg' : 'legs'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1 min-w-0">
          <div className="p-2 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
            <div className="text-[10.5px] text-[var(--text-3)] break-words">
              {summary.combinedOddsIsEstimate ? 'Combined odds (estimate)' : 'Combined odds'}
            </div>
            <div className="text-[15px] font-bold font-mono tabular-nums text-[var(--text)] mt-0.5 truncate">
              {fmtOdds(summary.combinedOdds)}
            </div>
          </div>
          <div className="p-2 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
            <div className="text-[10.5px] text-[var(--text-3)] break-words">Estimated hit chance</div>
            <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap min-w-0">
              <span className="text-[15px] font-bold font-mono tabular-nums text-[var(--accent)]">
                {summary.estimatedHitChancePct !== null
                  ? `${summary.estimatedHitChancePct.toFixed(1)}%`
                  : 'N/A'}
              </span>
              {summary.hitChanceDeltaPctPoints !== null && summary.variant !== 'current' && (
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    summary.hitChanceDeltaPctPoints >= 0
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--danger)]'
                  }`}
                >
                  {fmtSignedPts(summary.hitChanceDeltaPctPoints)}
                </span>
              )}
            </div>
          </div>
        </div>

        {summary.weakestLegs.length > 0 && (
          <div className="text-[11px] text-[var(--text-2)] pt-0.5 break-words min-w-0">
            <span className="font-semibold text-[var(--text)]">Weakest: </span>
            {summary.weakestLegs
              .map(
                (w) =>
                  `${cleanDisplayText(w.matchLabel)} (${cleanDisplayText(w.selection)} ${fmtPct(
                    w.calibratedProbability
                  )})`
              )
              .join(' · ')}
          </div>
        )}
      </div>

      {onSelectPreset && presetLabel && (
        <button
          type="button"
          onClick={onSelectPreset}
          className={`w-full min-h-[38px] px-3 rounded-[10px] text-[12px] font-semibold border transition-colors ${
            isActivePreset
              ? 'bg-[var(--accent-fill)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--text)] border-[var(--line)] hover:border-[var(--accent)]'
          }`}
        >
          {presetLabel}
        </button>
      )}
    </div>
  );
}

export default function SlipStage2Results({
  analysis,
  confirmedLegs,
  toggles,
  onChangeToggles,
  onSavedSlip,
  onReCheck,
  isReChecking = false,
}: SlipStage2ResultsProps) {
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSavingImproved, setIsSavingImproved] = useState<boolean>(false);

  const hasAnalysedLegs = analysis.counts.analysed > 0;
  const showSafer =
    hasAnalysedLegs &&
    differsFromCurrentSlip(analysis.improvedSlipSafer, analysis.currentSlip);
  const showBalanced =
    hasAnalysedLegs &&
    differsFromCurrentSlip(analysis.improvedSlipBalanced, analysis.currentSlip);

  const comparisonColClass =
    showSafer && showBalanced
      ? 'grid-cols-1 md:grid-cols-3'
      : showSafer || showBalanced
      ? 'grid-cols-1 md:grid-cols-2'
      : 'grid-cols-1';

  const liveSummary = useMemo(
    () =>
      recomputeSlipSummaryFromToggles({
        variant: 'custom',
        title: 'Your interactive slip',
        subtitle: 'Live odds and hit chance based on your active suggestion toggles',
        legs: analysis.legs,
        toggles,
        calibrationRows: analysis.calibrationTableRows,
        baselineHitChancePct: analysis.currentSlip.estimatedHitChancePct,
      }),
    [analysis.calibrationTableRows, analysis.currentSlip.estimatedHitChancePct, analysis.legs, toggles]
  );

  const confirmedById = useMemo(() => {
    const map = new Map<string, ConfirmedScannedSlipLeg>();
    for (const leg of confirmedLegs) {
      map.set(leg.id, leg);
    }
    return map;
  }, [confirmedLegs]);

  const saferMatchesActive = useMemo(() => {
    const safer = buildDefaultToggles(analysis.legs, 'safer');
    return analysis.legs.every((l) => Boolean(toggles[l.legId]) === Boolean(safer[l.legId]));
  }, [analysis.legs, toggles]);

  const balancedMatchesActive = useMemo(() => {
    const balanced = buildDefaultToggles(analysis.legs, 'balanced');
    return analysis.legs.every((l) => Boolean(toggles[l.legId]) === Boolean(balanced[l.legId]));
  }, [analysis.legs, toggles]);

  const originalMatchesActive = useMemo(() => {
    return analysis.legs.every((l) => !toggles[l.legId]);
  }, [analysis.legs, toggles]);

  const handleToggleLeg = (legId: string) => {
    onChangeToggles({
      ...toggles,
      [legId]: !toggles[legId],
    });
  };

  const handleCopyImproved = async () => {
    setCopyFeedback(null);
    const text = formatImprovedSlipAsText({
      summary: liveSummary,
      legs: analysis.legs,
      toggles,
      bookmakerName: analysis.bookmakerName,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback('Improved slip copied');
      setTimeout(() => setCopyFeedback(null), 2600);
    } catch {
      setCopyFeedback('Clipboard unavailable in this browser');
    }
  };

  const handleShareImproved = async () => {
    setShareFeedback(null);
    const text = formatImprovedSlipAsText({
      summary: liveSummary,
      legs: analysis.legs,
      toggles,
      bookmakerName: analysis.bookmakerName,
    });
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Calibrall slip review',
          text,
        });
        setShareFeedback('Slip shared');
      } else {
        await navigator.clipboard.writeText(text);
        setShareFeedback('Share summary copied to clipboard');
      }
      setTimeout(() => setShareFeedback(null), 2600);
    } catch {
      // User cancelled share or clipboard blocked
    }
  };

  const handleSaveImproved = async () => {
    setSaveError(null);
    setSaveFeedback(null);
    const updatedConfirmed = buildConfirmedLegsFromToggles(analysis, confirmedById, toggles);
    if (updatedConfirmed.length === 0) {
      setSaveError('Keep at least one leg active before saving.');
      return;
    }

    setIsSavingImproved(true);
    try {
      const res = await fetch('/api/slip-scan/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmed: true,
          bookmakerName: analysis.bookmakerName,
          totalOddsRead: analysis.totalOddsRead,
          totalOddsRecomputed: liveSummary.combinedOdds,
          stake: analysis.stake,
          legs: updatedConfirmed,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(cleanDisplayText(json?.error || 'Could not save improved slip.'));
        return;
      }
      if (json?.slip) {
        onSavedSlip(json.slip as SavedScannedSlip);
      }
      setSaveFeedback('Saved improved slip to your account');
      setTimeout(() => setSaveFeedback(null), 3000);
    } catch {
      setSaveError('Network error saving improved slip.');
    } finally {
      setIsSavingImproved(false);
    }
  };

  const hasToggleableSuggestions = analysis.legs.some(
    (l) => l.verdict === 'REMOVE' || (l.verdict === 'CHANGE' && Boolean(l.alternative))
  );

  return (
    <div
      className="bg-[var(--surface)] border border-[var(--accent)]/40 rounded-[18px] p-3.5 sm:p-5 space-y-5 min-w-0 max-w-full overflow-hidden"
      data-testid="stage2-analysis-results"
    >
      {/* Header & Honest Line */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--line)] pb-3 min-w-0">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-[var(--accent)] font-display text-[17px] font-bold min-w-0">
            <Sparkles className="w-5 h-5 shrink-0" />
            <span className="min-w-0 break-words">Stage 2 slip analysis and suggestions</span>
          </div>
          <p className="text-[12px] text-[var(--text-2)] break-words">
            {analysis.counts.keep} keep · {analysis.counts.remove} remove · {analysis.counts.change} change
            {analysis.counts.cantAnalyse > 0
              ? ` · ${analysis.counts.cantAnalyse} can't analyse`
              : ''}
            {' · '}
            <span className="font-semibold text-[var(--text)]">{HONEST_SLIP_NOTICE}</span>
          </p>
        </div>

        {hasAnalysedLegs && (
          <span className="self-start sm:self-auto px-2.5 py-1 rounded-[8px] bg-[var(--surface-2)] border border-[var(--line)] text-[11px] font-semibold text-[var(--text-2)] whitespace-nowrap shrink-0">
            Slip calibration applied
          </span>
        )}
      </div>

      {/* High Abstention Banner */}
      {analysis.highAbstentionWarning && (
        <div
          className="p-3.5 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)] text-[12.5px] flex items-start gap-2.5 min-w-0 max-w-full"
          data-testid="high-abstention-warning"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{cleanDisplayText(analysis.highAbstentionWarning)}</span>
        </div>
      )}

      {/* Low-Odds Parlay Warning */}
      {hasAnalysedLegs && analysis.lowOddsSlipNote && (
        <div
          className="p-3.5 rounded-[12px] bg-[var(--danger-soft)]/50 border border-[var(--danger)]/40 text-[var(--text)] text-[12.5px] flex items-start gap-2.5 min-w-0 max-w-full"
          data-testid="low-odds-slip-warning"
        >
          <AlertTriangle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{cleanDisplayText(analysis.lowOddsSlipNote)}</span>
        </div>
      )}

      {/* No Analysed Legs: Re-check CTA instead of empty comparison/N/A metrics */}
      {!hasAnalysedLegs && onReCheck && (
        <div
          className="p-3.5 rounded-[14px] bg-[var(--surface-2)] border border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
          data-testid="stage2-empty-recheck-bar"
        >
          <p className="text-[12.5px] text-[var(--text-2)] min-w-0 break-words">
            No legs on this slip could be analysed right now. Edit teams, league, or market above and try again.
          </p>
          <button
            type="button"
            onClick={onReCheck}
            disabled={isReChecking}
            data-testid="stage2-recheck-btn"
            className="min-h-[42px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isReChecking ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Re-check</span>
          </button>
        </div>
      )}

      {/* Slip-Level Comparison Grid (only when at least 1 leg was analysed) */}
      {hasAnalysedLegs && (
        <div className={`grid ${comparisonColClass} gap-3 min-w-0`}>
          <SummaryComparisonCard
            summary={analysis.currentSlip}
            isActivePreset={originalMatchesActive && hasToggleableSuggestions}
            onSelectPreset={
              hasToggleableSuggestions ? () => onChangeToggles({}) : undefined
            }
            presetLabel={hasToggleableSuggestions ? 'View original legs' : undefined}
          />
          {showSafer && (
            <SummaryComparisonCard
              summary={analysis.improvedSlipSafer}
              isActivePreset={saferMatchesActive}
              onSelectPreset={() =>
                onChangeToggles(buildDefaultToggles(analysis.legs, 'safer'))
              }
              presetLabel="Apply Safer (Slip A)"
            />
          )}
          {showBalanced && (
            <SummaryComparisonCard
              summary={analysis.improvedSlipBalanced}
              isActivePreset={balancedMatchesActive}
              onSelectPreset={() =>
                onChangeToggles(buildDefaultToggles(analysis.legs, 'balanced'))
              }
              presetLabel="Apply Balanced (Slip B)"
            />
          )}
        </div>
      )}

      {/* Live Interactive Toggled Slip Bar (only when at least 1 leg was analysed) */}
      {hasAnalysedLegs && (
        <div
          className="p-3.5 sm:p-4 rounded-[14px] bg-[var(--surface-2)] border border-[var(--accent)]/35 space-y-3 min-w-0 max-w-full overflow-hidden"
          data-testid="stage2-live-summary"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h3 className="font-display text-[14.5px] font-bold text-[var(--text)]">
                Live customized slip
              </h3>
              <p className="text-[11.5px] text-[var(--text-2)] break-words">
                {hasToggleableSuggestions
                  ? 'Toggle any Remove or Change suggestion below to watch combined odds and hit chance update live.'
                  : 'Copy, save, or share your reviewed slip.'}
              </p>
            </div>
            <span className="self-start sm:self-auto px-2.5 py-1 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] text-[11.5px] font-semibold text-[var(--text)] tabular-nums whitespace-nowrap shrink-0">
              {liveSummary.legsCount} active {liveSummary.legsCount === 1 ? 'leg' : 'legs'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
            <div className="p-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
              <div className="text-[10.5px] text-[var(--text-3)] break-words">
                {liveSummary.combinedOddsIsEstimate
                  ? 'Combined odds (estimate)'
                  : 'Combined odds'}
              </div>
              <div className="text-[16px] font-bold font-mono tabular-nums text-[var(--text)] mt-0.5 truncate">
                {fmtOdds(liveSummary.combinedOdds)}
              </div>
            </div>

            <div className="p-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
              <div className="text-[10.5px] text-[var(--text-3)] break-words">Estimated hit chance</div>
              <div className="text-[16px] font-bold font-mono tabular-nums text-[var(--accent)] mt-0.5 truncate">
                {liveSummary.estimatedHitChancePct !== null
                  ? `${liveSummary.estimatedHitChancePct.toFixed(1)}%`
                  : 'N/A'}
              </div>
            </div>

            <div className="p-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
              <div className="text-[10.5px] text-[var(--text-3)] break-words">Change vs current</div>
              <div
                className={`text-[16px] font-bold font-mono tabular-nums mt-0.5 truncate ${
                  (liveSummary.hitChanceDeltaPctPoints ?? 0) >= 0
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--danger)]'
                }`}
              >
                {fmtSignedPts(liveSummary.hitChanceDeltaPctPoints)}
              </div>
            </div>

            <div className="p-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
              <div className="text-[10.5px] text-[var(--text-3)] break-words">Model fair legs</div>
              <div className="text-[16px] font-bold font-mono tabular-nums text-[var(--text)] mt-0.5 truncate">
                {liveSummary.modelFairLegsCount}
              </div>
            </div>
          </div>

          {liveSummary.penaltiesApplied.length > 0 && (
            <div className="text-[11px] text-[var(--text-2)] break-words min-w-0">
              <span className="font-semibold text-[var(--text)]">Slip corrections: </span>
              {liveSummary.penaltiesApplied.map((p) => cleanDisplayText(p)).join(' · ')}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1 min-w-0">
            <button
              type="button"
              onClick={() => void handleCopyImproved()}
              className="min-h-[42px] px-3.5 sm:px-4 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-1.5 max-w-full"
            >
              {copyFeedback ? <Check className="w-4 h-4 text-[var(--accent)] shrink-0" /> : <Copy className="w-4 h-4 text-[var(--accent)] shrink-0" />}
              <span className="truncate">{copyFeedback || 'Copy improved slip as text'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveImproved()}
              disabled={isSavingImproved}
              className="min-h-[42px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              {isSavingImproved ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BookmarkCheck className="w-4 h-4" />
              )}
              <span>Save</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShareImproved()}
              className="min-h-[42px] px-4 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-1.5 shrink-0"
            >
              <Share2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>{shareFeedback || 'Share'}</span>
            </button>
          </div>

          {saveFeedback && (
            <div className="text-[12px] text-[var(--accent)] font-medium break-words">{saveFeedback}</div>
          )}
          {saveError && (
            <div className="text-[12px] text-[var(--danger)] font-medium break-words">{saveError}</div>
          )}
        </div>
      )}

      {/* Per-Leg Verdict Breakdown */}
      <div className="space-y-3 min-w-0">
        <h3 className="font-display text-[14.5px] font-bold text-[var(--text)]">
          Per leg verdicts
        </h3>

        {analysis.legs.map((leg) => {
          const style = verdictStyle(leg.verdict);
          const VerdictIcon = style.icon;
          const toggleOn = Boolean(toggles[leg.legId]);
          const isToggleable =
            leg.verdict === 'REMOVE' || (leg.verdict === 'CHANGE' && Boolean(leg.alternative));
          const leagueDisplay = cleanDisplayText(leg.league || 'League not identified');

          return (
            <div
              key={leg.legId}
              className={`p-3.5 rounded-[14px] border space-y-2.5 min-w-0 max-w-full overflow-hidden ${style.card}`}
              data-testid={`stage2-leg-${leg.legId}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[6px] border text-[11px] font-bold uppercase tracking-wide shrink-0 ${style.badge}`}
                    >
                      <VerdictIcon className="w-3.5 h-3.5" />
                      <span>{cleanDisplayText(leg.verdictLabel)}</span>
                    </span>
                    <span className="text-[13.5px] font-bold text-[var(--text)] break-words min-w-0">
                      {cleanDisplayText(leg.homeTeam)} vs {cleanDisplayText(leg.awayTeam)}
                    </span>
                    <span
                      data-testid={`stage2-leg-league-${leg.legId}`}
                      className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--line)] text-[11px] text-[var(--text-2)] max-w-full truncate"
                    >
                      {leagueDisplay}
                    </span>
                  </div>
                  <div className="text-[12.5px] text-[var(--text)] break-words min-w-0">
                    Selected: <span className="font-semibold">{cleanDisplayText(leg.selection)}</span>
                    {leg.slipOdds !== null && (
                      <span className="font-mono tabular-nums text-[var(--text-2)]">
                        {' '}at {leg.slipOdds.toFixed(2)}
                      </span>
                    )}
                    {leg.valueComparisonLine && (
                      <span className="text-[11.5px] text-[var(--text-2)]">
                        {' '}· {cleanDisplayText(leg.valueComparisonLine)}
                      </span>
                    )}
                  </div>
                </div>

                {isToggleable && (
                  <button
                    type="button"
                    onClick={() => handleToggleLeg(leg.legId)}
                    className={`min-h-[36px] px-3 rounded-[9px] border text-[12px] font-semibold flex items-center gap-1.5 max-w-full shrink-0 ${
                      toggleOn
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                    }`}
                  >
                    {toggleOn ? (
                      <ToggleRight className="w-4 h-4 shrink-0" />
                    ) : (
                      <ToggleLeft className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">
                      {leg.verdict === 'REMOVE'
                        ? toggleOn
                          ? 'Removed from improved slip'
                          : 'Kept on slip'
                        : toggleOn
                        ? 'Swapped to alternative'
                        : 'Keeping original pick'}
                    </span>
                  </button>
                )}
              </div>

              {/* Plain-language Reason */}
              <p className="text-[12.5px] text-[var(--text-2)] leading-[1.5] break-words min-w-0">
                {cleanDisplayText(leg.reason)}
              </p>

              {/* Model Metrics Row */}
              {leg.calibratedProbability !== null && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11.5px] min-w-0">
                  <div className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
                    <div className="text-[10px] text-[var(--text-3)] truncate">Model prob</div>
                    <div className="font-bold font-mono tabular-nums text-[var(--text)] truncate">
                      {fmtPct(leg.calibratedProbability)}
                    </div>
                  </div>

                  <div className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
                    <div className="text-[10px] text-[var(--text-3)] truncate">League base and lift</div>
                    <div className="font-bold font-mono tabular-nums text-[var(--text)] truncate">
                      {fmtPct(leg.baseRate)} ({fmtSignedPts(leg.lift !== null ? leg.lift * 100 : null)})
                    </div>
                  </div>

                  <div className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
                    <div className="text-[10px] text-[var(--text-3)] truncate">Tier and quality</div>
                    <div className="font-bold font-mono tabular-nums text-[var(--text)] truncate">
                      {leg.tier || 'LOW'} · {leg.dataQualityScore !== null ? `${Math.round(leg.dataQualityScore * 100)}%` : 'N/A'}
                    </div>
                  </div>

                  <div className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
                    <div className="text-[10px] text-[var(--text-3)] truncate">Break even odds</div>
                    <div className="font-bold font-mono tabular-nums text-[var(--text)] truncate">
                      {fmtOdds(leg.breakEvenOdds)}
                      {leg.breakEvenProbability !== null && leg.breakEvenProbability !== undefined
                        ? ` (${fmtPct(leg.breakEvenProbability)})`
                        : ''}
                    </div>
                  </div>

                  <div className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
                    <div className="text-[10px] text-[var(--text-3)] truncate">Value vs slip odds</div>
                    <div
                      className={`font-bold font-mono tabular-nums truncate ${
                        leg.ev !== null && leg.ev >= 0
                          ? 'text-[var(--accent)]'
                          : leg.ev !== null
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    >
                      {fmtEv(leg.ev)}
                    </div>
                  </div>

                  <div className="p-2 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] min-w-0">
                    <div className="text-[10px] text-[var(--text-3)] truncate">Head to head</div>
                    <div className="font-semibold text-[var(--text)] truncate" title={leg.h2hEffect || ''}>
                      {cleanDisplayText(leg.h2hEffect || 'Neutral')}
                    </div>
                  </div>
                </div>
              )}

              {/* Team News / Risk Flags */}
              {(leg.teamNewsPending || leg.riskFlags.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] min-w-0">
                  {leg.teamNewsPending && (
                    <span className="px-2 py-0.5 rounded-[6px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] font-medium">
                      Team news pending
                    </span>
                  )}
                  {leg.riskFlags.map((flag, idx) => (
                    <span
                      key={idx}
                      className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text-2)] inline-flex items-center gap-1 max-w-full break-words"
                    >
                      <AlertTriangle className="w-3 h-3 text-[var(--medium)] shrink-0" />
                      <span className="min-w-0 break-words">{cleanDisplayText(flag)}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Suggested Alternative Box */}
              {leg.verdict === 'CHANGE' && leg.alternative && (
                <div className="p-3 rounded-[10px] bg-[var(--surface)] border border-[var(--medium)]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px] min-w-0">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex items-start gap-1.5 font-semibold text-[var(--text)] min-w-0">
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                      <span className="min-w-0 break-words">
                        Suggested Market board swap: {cleanDisplayText(leg.alternative.selection)}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-2)] tabular-nums break-words min-w-0">
                      Model probability {fmtPct(leg.alternative.calibratedProbability)} · Lift{' '}
                      {fmtSignedPts(leg.alternative.lift * 100)} · Tier {leg.alternative.tier}
                    </div>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <div className="font-mono font-bold text-[13px] text-[var(--accent)] tabular-nums">
                      {leg.alternative.odds.toFixed(2)}
                    </div>
                    <div className="text-[10.5px] font-semibold text-[var(--text-2)]">
                      {cleanDisplayText(leg.alternative.priceLabel)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Honest & Responsible Gambling Footer */}
      <div className="pt-3 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11.5px] text-[var(--text-2)] min-w-0">
        <span className="font-semibold text-[var(--text)] break-words">{HONEST_SLIP_NOTICE}.</span>
        <span className="break-words">{RESPONSIBLE_GAMBLING_LINE}</span>
      </div>
    </div>
  );
}
