'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  X,
  XCircle,
} from 'lucide-react';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  generateShareResultPng,
  type GeneratedShareResultImage,
} from '@/lib/slips/shareResultImage';
import {
  buildConfirmedLegsFromToggles,
  buildDefaultToggles,
  computeBreakEvenPct,
  formatImprovedSlipAsText,
  getModelHitTone,
  getSafeBuilderTargetOdds,
  HONEST_SLIP_NOTICE,
  recomputeSlipSummaryFromToggles,
  RESPONSIBLE_GAMBLING_LINE,
} from '@/lib/slips/slipStage2Summary';
import type {
  ConfirmedScannedSlipLeg,
  ModelHitTone,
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
  onRescan?: () => void;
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

function fmtBreakEvenChance(odds: number | null | undefined): string {
  if (typeof odds !== 'number' || !Number.isFinite(odds) || odds <= 1) return 'N/A';
  return `${((1 / odds) * 100).toFixed(1)}%`;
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

function getModelHitColorClass(tone: ModelHitTone | undefined): string {
  if (tone === 'green') return 'text-[var(--accent)]';
  if (tone === 'amber') return 'text-[var(--medium)]';
  if (tone === 'red') return 'text-[var(--danger)]';
  return 'text-[var(--text)]';
}

function getVerdictPresentation(verdict: Stage2LegAnalysis['verdict']) {
  if (verdict === 'KEEP') {
    return {
      label: 'Keep',
      badge: 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]',
      card: 'border-[var(--line)] bg-[var(--surface)]',
      barColor: 'bg-[var(--accent-fill)]',
      icon: CheckCircle2,
    };
  }
  if (verdict === 'CHANGE') {
    return {
      label: 'Risky',
      badge: 'bg-[var(--medium-soft)] border-[var(--medium)]/45 text-[var(--medium)]',
      card: 'border-[var(--line)] bg-[var(--surface)]',
      barColor: 'bg-[var(--medium)]',
      icon: AlertTriangle,
    };
  }
  if (verdict === 'REMOVE') {
    return {
      label: 'Remove',
      badge: 'bg-[var(--danger-soft)] border-[var(--danger)]/45 text-[var(--danger)]',
      card: 'border-[var(--line)] bg-[var(--surface)]',
      barColor: 'bg-[var(--danger)]',
      icon: XCircle,
    };
  }
  return {
    label: "Can't analyse",
    badge: 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)]',
    card: 'border-[var(--line)] bg-[var(--surface)]',
    barColor: 'bg-[var(--text-3)]',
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

export default function SlipStage2Results({
  analysis,
  confirmedLegs,
  toggles,
  onChangeToggles,
  onSavedSlip,
  onReCheck,
  onRescan,
  isReChecking = false,
}: SlipStage2ResultsProps) {
  const [expandedWhy, setExpandedWhy] = useState<Record<string, boolean>>({});
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [isGeneratingShare, setIsGeneratingShare] = useState<boolean>(false);
  const [sharePreview, setSharePreview] = useState<GeneratedShareResultImage | null>(null);
  const [canWebShareFile, setCanWebShareFile] = useState<boolean>(false);
  const [mounted, setMounted] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSavingImproved, setIsSavingImproved] = useState<boolean>(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!sharePreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSharePreview(null);
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [sharePreview]);

  const hasAnalysedLegs = analysis.counts.analysed > 0;
  const showSafer =
    hasAnalysedLegs &&
    differsFromCurrentSlip(analysis.improvedSlipSafer, analysis.currentSlip);

  const liveSummary = useMemo(
    () =>
      recomputeSlipSummaryFromToggles({
        variant: 'custom',
        title: 'Slip summary',
        subtitle: 'Live odds and hit chance based on your active suggestions',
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

  const hasAnyActiveToggle = useMemo(
    () => analysis.legs.some((l) => Boolean(toggles[l.legId])),
    [analysis.legs, toggles]
  );

  const handleToggleLeg = (legId: string) => {
    onChangeToggles({
      ...toggles,
      [legId]: !toggles[legId],
    });
  };

  const toggleWhy = (legId: string) => {
    setExpandedWhy((prev) => ({ ...prev, [legId]: !prev[legId] }));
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
      setCopyFeedback('Copied');
      setTimeout(() => setCopyFeedback(null), 2600);
    } catch {
      setCopyFeedback('Unavailable');
    }
  };

  const handleOpenShareResult = async () => {
    if (!hasAnalysedLegs || liveSummary.legsCount === 0 || isGeneratingShare) return;
    setShareError(null);
    setShareFeedback(null);
    setIsGeneratingShare(true);
    try {
      const generated = await generateShareResultPng(analysis, {
        summary: liveSummary,
        toggles,
      });
      if (!generated) {
        setShareError('Keep at least one analysed leg in the slip to share a result.');
        return;
      }
      let nativeSupported = false;
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const testFile = new File([generated.blob], generated.fileName, { type: 'image/png' });
          nativeSupported =
            typeof navigator.canShare !== 'function' ||
            navigator.canShare({ files: [testFile] });
        } catch {
          nativeSupported = false;
        }
      }
      setCanWebShareFile(nativeSupported);
      setSharePreview(generated);
    } catch {
      setShareError('Unable to generate share image right now.');
    } finally {
      setIsGeneratingShare(false);
    }
  };

  const handleNativeShareFile = async () => {
    if (!sharePreview || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return;
    }
    try {
      const file = new File([sharePreview.blob], sharePreview.fileName, { type: 'image/png' });
      await navigator.share({
        title: 'Calibrall slip verdict',
        text: sharePreview.data.verdictSummary,
        files: [file],
      });
      setShareFeedback('Shared');
      setTimeout(() => setShareFeedback(null), 2600);
    } catch (err: unknown) {
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: string }).name) : '';
      if (name !== 'AbortError') {
        setCanWebShareFile(false);
      }
    }
  };

  const handleDownloadSharePng = () => {
    if (!sharePreview) return;
    const url = URL.createObjectURL(sharePreview.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sharePreview.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setShareFeedback('Downloaded');
    setTimeout(() => setShareFeedback(null), 2600);
  };

  const handleSaveImproved = async () => {
    setSaveError(null);
    setSaveFeedback(null);
    setShareError(null);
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
        setSaveFeedback(null);
        setSaveError('Slip read, but saving failed. Your legs are still here, try Save again');
        return;
      }
      if (json?.slip) {
        onSavedSlip(json.slip as SavedScannedSlip);
      }
      setSaveFeedback('Saved');
      setTimeout(() => setSaveFeedback(null), 3000);
    } catch {
      setSaveFeedback(null);
      setSaveError('Slip read, but saving failed. Your legs are still here, try Save again');
    } finally {
      setIsSavingImproved(false);
    }
  };

  // Plain-words verdict summary e.g. "2 keep, 3 risky, 2 remove"
  const verdictParts: string[] = [
    `${analysis.counts.keep} keep`,
    `${analysis.counts.change} risky`,
    `${analysis.counts.remove} remove`,
  ];
  if (analysis.counts.cantAnalyse > 0) {
    verdictParts.push(`${analysis.counts.cantAnalyse} can't analyse`);
  }
  const plainVerdictSummary = verdictParts.join(', ');

  const breakEvenPctVal =
    liveSummary.breakEvenPct ?? computeBreakEvenPct(liveSummary.combinedOdds);
  const modelHitTone =
    liveSummary.modelHitTone ??
    getModelHitTone(liveSummary.estimatedHitChancePct, breakEvenPctVal);
  const rawJointPctVal =
    typeof liveSummary.rawJointPct === 'number' && Number.isFinite(liveSummary.rawJointPct)
      ? liveSummary.rawJointPct
      : typeof liveSummary.rawJointProbability === 'number' &&
        Number.isFinite(liveSummary.rawJointProbability)
      ? Math.round(liveSummary.rawJointProbability * 1000) / 10
      : null;
  const showsPlainProduct =
    rawJointPctVal !== null &&
    liveSummary.estimatedHitChancePct !== null &&
    Math.abs(rawJointPctVal - liveSummary.estimatedHitChancePct) >= 0.1;
  const adjustmentNote = showsPlainProduct
    ? cleanDisplayText(
        liveSummary.adjustmentNote || 'Adjusted for correlation and uncertainty'
      )
    : null;
  const allLegsRemoved = hasAnalysedLegs && liveSummary.legsCount === 0;
  const safeBuilderTargetOdds = getSafeBuilderTargetOdds({
    combinedOdds: analysis.currentSlip.combinedOdds,
    totalOddsRead: analysis.totalOddsRead,
  });

  return (
    <div
      className="space-y-4 min-w-0 max-w-full"
      data-testid="stage2-analysis-results"
    >
      {/* Top Summary Card (only shown with hit/odds metrics when at least 1 leg was analysed) */}
      {hasAnalysedLegs ? (
        <section
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3.5 min-w-0 max-w-full"
          data-testid="stage2-top-summary"
        >
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 text-[var(--accent)] font-display text-[17px] font-bold min-w-0">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span className="min-w-0 break-words">Slip verdict</span>
                </div>
                <p
                  data-testid="stage2-plain-verdict"
                  className="text-[14px] font-semibold text-[var(--text)] break-words"
                >
                  {plainVerdictSummary}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-[8px] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--text-2)] tabular-nums whitespace-nowrap shrink-0">
                {liveSummary.legsCount} {liveSummary.legsCount === 1 ? 'leg' : 'legs'}
              </span>
            </div>

            {/* Colour + Text Verdict Legend / Counts (never colour alone) */}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent)] text-[11.5px] font-semibold whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Keep {analysis.counts.keep}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--medium-soft)] text-[var(--medium)] text-[11.5px] font-semibold whitespace-nowrap">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Risky {analysis.counts.change}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--danger-soft)] text-[var(--danger)] text-[11.5px] font-semibold whitespace-nowrap">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Remove {analysis.counts.remove}</span>
              </span>
              {analysis.counts.cantAnalyse > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--surface-2)] text-[var(--text-2)] text-[11.5px] font-semibold whitespace-nowrap">
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Can&apos;t analyse {analysis.counts.cantAnalyse}</span>
                </span>
              )}
            </div>
          </div>

          {allLegsRemoved ? (
            <div
              data-testid="stage2-all-removed-banner"
              className="p-3.5 rounded-[14px] bg-[var(--surface-2)] border border-[var(--line)] space-y-3 min-w-0"
            >
              <div className="space-y-1 min-w-0">
                <div className="font-display text-[15px] font-bold text-[var(--text)]">
                  No safe legs on this slip
                </div>
                <p className="text-[12.5px] text-[var(--text-2)] leading-[1.45] break-words">
                  All legs are currently removed from this slip. Keep a leg back in the slip below or build a safer combination.
                </p>
              </div>
              <Link
                href={`/slips?targetOdds=${safeBuilderTargetOdds.toFixed(2)}`}
                data-testid="stage2-build-safer-slip-link"
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Build a safer slip near {safeBuilderTargetOdds.toFixed(2)} odds</span>
              </Link>
            </div>
          ) : (
            <>
              {/* 3-Metric Strip: Combined odds | Model hit chance | Break-even hit chance */}
              <div
                className="grid grid-cols-3 gap-2 min-w-0"
                data-testid="stage2-live-summary"
              >
                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] break-words">
                    {liveSummary.combinedOddsIsEstimate ? 'Odds (est.)' : 'Combined odds'}
                  </div>
                  <div className="text-[16px] sm:text-[18px] font-bold font-mono tabular-nums text-[var(--text)] mt-0.5 truncate">
                    {fmtOdds(liveSummary.combinedOdds)}
                  </div>
                </div>

                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] break-words">Model hit</div>
                  <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap min-w-0">
                    <span
                      data-testid="stage2-model-hit"
                      className={`text-[16px] sm:text-[18px] font-bold font-mono tabular-nums ${getModelHitColorClass(
                        modelHitTone
                      )}`}
                    >
                      {liveSummary.estimatedHitChancePct !== null
                        ? `${liveSummary.estimatedHitChancePct.toFixed(1)}%`
                        : 'N/A'}
                    </span>
                    {showsPlainProduct && rawJointPctVal !== null && (
                      <span
                        data-testid="stage2-plain-product"
                        className="text-[11px] font-mono tabular-nums text-[var(--text-2)] whitespace-nowrap"
                      >
                        Plain {rawJointPctVal.toFixed(1)}%
                      </span>
                    )}
                    {hasAnyActiveToggle && liveSummary.hitChanceDeltaPctPoints !== null && (
                      <span
                        className={`text-[10.5px] font-semibold tabular-nums ${
                          liveSummary.hitChanceDeltaPctPoints >= 0
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--danger)]'
                        }`}
                      >
                        {fmtSignedPts(liveSummary.hitChanceDeltaPctPoints)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] break-words">Break even</div>
                  <div
                    data-testid="stage2-breakeven-chance"
                    className="text-[16px] sm:text-[18px] font-bold font-mono tabular-nums text-[var(--text)] mt-0.5 truncate"
                  >
                    {fmtBreakEvenChance(liveSummary.combinedOdds)}
                  </div>
                </div>
              </div>

              {adjustmentNote && (
                <p
                  data-testid="stage2-adjustment-note"
                  className="text-[11.5px] text-[var(--text-2)] leading-[1.4] px-0.5"
                >
                  Model hit {adjustmentNote.charAt(0).toLowerCase() + adjustmentNote.slice(1)}
                </p>
              )}

              {/* Low-Odds Warning / High Abstention Banner */}
              {analysis.lowOddsSlipNote && (
                <div
                  className="p-3 rounded-[12px] bg-[var(--danger-soft)]/50 text-[var(--text)] text-[12.5px] flex items-start gap-2 min-w-0"
                  data-testid="low-odds-slip-warning"
                >
                  <AlertTriangle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{cleanDisplayText(analysis.lowOddsSlipNote)}</span>
                </div>
              )}

              {analysis.highAbstentionWarning && (
                <div
                  className="p-3 rounded-[12px] bg-[var(--surface-2)] text-[var(--text-2)] text-[12.5px] flex items-start gap-2 min-w-0"
                  data-testid="high-abstention-warning"
                >
                  <ShieldAlert className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{cleanDisplayText(analysis.highAbstentionWarning)}</span>
                </div>
              )}

              {/* Copy / Save / Share Compact Row */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5 min-w-0">
                <button
                  type="button"
                  onClick={() => void handleCopyImproved()}
                  className="min-h-[44px] px-3.5 rounded-[10px] bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-1.5 min-w-0"
                >
                  {copyFeedback ? (
                    <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  ) : (
                    <Copy className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  )}
                  <span className="truncate">{copyFeedback || 'Copy slip'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSaveImproved()}
                  disabled={isSavingImproved}
                  className="min-h-[44px] px-4 rounded-[10px] bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                >
                  {isSavingImproved ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <BookmarkCheck className="w-4 h-4 text-[var(--accent)]" />
                  )}
                  <span>{!saveError && saveFeedback ? saveFeedback : 'Save'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenShareResult()}
                  disabled={isGeneratingShare}
                  data-testid="share-result-btn"
                  className="min-h-[44px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center gap-1.5 disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  {isGeneratingShare ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Share2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>{shareFeedback || 'Share result'}</span>
                </button>
              </div>
            </>
          )}

          {saveError ? (
            <div
              role="alert"
              data-testid="stage2-save-error-alert"
              className="p-3 rounded-[10px] bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger)] text-[12.5px] flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0"
            >
              <span className="min-w-0 break-words font-medium">{saveError}</span>
              <button
                type="button"
                disabled={isSavingImproved}
                onClick={() => void handleSaveImproved()}
                data-testid="stage2-save-again-btn"
                className="self-start sm:self-center shrink-0 min-h-[38px] px-3 rounded-[8px] bg-[var(--surface)] border border-[var(--danger)]/30 text-[var(--text)] hover:text-[var(--accent)] text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {isSavingImproved ? 'Saving...' : 'Save again'}
              </button>
            </div>
          ) : shareError ? (
            <div className="text-[12px] text-[var(--danger)] font-medium break-words">
              {shareError}
            </div>
          ) : null}
        </section>
      ) : (
        /* Empty / 0-Analysed Legs Card */
        <section
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3 min-w-0 max-w-full"
          data-testid="stage2-empty-recheck-bar"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 font-display text-[16px] font-bold text-[var(--text)] min-w-0">
                <HelpCircle className="w-4 h-4 text-[var(--text-2)] shrink-0" />
                <span className="min-w-0 break-words">No legs could be analysed yet</span>
              </div>
              <p className="text-[12.5px] text-[var(--text-2)] break-words">
                Edit teams or markets above and re-check, or scan a different slip.
              </p>
            </div>
            {onReCheck && (
              <button
                type="button"
                onClick={onReCheck}
                disabled={isReChecking}
                data-testid="stage2-recheck-btn"
                className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isReChecking ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>Re-check</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Per-Leg Cards */}
      <div className="space-y-2.5 min-w-0">
        {analysis.legs.map((leg) => {
          const vp = getVerdictPresentation(leg.verdict);
          const VerdictIcon = vp.icon;
          const toggleOn = Boolean(toggles[leg.legId]);
          const hasSwapAlternative = leg.verdict === 'CHANGE' && Boolean(leg.alternative);
          const isCantAnalyse = leg.verdict === 'CANT_ANALYSE';
          const isToggleable = !isCantAnalyse;
          const isRemoved = !hasSwapAlternative && toggleOn;
          const isWhyOpen = Boolean(expandedWhy[leg.legId]);
          const leagueDisplay = cleanDisplayText(leg.league || 'League not identified');

          const modelPctVal =
            typeof leg.calibratedProbability === 'number'
              ? Math.max(0, Math.min(100, leg.calibratedProbability * 100))
              : null;
          const needsPctVal =
            typeof leg.breakEvenProbability === 'number'
              ? Math.max(0, Math.min(100, leg.breakEvenProbability * 100))
              : null;

          return (
            <article
              key={leg.legId}
              className={`p-3.5 sm:p-4 rounded-[16px] border space-y-2.5 min-w-0 max-w-full transition-opacity ${vp.card} ${
                isRemoved ? 'opacity-80' : ''
              }`}
              data-testid={`stage2-leg-${leg.legId}`}
            >
              {/* 1. Teams & League + Colour/Text Verdict Pill */}
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-[14px] font-bold text-[var(--text)] leading-[1.3] break-words min-w-0">
                    {cleanDisplayText(leg.homeTeam)} vs {cleanDisplayText(leg.awayTeam)}
                  </div>
                  <div
                    data-testid={`stage2-leg-league-${leg.legId}`}
                    className="text-[11.5px] text-[var(--text-2)] break-words min-w-0"
                  >
                    {leagueDisplay}
                  </div>
                </div>

                <span
                  data-testid={`stage2-leg-verdict-${leg.legId}`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] border text-[11.5px] font-bold shrink-0 whitespace-nowrap ${vp.badge}`}
                >
                  <VerdictIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{vp.label}</span>
                </span>
              </div>

              {/* 2. Plain-Word Pick & Your Odds */}
              <div className="flex items-baseline justify-between gap-2 pt-0.5 min-w-0 flex-wrap">
                <span className="text-[13.5px] font-semibold text-[var(--text)] break-words min-w-0">
                  {cleanDisplayText(leg.selection)}
                </span>
                {leg.slipOdds !== null && (
                  <span className="text-[12.5px] font-mono tabular-nums font-semibold text-[var(--text-2)] shrink-0 whitespace-nowrap">
                    Odds {leg.slipOdds.toFixed(2)}
                  </span>
                )}
              </div>

              {/* 3. Two-Bar Comparison (Model % vs Needs % at this price) */}
              {modelPctVal !== null && (
                <div
                  className="space-y-1.5 pt-1 min-w-0"
                  data-testid={`stage2-leg-bars-${leg.legId}`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11.5px] min-w-0">
                      <span className="font-medium text-[var(--text)] truncate">Model</span>
                      <span className="font-mono font-bold tabular-nums text-[var(--text)] shrink-0">
                        {modelPctVal.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${vp.barColor}`}
                        style={{ width: `${Math.max(4, modelPctVal)}%` }}
                      />
                    </div>
                  </div>

                  {needsPctVal !== null && leg.slipOdds !== null ? (
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11.5px] min-w-0">
                        <span className="text-[var(--text-2)] truncate">
                          Needs at {leg.slipOdds.toFixed(2)}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[var(--text-2)] shrink-0">
                          {needsPctVal.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--text-3)]/70 transition-all"
                          style={{ width: `${Math.max(4, needsPctVal)}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[var(--text-3)]">
                      Add slip odds in the editor to compare break even price.
                    </div>
                  )}
                </div>
              )}

              {/* 4. One Short Reason Line (short grey reason for CANT_ANALYSE, never an error) */}
              <p
                className={`text-[12.5px] leading-[1.45] break-words min-w-0 ${
                  isCantAnalyse ? 'text-[var(--text-3)]' : 'text-[var(--text-2)]'
                }`}
              >
                {cleanDisplayText(leg.reason)}
              </p>

              {/* Suggested Alternative Quick Line (when Risky / CHANGE) */}
              {leg.verdict === 'CHANGE' && leg.alternative && (
                <div className="p-2.5 rounded-[10px] bg-[var(--surface-2)] flex items-center justify-between gap-2 text-[12px] min-w-0 flex-wrap">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    <span className="font-medium text-[var(--text)] break-words min-w-0">
                      Swap: {cleanDisplayText(leg.alternative.selection)} ({fmtPct(leg.alternative.calibratedProbability)})
                    </span>
                  </div>
                  <span className="text-[11px] font-mono font-semibold text-[var(--accent)] shrink-0">
                    {leg.alternative.odds.toFixed(2)} ({cleanDisplayText(leg.alternative.priceLabel)})
                  </span>
                </div>
              )}

              {/* 5. "Why" Expander Row + State Text + Remove / Keep Toggle */}
              {!isCantAnalyse && (
                <div className="pt-1 flex items-center justify-between gap-2 min-w-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => toggleWhy(leg.legId)}
                    aria-expanded={isWhyOpen}
                    data-testid={`stage2-why-btn-${leg.legId}`}
                    className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text)] hover:text-[var(--accent)] flex items-center gap-1.5 shrink-0"
                  >
                    <span>Why</span>
                    {isWhyOpen ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  {isToggleable && (
                    <div className="flex items-center gap-2 min-w-0 flex-wrap justify-end">
                      <span
                        data-testid={`stage2-leg-state-${leg.legId}`}
                        className={`text-[11.5px] font-medium whitespace-nowrap ${
                          hasSwapAlternative
                            ? toggleOn
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-2)]'
                            : isRemoved
                            ? 'text-[var(--danger)]'
                            : 'text-[var(--text-2)]'
                        }`}
                      >
                        {hasSwapAlternative
                          ? toggleOn
                            ? 'Swapped on slip'
                            : 'Original pick on slip'
                          : isRemoved
                          ? 'Removed from slip'
                          : 'In slip'}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleToggleLeg(leg.legId)}
                        data-testid={`stage2-leg-toggle-${leg.legId}`}
                        className={`min-h-[44px] px-3 rounded-[10px] border text-[12px] font-semibold flex items-center gap-1.5 max-w-full shrink-0 transition-colors ${
                          hasSwapAlternative
                            ? toggleOn
                              ? 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)]'
                              : 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                            : isRemoved
                            ? 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)]'
                            : 'bg-[var(--danger-soft)]/60 border-[var(--danger)]/35 text-[var(--danger)] hover:bg-[var(--danger-soft)]'
                        }`}
                      >
                        {hasSwapAlternative ? (
                          toggleOn ? (
                            <ToggleRight className="w-4 h-4 shrink-0 text-[var(--accent)]" />
                          ) : (
                            <ToggleLeft className="w-4 h-4 shrink-0" />
                          )
                        ) : null}
                        <span className="truncate">
                          {hasSwapAlternative
                            ? toggleOn
                              ? 'Keep original'
                              : 'Use swap'
                            : isRemoved
                            ? 'Keep in slip'
                            : 'Remove from slip'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Expanded "Why" Details */}
              {!isCantAnalyse && isWhyOpen && (
                <div
                  data-testid={`stage2-why-panel-${leg.legId}`}
                  className="p-3 rounded-[12px] bg-[var(--surface-2)] space-y-2 text-[12px] min-w-0"
                >
                  {leg.valueComparisonLine && (
                    <div className="text-[var(--text)] font-medium break-words">
                      Price check: {cleanDisplayText(leg.valueComparisonLine)}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">League base &amp; lift</div>
                      <div className="font-mono font-semibold text-[var(--text)] tabular-nums truncate">
                        {fmtPct(leg.baseRate)} ({fmtSignedPts(leg.lift !== null ? leg.lift * 100 : null)})
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">Tier &amp; quality</div>
                      <div className="font-mono font-semibold text-[var(--text)] tabular-nums truncate">
                        {leg.tier || 'LOW'} · {leg.dataQualityScore !== null ? `${Math.round(leg.dataQualityScore * 100)}%` : 'N/A'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">Fair odds</div>
                      <div className="font-mono font-semibold text-[var(--text)] tabular-nums truncate">
                        {fmtOdds(leg.breakEvenOdds)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">Value vs price</div>
                      <div
                        className={`font-mono font-semibold tabular-nums truncate ${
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
                    <div className="col-span-2 sm:col-span-2 min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">Head to head</div>
                      <div className="font-medium text-[var(--text)] break-words">
                        {cleanDisplayText(leg.h2hEffect || 'Neutral')}
                      </div>
                    </div>
                  </div>

                  {(leg.teamNewsPending || leg.riskFlags.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 min-w-0">
                      {leg.teamNewsPending && (
                        <span className="px-2 py-0.5 rounded-[6px] bg-[var(--medium-soft)] text-[var(--medium)] text-[11px] font-medium">
                          Team news pending
                        </span>
                      )}
                      {leg.riskFlags.map((flag, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] text-[var(--text-2)] text-[11px] break-words max-w-full"
                        >
                          {cleanDisplayText(flag)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Honest & Responsible Gambling Footer */}
      <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11.5px] text-[var(--text-2)] min-w-0">
        <span className="font-semibold text-[var(--text)] break-words">{HONEST_SLIP_NOTICE}.</span>
        <span className="break-words">{RESPONSIBLE_GAMBLING_LINE}</span>
      </div>

      {/* Sticky Bottom Action Bar (at least 44px tall for thumbs; Apply safer slip shown only when it makes a difference) */}
      {(showSafer || onRescan) && (
        <div
          data-testid="stage2-sticky-bar"
          className="fixed left-0 right-0 bottom-[calc(62px+max(16px,env(safe-area-inset-bottom,0px)))] md:sticky md:bottom-3 z-30 px-4 md:px-0 pointer-events-none"
        >
          <div className="max-w-[430px] md:max-w-full mx-auto bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--line)] rounded-[14px] p-2 shadow-lg flex items-center gap-2 pointer-events-auto min-w-0">
            {showSafer && (
              saferMatchesActive ? (
                <button
                  type="button"
                  onClick={() => onChangeToggles({})}
                  data-testid="sticky-reset-slip-btn"
                  className="flex-1 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] text-[var(--text)] text-[13px] font-semibold flex items-center justify-center gap-1.5 min-w-0"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span className="truncate">Reset slip</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onChangeToggles(buildDefaultToggles(analysis.legs, 'safer'))
                  }
                  data-testid="sticky-apply-safer-btn"
                  className="flex-1 min-h-[44px] px-3 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center justify-center gap-1.5 min-w-0"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">Apply safer slip</span>
                </button>
              )
            )}

            {onRescan && (
              <button
                type="button"
                onClick={onRescan}
                data-testid="sticky-rescan-btn"
                className={`${
                  showSafer ? 'shrink-0 px-4' : 'flex-1 px-4'
                } min-h-[44px] rounded-[10px] bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 text-[var(--text)] text-[13px] font-semibold flex items-center justify-center gap-1.5`}
              >
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>Rescan</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Share Result 1080x1350 Portrait Preview Modal */}
      {mounted &&
        sharePreview &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3"
            role="dialog"
            aria-modal="true"
            aria-label="Share result preview"
            data-testid="share-result-modal"
            onClick={() => setSharePreview(null)}
          >
            <div
              className="w-full max-w-[380px] max-h-[calc(100dvh-24px)] bg-[var(--surface)] border border-[var(--line)] rounded-[20px] shadow-2xl flex flex-col overflow-hidden min-w-0"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2 min-w-0 shrink-0">
                <div className="min-w-0">
                  <h2 className="font-display text-[16px] font-bold text-[var(--text)] truncate">
                    Share result
                  </h2>
                  <p className="text-[11.5px] text-[var(--text-2)] tabular-nums">
                    {sharePreview.width}×{sharePreview.height} PNG
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSharePreview(null)}
                  aria-label="Close share preview"
                  data-testid="share-result-close-btn"
                  className="min-w-[44px] min-h-[44px] rounded-[10px] bg-[var(--surface-2)] text-[var(--text-2)] flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 overflow-y-auto space-y-2.5 min-w-0">
                <img
                  src={sharePreview.dataUrl}
                  width={sharePreview.width}
                  height={sharePreview.height}
                  alt="Calibrall slip verdict share card"
                  data-testid="share-result-preview-img"
                  className="w-full max-w-[300px] h-auto max-h-[60dvh] rounded-[14px] mx-auto block object-contain border border-[var(--line)]"
                />
                <p className="text-[11.5px] text-center text-[var(--text-2)] break-words">
                  Personal details hidden: no account, bookmaker, code, or stake.
                </p>
              </div>

              <div className="px-4 py-3 border-t border-[var(--line)] flex flex-wrap items-center gap-2 shrink-0 min-w-0">
                {canWebShareFile && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShareFile()}
                    data-testid="share-result-native-btn"
                    className="flex-1 min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span>Share image</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadSharePng}
                  data-testid="share-result-download-btn"
                  className={`flex-1 min-h-[44px] px-4 rounded-[12px] text-[13px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    canWebShareFile
                      ? 'bg-[var(--surface-2)] text-[var(--text)]'
                      : 'bg-[var(--accent-fill)] text-[var(--accent-ink)]'
                  }`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download PNG</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
