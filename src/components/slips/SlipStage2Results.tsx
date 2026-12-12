'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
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
  Undo2,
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
  buildImprovedSlipDiffLines,
  computeBreakEvenPct,
  computeEffectiveLegStates,
  differsFromCurrentSlip,
  formatImprovedSlipAsText,
  getModelHitTone,
  getSafeBuilderTargetOdds,
  HONEST_SLIP_NOTICE,
  marketsContradictOnSameMatch,
  recomputeSlipSummaryFromToggles,
  RESPONSIBLE_GAMBLING_LINE,
} from '@/lib/slips/slipStage2Summary';
import type {
  ConfirmedScannedSlipLeg,
  ModelHitTone,
  SavedScannedSlip,
  Stage2AlternativeSuggestion,
  Stage2AnalysisResult,
  Stage2LegAnalysis,
  Stage2SuggestionToggleMap,
  Stage2SwapSelectionMap,
} from '@/lib/slips/scannerTypes';

interface SlipStage2ResultsProps {
  analysis: Stage2AnalysisResult;
  confirmedLegs: ConfirmedScannedSlipLeg[];
  toggles: Stage2SuggestionToggleMap;
  swapsByLegId?: Stage2SwapSelectionMap;
  canUndoStage2?: boolean;
  onChangeToggles: (next: Stage2SuggestionToggleMap) => void;
  onSwapLeg?: (legId: string, alt: Stage2AlternativeSuggestion) => void;
  onUndoLegSwap?: (legId: string) => void;
  onUndoLastAction?: () => void;
  onResetSlipChanges?: () => void;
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

export default function SlipStage2Results({
  analysis,
  confirmedLegs,
  toggles,
  swapsByLegId = {},
  canUndoStage2 = false,
  onChangeToggles,
  onSwapLeg,
  onUndoLegSwap,
  onUndoLastAction,
  onResetSlipChanges,
  onSavedSlip,
  onReCheck,
  onRescan,
  isReChecking = false,
}: SlipStage2ResultsProps) {
  const [expandedWhy, setExpandedWhy] = useState<Record<string, boolean>>({});
  const [expandedAlts, setExpandedAlts] = useState<Record<string, boolean>>({});
  const [expandedReplacements, setExpandedReplacements] = useState<Record<string, boolean>>({});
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
    setExpandedWhy({});
    setExpandedAlts({});
    setExpandedReplacements({});
  }, [analysis]);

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

  const effectiveState = useMemo(
    () =>
      computeEffectiveLegStates({
        legs: analysis.legs,
        toggles,
        swapsByLegId,
        explicitSwapsOnly: true,
      }),
    [analysis.legs, toggles, swapsByLegId]
  );

  const effectiveByLegId = useMemo(() => {
    const map = new Map<string, (typeof effectiveState.items)[number]>();
    for (const item of effectiveState.items) {
      map.set(item.legId, item);
    }
    return map;
  }, [effectiveState.items]);

  const liveSummary = useMemo(
    () =>
      recomputeSlipSummaryFromToggles({
        variant: 'custom',
        title: 'Slip summary',
        subtitle: 'Live odds and hit chance based on your active selections',
        legs: analysis.legs,
        toggles,
        swapsByLegId,
        explicitSwapsOnly: true,
        calibrationRows: analysis.calibrationTableRows,
        baselineHitChancePct: analysis.currentSlip.estimatedHitChancePct,
      }),
    [
      analysis.calibrationTableRows,
      analysis.currentSlip.estimatedHitChancePct,
      analysis.legs,
      swapsByLegId,
      toggles,
    ]
  );

  const hasSlipModifications = useMemo(
    () => differsFromCurrentSlip(liveSummary, analysis.currentSlip, swapsByLegId),
    [analysis.currentSlip, liveSummary, swapsByLegId]
  );

  const improvedDiffLines = useMemo(
    () =>
      hasSlipModifications
        ? buildImprovedSlipDiffLines({
            legs: analysis.legs,
            toggles,
            swapsByLegId,
            explicitSwapsOnly: true,
          })
        : [],
    [analysis.legs, hasSlipModifications, swapsByLegId, toggles]
  );

  const confirmedById = useMemo(() => {
    const map = new Map<string, ConfirmedScannedSlipLeg>();
    for (const leg of confirmedLegs) {
      map.set(leg.id, leg);
    }
    return map;
  }, [confirmedLegs]);

  const hasAnyActiveChange =
    hasSlipModifications ||
    Object.keys(swapsByLegId).length > 0 ||
    analysis.legs.some((l) => Boolean(toggles[l.legId]));

  const handleToggleLeg = (legId: string) => {
    onChangeToggles({
      ...toggles,
      [legId]: !toggles[legId],
    });
  };

  const toggleWhy = (legId: string) => {
    setExpandedWhy((prev) => ({ ...prev, [legId]: !prev[legId] }));
  };

  const toggleAlts = (legId: string) => {
    setExpandedAlts((prev) => ({ ...prev, [legId]: !prev[legId] }));
  };

  const toggleReplacements = (legId: string) => {
    setExpandedReplacements((prev) => ({ ...prev, [legId]: !prev[legId] }));
  };

  const handleCopyImproved = async () => {
    setCopyFeedback(null);
    const text = formatImprovedSlipAsText({
      summary: liveSummary,
      legs: analysis.legs,
      toggles,
      swapsByLegId,
      explicitSwapsOnly: true,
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
        swapsByLegId,
        explicitSwapsOnly: true,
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
    const updatedConfirmed = buildConfirmedLegsFromToggles(
      analysis,
      confirmedById,
      toggles,
      swapsByLegId,
      true
    );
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

  // Plain-words verdict summary using live effective states after swaps
  const liveCounts = effectiveState.counts;
  const verdictParts: string[] = [
    `${liveCounts.keep} keep`,
    `${liveCounts.change} risky`,
    `${liveCounts.remove} remove`,
  ];
  if (liveCounts.cantAnalyse > 0) {
    verdictParts.push(`${liveCounts.cantAnalyse} can't analyse`);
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
                <span>Keep {liveCounts.keep}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--medium-soft)] text-[var(--medium)] text-[11.5px] font-semibold whitespace-nowrap">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Risky {liveCounts.change}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--danger-soft)] text-[var(--danger)] text-[11.5px] font-semibold whitespace-nowrap">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Remove {liveCounts.remove}</span>
              </span>
              {liveCounts.cantAnalyse > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[var(--surface-2)] text-[var(--text-2)] text-[11.5px] font-semibold whitespace-nowrap">
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Can&apos;t analyse {liveCounts.cantAnalyse}</span>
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
                  No qualifying legs on this slip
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
                    {liveSummary.unpricedLegsCount && liveSummary.unpricedLegsCount > 0
                      ? 'Odds (unpriced leg)'
                      : liveSummary.combinedOddsIsEstimate
                      ? 'Odds (est.)'
                      : 'Combined odds'}
                  </div>
                  <div
                    data-testid="stage2-combined-odds"
                    className="text-[16px] sm:text-[18px] font-bold font-mono tabular-nums text-[var(--text)] mt-0.5 truncate"
                  >
                    {liveSummary.unpricedLegsCount && liveSummary.unpricedLegsCount > 0
                      ? 'No price'
                      : fmtOdds(liveSummary.combinedOdds)}
                  </div>
                </div>

                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] break-words">
                    {typeof liveSummary.marketJointHitChancePct === 'number'
                      ? 'Market hit'
                      : 'Model estimate'}
                  </div>
                  <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap min-w-0">
                    <span
                      data-testid="stage2-model-hit"
                      className={`text-[16px] sm:text-[18px] font-bold font-mono tabular-nums ${getModelHitColorClass(
                        modelHitTone
                      )}`}
                    >
                      {typeof liveSummary.marketJointHitChancePct === 'number'
                        ? `${liveSummary.marketJointHitChancePct.toFixed(1)}%`
                        : liveSummary.estimatedHitChancePct !== null
                        ? `${liveSummary.estimatedHitChancePct.toFixed(1)}%`
                        : 'N/A'}
                    </span>
                    {typeof liveSummary.marketJointHitChancePct === 'number' &&
                      liveSummary.estimatedHitChancePct !== null && (
                        <span
                          data-testid="stage2-model-second-opinion"
                          className="text-[11px] font-mono tabular-nums text-[var(--text-2)] whitespace-nowrap"
                        >
                          Model {liveSummary.estimatedHitChancePct.toFixed(1)}%
                        </span>
                      )}
                    {typeof liveSummary.marketJointHitChancePct !== 'number' &&
                      showsPlainProduct &&
                      rawJointPctVal !== null && (
                        <span
                          data-testid="stage2-plain-product"
                          className="text-[11px] font-mono tabular-nums text-[var(--text-2)] whitespace-nowrap"
                        >
                          Plain {rawJointPctVal.toFixed(1)}%
                        </span>
                      )}
                    {hasAnyActiveChange && liveSummary.hitChanceDeltaPctPoints !== null && (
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

              {/* Improved Slip Diff Box (rendered ONLY when the active slip differs from the scanned slip) */}
              {hasSlipModifications && improvedDiffLines.length > 0 && (
                <div
                  data-testid="stage2-improved-slip"
                  className="p-3.5 rounded-[14px] bg-[var(--accent-soft)]/50 border border-[var(--accent)]/35 space-y-2.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 font-display text-[14px] font-bold text-[var(--accent)] min-w-0">
                      <ArrowLeftRight className="w-4 h-4 shrink-0" />
                      <span className="truncate">Improved slip</span>
                    </div>
                    {(onUndoLastAction || onResetSlipChanges) && (
                      <button
                        type="button"
                        onClick={
                          canUndoStage2 && onUndoLastAction
                            ? onUndoLastAction
                            : onResetSlipChanges
                        }
                        data-testid="stage2-undo-btn"
                        className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[12px] font-semibold text-[var(--text)] hover:text-[var(--accent)] flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                      >
                        <Undo2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Undo</span>
                      </button>
                    )}
                  </div>
                  <ul className="space-y-1 text-[12.5px] text-[var(--text)] leading-[1.45] min-w-0">
                    {improvedDiffLines.map((line, i) => (
                      <li key={i} className="break-words">
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>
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
                className="self-start sm:self-center shrink-0 min-h-[44px] px-3.5 rounded-[10px] bg-[var(--surface)] border border-[var(--danger)]/30 text-[var(--text)] hover:text-[var(--accent)] text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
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
          const eff = effectiveByLegId.get(leg.legId)!;
          const vp = getVerdictPresentation(eff.verdict);
          const VerdictIcon = vp.icon;
          const isCantAnalyse = eff.verdict === 'CANT_ANALYSE';
          const isWhyOpen = Boolean(expandedWhy[leg.legId]);
          const isAltsOpen = Boolean(expandedAlts[leg.legId]);
          const isReplacementsOpen = Boolean(expandedReplacements[leg.legId]);
          const leagueDisplay = cleanDisplayText(eff.league || 'League not identified');

          const modelPctVal =
            typeof eff.calibratedProbability === 'number'
              ? Math.max(0, Math.min(100, eff.calibratedProbability * 100))
              : null;
          const needsPctVal =
            eff.hasRealPrice && typeof eff.breakEvenProbability === 'number'
              ? Math.max(0, Math.min(100, eff.breakEvenProbability * 100))
              : null;
          const isFlaggedOriginal = leg.verdict === 'CHANGE' || leg.verdict === 'REMOVE';
          const showAlternativesBox = isFlaggedOriginal && !eff.isSwapped && !isCantAnalyse;
          const otherActiveItems = effectiveState.items.filter(
            (other) => other.legId !== leg.legId && other.active
          );
          const legMatchLabelLower = cleanDisplayText(
            `${leg.homeTeam} vs ${leg.awayTeam}`
          ).toLowerCase();
          const legDayIso = String(leg.kickoffTime || '').slice(0, 10);
          const visibleSameMatchAlternatives = leg.sameMatchAlternatives.filter((alt) => {
            return !otherActiveItems.some((other) => {
              const sameFixture =
                (leg.fixtureId && other.fixtureId && leg.fixtureId === other.fixtureId) ||
                (legMatchLabelLower === other.matchLabel.toLowerCase() &&
                  legDayIso === String(other.kickoffTime || '').slice(0, 10));
              if (!sameFixture || !other.marketCode) return false;
              return (
                alt.marketCode === other.marketCode ||
                marketsContradictOnSameMatch(alt.marketCode, other.marketCode)
              );
            });
          });
          const visibleReplacementLegs = leg.replacementLegs.filter((alt) => {
            return !otherActiveItems.some(
              (other) => other.fixtureId && other.fixtureId === alt.fixtureId
            );
          });
          const filteredOutAllSameMatch =
            leg.sameMatchAlternatives.length > 0 && visibleSameMatchAlternatives.length === 0;
          const noBetterSubReason = filteredOutAllSameMatch
            ? 'Other stored alternatives on this match conflict with another active leg on your slip.'
            : leg.sameMatchNoBetterReason &&
              leg.sameMatchNoBetterReason !== 'No better pick on this match'
            ? leg.sameMatchNoBetterReason
            : null;
          const replacementEmptyMsg =
            leg.replacementLegs.length > 0 && visibleReplacementLegs.length === 0
              ? 'Matching replacement fixtures are already included in your slip.'
              : leg.replacementEmptyReason;
          const showCrossMatchNameDiff =
            eff.isSwapped &&
            eff.swappedAlt &&
            cleanDisplayText(`${leg.homeTeam} vs ${leg.awayTeam}`).toLowerCase() !==
              cleanDisplayText(eff.swappedAlt.matchLabel).toLowerCase();

          return (
            <article
              key={leg.legId}
              className={`p-3.5 sm:p-4 rounded-[16px] border space-y-2.5 min-w-0 max-w-full transition-opacity ${vp.card} ${
                eff.isRemoved ? 'opacity-80' : ''
              }`}
              data-testid={`stage2-leg-${leg.legId}`}
            >
              {/* 1. Teams & League + Colour/Text Verdict Pill */}
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-[14px] font-bold text-[var(--text)] leading-[1.3] break-words min-w-0">
                    {eff.homeTeam} vs {eff.awayTeam}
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

              {/* 2. Plain-Word Pick & Odds / Honest Probability-Only Notice */}
              <div className="space-y-0.5 pt-0.5 min-w-0">
                <div className="flex items-baseline justify-between gap-2 min-w-0 flex-wrap">
                  <span
                    data-testid={`stage2-leg-selection-${leg.legId}`}
                    className="text-[13.5px] font-semibold text-[var(--text)] break-words min-w-0"
                  >
                    {eff.selection}
                  </span>
                  {eff.hasRealPrice && eff.odds !== null ? (
                    <span
                      data-testid={`stage2-leg-odds-${leg.legId}`}
                      className="text-[12.5px] font-mono tabular-nums font-semibold text-[var(--text-2)] shrink-0 whitespace-nowrap"
                    >
                      Odds {eff.odds.toFixed(2)}
                    </span>
                  ) : eff.isSwapped ? (
                    <span
                      data-testid={`stage2-leg-odds-${leg.legId}`}
                      className="text-[11.5px] font-medium text-[var(--medium)] shrink-0 whitespace-nowrap"
                    >
                      Probability only, no price
                    </span>
                  ) : null}
                </div>
                {eff.isSwapped && (
                  <div className="text-[11.5px] text-[var(--accent)] font-medium break-words">
                    {showCrossMatchNameDiff
                      ? cleanDisplayText(
                          `Replaces ${leg.selection} (${leg.homeTeam} vs ${leg.awayTeam})`
                        )
                      : cleanDisplayText(`Replaces ${leg.selection}`)}
                  </div>
                )}
              </div>

              {/* 3. Two-Bar Comparison (Model % vs Needs % only when real price exists) */}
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

                  {eff.hasRealPrice && needsPctVal !== null && eff.odds !== null ? (
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11.5px] min-w-0">
                        <span className="text-[var(--text-2)] truncate">
                          Needs at {eff.odds.toFixed(2)}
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
                      {eff.isSwapped
                        ? 'Probability only, no real price stored for this market.'
                        : 'Add slip odds in the editor to compare break even price.'}
                    </div>
                  )}
                </div>
              )}

              {/* 4. One Short Reason Line */}
              <p
                data-testid={`stage2-leg-reason-${leg.legId}`}
                className={`text-[12.5px] leading-[1.45] break-words min-w-0 ${
                  isCantAnalyse ? 'text-[var(--text-3)]' : 'text-[var(--text-2)]'
                }`}
              >
                {cleanDisplayText(eff.reason)}
              </p>

              {/* 4b. Collapsed Alternatives & Other-Fixture Replacement Accordion */}
              {showAlternativesBox && (
                <div className="space-y-2 pt-0.5 min-w-0">
                  {visibleSameMatchAlternatives.length > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleAlts(leg.legId)}
                        aria-expanded={isAltsOpen}
                        data-testid={`stage2-alts-toggle-${leg.legId}`}
                        className="w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] flex items-center justify-between gap-2 min-w-0"
                      >
                        <span className="truncate">
                          See alternatives ({visibleSameMatchAlternatives.length})
                        </span>
                        {isAltsOpen ? (
                          <ChevronUp className="w-4 h-4 shrink-0 text-[var(--text-2)]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-2)]" />
                        )}
                      </button>

                      {isAltsOpen && (
                        <div
                          data-testid={`stage2-alts-panel-${leg.legId}`}
                          className="space-y-2 pt-0.5 min-w-0"
                        >
                          {visibleSameMatchAlternatives.map((alt) => (
                            <div
                              key={`${leg.legId}_${alt.marketCode}`}
                              data-testid={`stage2-alt-row-${leg.legId}-${alt.marketCode}`}
                              className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2 min-w-0"
                            >
                              <div className="flex items-start justify-between gap-2 min-w-0 flex-wrap">
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="text-[13px] font-semibold text-[var(--text)] break-words">
                                    {cleanDisplayText(alt.selection)}
                                  </div>
                                  <div className="flex items-center gap-2 flex-wrap text-[11.5px] text-[var(--text-2)] tabular-nums">
                                    <span className="font-mono font-semibold text-[var(--text)]">
                                      Model {fmtPct(alt.calibratedProbability)}
                                    </span>
                                    {alt.hasRealPrice && alt.breakEvenProbability !== null && (
                                      <span className="font-mono">
                                        Needs {fmtPct(alt.breakEvenProbability)}
                                      </span>
                                    )}
                                    {alt.isSaferSide && (
                                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-semibold whitespace-nowrap">
                                        Safer side
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="text-right shrink-0">
                                  {alt.hasRealPrice && alt.odds !== null ? (
                                    <span className="text-[12.5px] font-mono font-bold tabular-nums text-[var(--accent)] whitespace-nowrap">
                                      Odds {alt.odds.toFixed(2)}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
                                      Probability only, no price
                                    </span>
                                  )}
                                </div>
                              </div>

                              <p className="text-[12px] text-[var(--text-2)] leading-[1.4] break-words">
                                {cleanDisplayText(alt.reason)}
                              </p>

                              {onSwapLeg && (
                                <button
                                  type="button"
                                  onClick={() => onSwapLeg(leg.legId, alt)}
                                  data-testid={`stage2-swap-btn-${leg.legId}-${alt.marketCode}`}
                                  className="w-full sm:w-auto min-h-[44px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                                  <span>Swap</span>
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2 min-w-0">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--text)] break-words">
                          No better pick on this match
                        </div>
                        {noBetterSubReason && (
                          <p className="text-[11.5px] text-[var(--text-2)] break-words">
                            {cleanDisplayText(noBetterSubReason)}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleReplacements(leg.legId)}
                        aria-expanded={isReplacementsOpen}
                        data-testid={`stage2-find-replacement-${leg.legId}`}
                        className="w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] hover:text-[var(--accent)] flex items-center justify-between gap-2 min-w-0"
                      >
                        <span className="truncate">Find a replacement leg</span>
                        {isReplacementsOpen ? (
                          <ChevronUp className="w-4 h-4 shrink-0 text-[var(--text-2)]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-2)]" />
                        )}
                      </button>

                      {isReplacementsOpen && (
                        <div
                          data-testid={`stage2-replacements-panel-${leg.legId}`}
                          className="space-y-2 pt-1 min-w-0"
                        >
                          {visibleReplacementLegs.length > 0 ? (
                            visibleReplacementLegs.map((alt) => (
                              <div
                                key={`${leg.legId}_${alt.fixtureId}_${alt.marketCode}`}
                                data-testid={`stage2-replacement-row-${leg.legId}-${alt.marketCode}`}
                                className="p-3 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] space-y-2 min-w-0"
                              >
                                <div className="flex items-start justify-between gap-2 min-w-0 flex-wrap">
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="text-[11.5px] text-[var(--text-2)] break-words">
                                      {cleanDisplayText(alt.matchLabel)} · {cleanDisplayText(alt.league)}
                                    </div>
                                    <div className="text-[13px] font-semibold text-[var(--text)] break-words">
                                      {cleanDisplayText(alt.selection)}
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap text-[11.5px] text-[var(--text-2)] tabular-nums">
                                      <span className="font-mono font-semibold text-[var(--text)]">
                                        Model {fmtPct(alt.calibratedProbability)}
                                      </span>
                                      {alt.hasRealPrice && alt.breakEvenProbability !== null && (
                                        <span className="font-mono">
                                          Needs {fmtPct(alt.breakEvenProbability)}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {alt.hasRealPrice && alt.odds !== null && (
                                    <span className="text-[12.5px] font-mono font-bold tabular-nums text-[var(--accent)] shrink-0 whitespace-nowrap">
                                      Odds {alt.odds.toFixed(2)}
                                    </span>
                                  )}
                                </div>

                                <p className="text-[12px] text-[var(--text-2)] leading-[1.4] break-words">
                                  {cleanDisplayText(alt.reason)}
                                </p>

                                {onSwapLeg && (
                                  <button
                                    type="button"
                                    onClick={() => onSwapLeg(leg.legId, alt)}
                                    data-testid={`stage2-swap-btn-${leg.legId}-${alt.marketCode}`}
                                    className="w-full sm:w-auto min-h-[44px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                                  >
                                    <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                                    <span>Swap</span>
                                  </button>
                                )}
                              </div>
                            ))
                          ) : (
                            <div
                              data-testid={`stage2-no-replacement-${leg.legId}`}
                              className="p-2.5 rounded-[10px] bg-[var(--surface)] text-[12px] text-[var(--text-2)] space-y-0.5 break-words"
                            >
                              <div className="font-semibold text-[var(--text)]">
                                No lower risk replacement found today
                              </div>
                              {replacementEmptyMsg && (
                                <p>{cleanDisplayText(replacementEmptyMsg)}</p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 5. "Why" Expander Row + State Text + Undo / Remove / Keep Toggle */}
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

                  {eff.isSwapped ? (
                    <div className="flex items-center gap-2 min-w-0 flex-wrap justify-end">
                      <span
                        data-testid={`stage2-leg-state-${leg.legId}`}
                        className="text-[11.5px] font-medium text-[var(--accent)] whitespace-nowrap"
                      >
                        Swapped on slip
                      </span>
                      {onUndoLegSwap && (
                        <button
                          type="button"
                          onClick={() => onUndoLegSwap(leg.legId)}
                          data-testid={`stage2-leg-undo-${leg.legId}`}
                          className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12px] font-semibold text-[var(--text)] hover:text-[var(--accent)] flex items-center gap-1.5 shrink-0"
                        >
                          <Undo2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Undo</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0 flex-wrap justify-end">
                      <span
                        data-testid={`stage2-leg-state-${leg.legId}`}
                        className={`text-[11.5px] font-medium whitespace-nowrap ${
                          eff.isRemoved ? 'text-[var(--danger)]' : 'text-[var(--text-2)]'
                        }`}
                      >
                        {eff.isRemoved ? 'Removed from slip' : 'In slip'}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleToggleLeg(leg.legId)}
                        data-testid={`stage2-leg-toggle-${leg.legId}`}
                        className={`min-h-[44px] px-3 rounded-[10px] border text-[12px] font-semibold flex items-center gap-1.5 max-w-full shrink-0 transition-colors ${
                          eff.isRemoved
                            ? 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)]'
                            : 'bg-[var(--danger-soft)]/60 border-[var(--danger)]/35 text-[var(--danger)] hover:bg-[var(--danger-soft)]'
                        }`}
                      >
                        <span className="truncate">
                          {eff.isRemoved ? 'Keep in slip' : 'Remove from slip'}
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
                  {!eff.isSwapped && leg.valueComparisonLine && (
                    <div className="text-[var(--text)] font-medium break-words">
                      Price check: {cleanDisplayText(leg.valueComparisonLine)}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">League base &amp; lift</div>
                      <div className="font-mono font-semibold text-[var(--text)] tabular-nums truncate">
                        {fmtPct(eff.baseRate)} ({fmtSignedPts(eff.lift !== null ? eff.lift * 100 : null)})
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">Tier &amp; quality</div>
                      <div className="font-mono font-semibold text-[var(--text)] tabular-nums truncate">
                        {eff.tier || 'LOW'} · {leg.dataQualityScore !== null ? `${Math.round(leg.dataQualityScore * 100)}%` : 'N/A'}
                      </div>
                    </div>
                    {eff.hasRealPrice && (
                      <>
                        <div className="min-w-0">
                          <div className="text-[10.5px] text-[var(--text-3)]">Fair odds</div>
                          <div className="font-mono font-semibold text-[var(--text)] tabular-nums truncate">
                            {fmtOdds(eff.breakEvenOdds)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10.5px] text-[var(--text-3)]">Return vs price</div>
                          <div
                            className={`font-mono font-semibold tabular-nums truncate ${
                              eff.ev !== null && eff.ev >= 0
                                ? 'text-[var(--accent)]'
                                : eff.ev !== null
                                ? 'text-[var(--danger)]'
                                : 'text-[var(--text-2)]'
                            }`}
                          >
                            {fmtEv(eff.ev)}
                          </div>
                        </div>
                      </>
                    )}
                    <div className="col-span-2 sm:col-span-2 min-w-0">
                      <div className="text-[10.5px] text-[var(--text-3)]">Head to head</div>
                      <div className="font-medium text-[var(--text)] break-words">
                        {cleanDisplayText(leg.h2hEffect || 'Neutral')}
                      </div>
                    </div>
                  </div>

                  {(leg.teamNewsPending || (!eff.isSwapped && leg.riskFlags.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 min-w-0">
                      {leg.teamNewsPending && (
                        <span className="px-2 py-0.5 rounded-[6px] bg-[var(--medium-soft)] text-[var(--medium)] text-[11px] font-medium">
                          Team news pending
                        </span>
                      )}
                      {!eff.isSwapped &&
                        leg.riskFlags.map((flag, idx) => (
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

      {/* Sticky Bottom Action Bar (at least 44px tall for thumbs) */}
      {(showSafer || hasSlipModifications || onRescan) && (
        <div
          data-testid="stage2-sticky-bar"
          className="fixed left-0 right-0 bottom-[calc(62px+max(16px,env(safe-area-inset-bottom,0px)))] md:sticky md:bottom-3 z-30 px-4 md:px-0 pointer-events-none"
        >
          <div className="max-w-[430px] md:max-w-full mx-auto bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--line)] rounded-[14px] p-2 shadow-lg flex items-center gap-2 pointer-events-auto min-w-0">
            {hasSlipModifications ? (
              <button
                type="button"
                onClick={onResetSlipChanges ?? (() => onChangeToggles({}))}
                data-testid="sticky-reset-slip-btn"
                className="flex-1 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] text-[var(--text)] text-[13px] font-semibold flex items-center justify-center gap-1.5 min-w-0"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span className="truncate">Reset slip</span>
              </button>
            ) : showSafer ? (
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
            ) : null}

            {onRescan && (
              <button
                type="button"
                onClick={onRescan}
                data-testid="sticky-rescan-btn"
                className={`${
                  showSafer || hasSlipModifications ? 'shrink-0 px-4' : 'flex-1 px-4'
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
                  loading="lazy"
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
