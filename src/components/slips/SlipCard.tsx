'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Copy,
  Check,
  Share2,
  Bookmark,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldCheck,
  PlusCircle,
  RotateCcw,
  ExternalLink,
  Shield,
  TrendingUp,
  CheckCircle2,
} from 'lucide-react';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { BOLD_LEG_CONFIG } from '@/lib/tiers';
import {
  addBoldLegToSlip,
  formatOddsNumber,
  makeSlipSafer,
  pickBestBoldLegToAdd,
  pushSlipOddsUp,
  removeBoldLegsFromSlip,
} from '@/lib/slips/slipProbability';
import type { BuiltSlip, SlipCalibrationLegRow, SlipCandidateLeg } from '@/lib/slips/types';

interface SlipCardProps {
  slip: BuiltSlip;
  bestPriceComparison: boolean;
  isSaved: boolean;
  onSaveSlip: (slip: BuiltSlip) => void;
  isTracked?: boolean;
  isTracking?: boolean;
  onTrackSlip?: (slip: BuiltSlip) => void;
  fixtureAlternatives?: SlipCandidateLeg[];
  boldCandidates?: SlipCandidateLeg[];
  calibrationRows?: SlipCalibrationLegRow[];
  onUpdateSlip?: (updated: BuiltSlip, previousSlipId?: string) => void;
}

function formatLocalKickoff(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Scheduled';
  const day = d.toLocaleDateString([], { weekday: 'short' });
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return cleanDisplayText(`${day} ${time}`);
}

function getRiskLabel(slip: BuiltSlip): string {
  if (slip.riskLevel === 'bold' || slip.style === 'bold') return 'Risky';
  if (slip.riskLevel === 'balanced' || slip.style === 'balanced') return 'Balanced';
  return 'Lower risk';
}

function getTierDisplayLabel(tier: SlipCandidateLeg['confidenceTier']): string {
  if (tier === 'HIGH') return 'High';
  if (tier === 'LOW') return 'Low';
  return 'Medium';
}

function formatBuilderComparisonLine(leg: SlipCandidateLeg, targetOdds: number): string {
  const ref = leg.fixturesPickRef;
  if (ref && ref.selection) {
    const fxSel = cleanDisplayText(ref.selection);
    const fxPct = Math.round(ref.calibratedProbability * 100);
    const bSel = cleanDisplayText(leg.selection);
    const bPct = Math.round(leg.calibratedProbability * 100);
    const targetStr =
      targetOdds >= 100
        ? Math.round(targetOdds).toLocaleString('en-US')
        : targetOdds.toFixed(2);
    const reason =
      leg.calibratedProbability > ref.calibratedProbability + 0.005
        ? `safer for a ${targetStr} slip`
        : `better odds fit for a ${targetStr} slip`;
    return `Fixtures pick: ${fxSel} \u00b7 ${fxPct}%  \u2192  Builder: ${bSel} \u00b7 ${bPct}% (${reason})`;
  }
  return cleanDisplayText(
    leg.alternateReason || 'Builder pick chosen from all markets for target slip'
  );
}

export function formatSlipAsPlainText(slip: BuiltSlip): string {
  const lines: string[] = [];
  const variantTag = slip.variantLabel ? ` [${slip.variantLabel}]` : '';
  lines.push(`Calibrall Slip ${slip.rank}${variantTag} (${getRiskLabel(slip)})`);
  if (slip.summaryLine) {
    lines.push(cleanDisplayText(slip.summaryLine));
  }
  const isBookableSlip = slip.isBookable !== false && !slip.includesModelFairOdds;
  const slipOddsLabel =
    slip.oddsSourceLabel ||
    (isBookableSlip ? 'Bookmaker price' : 'Fair odds (no live price)');
  const rangeTxt =
    slip.hitChanceRangePct && slip.hitChanceRangePct.length === 2
      ? ` (${slip.hitChanceRangePct[0].toFixed(1)}% to ${slip.hitChanceRangePct[1].toFixed(1)}%)`
      : '';
  lines.push(
    `Combined odds: ${formatOddsNumber(slip.combinedOdds)} (${slipOddsLabel}${
      isBookableSlip ? '' : ' - Not bookable'
    }) | Hit chance: ${slip.estimatedHitChancePct.toFixed(
      slip.estimatedHitChancePct < 1 ? 2 : 1
    )}%${rangeTxt} | ${slip.legsCount} ${slip.legsCount === 1 ? 'leg' : 'legs'}`
  );
  if (slip.locksAtText) {
    lines.push(cleanDisplayText(slip.locksAtText));
  }
  if (slip.startsSoonNotice) {
    lines.push(cleanDisplayText(slip.startsSoonNotice));
  }
  if (slip.bandTradeoffText) {
    lines.push(`Band trade off: ${cleanDisplayText(slip.bandTradeoffText)}`);
  }
  if (slip.closestLabel) {
    lines.push(cleanDisplayText(slip.closestLabel));
  }
  if (!isBookableSlip) {
    const fairTotalText = formatOddsNumber(slip.fairTotalOdds ?? slip.combinedOdds);
    lines.push(
      cleanDisplayText(
        slip.modelFairWarning ||
          `Play only if your bookmaker offers at least ${fairTotalText}. Lower than that is not worth it.`
      )
    );
  }
  lines.push('');
  slip.legs.forEach((leg, idx) => {
    const isWeakest =
      leg.matchId === slip.weakestLegMatchId && leg.marketCode === slip.weakestLegMarketCode;
    const isBoldLeg = Boolean(
      leg.isBold || leg.isAddedBoldLeg || leg.calibratedProbability < 0.60
    );
    const tierText = getTierDisplayLabel(leg.confidenceTier);
    const sourceTag = leg.isAlternate ? ' [Builder pick]' : '';
    lines.push(
      `${idx + 1}. ${cleanDisplayText(leg.matchLabel)} (${cleanDisplayText(
        leg.competitionName
      )}, ${formatLocalKickoff(leg.kickoffTime)})`
    );
    lines.push(
      `   Pick: ${cleanDisplayText(leg.selection)} (${cleanDisplayText(
        leg.marketScope || leg.marketName
      )})${sourceTag}`
    );
    if (leg.isAlternate) {
      lines.push(`   ${formatBuilderComparisonLine(leg, slip.targetOdds)}`);
    }
    const isRealLeg = leg.oddsSourceType === 'real_bookmaker';
    const legSourceLabel =
      leg.oddsSourceLabel ||
      (isRealLeg ? 'Bookmaker price' : 'Fair odds (no live price)');
    const minFairPrice =
      leg.minimumRequiredOdds ??
      (leg.calibratedProbability > 0
        ? Math.round((1 / leg.calibratedProbability) * 100) / 100
        : leg.decimalOdds);
    const bookLabel = isRealLeg
      ? `${legSourceLabel} - ${cleanDisplayText(leg.bookmakerName)}${
          leg.derivedFrom1X2 ? ' [Derived from 1X2 (approximate)]' : ''
        }${leg.isStalePrice ? ' [Stale (>6h)]' : ''}`
      : `${legSourceLabel} - Min price: ${minFairPrice.toFixed(2)}`;
    lines.push(
      `   Price: ${leg.decimalOdds.toFixed(2)} (${bookLabel}, ${cleanDisplayText(
        leg.priceAgeLabel
      )}) | Prob: ${(leg.calibratedProbability * 100).toFixed(1)}% (${cleanDisplayText(
        leg.probabilitySourceLabel ||
          (isRealLeg ? 'same as fixtures' : 'model estimate, no market price')
      )}) | Tier: ${tierText}${
        leg.isSpeculative ? ' [Speculative]' : ''
      }${leg.marketGroup === 'goal_runs' ? ' [Goal runs]' : ''}${
        leg.passedBacktest === false && leg.marketGroup !== 'goal_runs'
          ? ' [Unvalidated market]'
          : ''
      }${isBoldLeg ? ' [Risky]' : ''}${leg.isExperimental ? ' [Experimental]' : ''}${
        isWeakest ? ' [Weakest leg]' : ''
      }`
    );
    lines.push(`   Why: ${cleanDisplayText(leg.oneLineWhy)}`);
  });
  lines.push('');
  if (slip.correlationBreakdownText) lines.push(cleanDisplayText(slip.correlationBreakdownText));
  if (slip.marginBreakdownText) lines.push(cleanDisplayText(slip.marginBreakdownText));
  if (slip.winFrequencyNote) lines.push(cleanDisplayText(slip.winFrequencyNote));
  lines.push(cleanDisplayText(slip.honestNotice));
  lines.push(cleanDisplayText(slip.responsibleFooter));
  return lines.join('\n');
}

function BookmakerComparisonToggle({ leg }: { leg: SlipCandidateLeg }) {
  const [expanded, setExpanded] = useState(false);
  if (!leg.bookmakerQuotes || leg.bookmakerQuotes.length <= 1) return null;

  return (
    <div className="pt-1.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
      >
        <span>
          {expanded
            ? 'Hide bookmaker prices'
            : `Compare ${leg.bookmakerQuotes.length} stored bookmakers`}
        </span>
        {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {expanded && (
        <div className="mt-1.5 rounded-[10px] bg-[var(--bg)] border border-[var(--line)] divide-y divide-[var(--line)] overflow-hidden">
          {leg.bookmakerQuotes.map((q, idx) => (
            <div
              key={`${q.bookmaker}_${idx}`}
              className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
            >
              <div className="min-w-0">
                <span className="font-medium text-[var(--text)] truncate block">
                  {cleanDisplayText(q.bookmaker)}
                </span>
                <span className="text-[10px] text-[var(--text-3)]">
                  {cleanDisplayText(q.ageLabel)}
                  {q.derivedFrom1X2 ? ' · Derived from 1X2 (approximate)' : ''}
                  {(q.isStalePrice || q.isStale) ? ' · Stale (>6h)' : ''}
                </span>
              </div>
              <span
                className={`font-bold tabular-nums shrink-0 ${
                  idx === 0 ? 'text-[var(--accent)]' : 'text-[var(--text-2)]'
                }`}
              >
                {q.decimalOdds.toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SlipCard({
  slip,
  bestPriceComparison,
  isSaved,
  onSaveSlip,
  isTracked = false,
  isTracking = false,
  onTrackSlip,
  fixtureAlternatives = [],
  boldCandidates = [],
  calibrationRows,
  onUpdateSlip,
}: SlipCardProps) {
  const [copied, setCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [boldNote, setBoldNote] = useState<string | null>(slip.boldDeltaText ?? null);

  useEffect(() => {
    setBoldNote(slip.boldDeltaText ?? null);
  }, [slip.slipId, slip.boldDeltaText]);

  const addedBoldCount = slip.legs.filter((l) => l.isAddedBoldLeg).length;
  const totalBoldCount = slip.legs.filter(
    (l) => l.isAddedBoldLeg || l.isBold || l.calibratedProbability < 0.60
  ).length;
  const nextBoldPreview =
    onUpdateSlip && totalBoldCount < BOLD_LEG_CONFIG.maxAddedBoldLegs
      ? pickBestBoldLegToAdd(slip, boldCandidates)
      : null;

  const saferPreview =
    onUpdateSlip && fixtureAlternatives.length > 0
      ? makeSlipSafer(slip, fixtureAlternatives, calibrationRows, slip.createdAt)
      : null;
  const pushOddsPreview =
    onUpdateSlip && fixtureAlternatives.length > 0
      ? pushSlipOddsUp(slip, fixtureAlternatives, calibrationRows, slip.createdAt)
      : null;

  const handleMakeSafer = () => {
    if (!onUpdateSlip || !saferPreview) return;
    onUpdateSlip(saferPreview, slip.slipId);
  };

  const handlePushOddsUp = () => {
    if (!onUpdateSlip || !pushOddsPreview) return;
    onUpdateSlip(pushOddsPreview, slip.slipId);
  };

  const handleAddBoldLeg = () => {
    if (!onUpdateSlip) return;
    const updated = addBoldLegToSlip(slip, boldCandidates, calibrationRows);
    if (!updated) {
      setBoldNote('No matching risky leg (50% to 62%) available under active filters');
      return;
    }
    setBoldNote(updated.boldDeltaText ?? null);
    onUpdateSlip(updated, slip.slipId);
  };

  const handleRemoveBoldLegs = () => {
    if (!onUpdateSlip) return;
    const updated = removeBoldLegsFromSlip(slip, calibrationRows);
    setBoldNote(null);
    onUpdateSlip(updated, slip.slipId);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatSlipAsPlainText(slip));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleShare = async () => {
    const text = formatSlipAsPlainText(slip);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Calibrall Slip ${slip.rank} (${formatOddsNumber(slip.combinedOdds)})`,
          text,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareFeedback('Copied to share');
      setTimeout(() => setShareFeedback(null), 1800);
    } catch {
      setShareFeedback(null);
    }
  };

  const isBookableSlip = slip.isBookable !== false && !slip.includesModelFairOdds;
  const slipOddsLabel =
    slip.oddsSourceLabel ||
    (isBookableSlip ? 'Bookmaker price' : 'Fair odds (no live price)');
  const fairTotalDisplay = formatOddsNumber(slip.fairTotalOdds ?? slip.combinedOdds);
  const fairWarningMessage =
    slip.modelFairWarning ||
    `Play only if your bookmaker offers at least ${fairTotalDisplay}. Lower than that is not worth it.`;

  return (
    <article className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3.5">
      {/* Plain-English top summary line */}
      {slip.summaryLine && (
        <div className="rounded-[12px] px-3 py-2 bg-[var(--accent-soft)]/50 border border-[var(--accent)]/30 text-[12.5px] font-semibold text-[var(--text)] leading-[1.4]">
          {cleanDisplayText(slip.summaryLine)}
        </div>
      )}

      {/* Header summary */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-display text-[15px] font-bold text-[var(--text)]">
              {slip.variantLabel ? cleanDisplayText(slip.variantLabel) : `Slip ${slip.rank}`}
            </span>
            <span className="px-2 py-0.5 rounded-[8px] text-[10.5px] font-semibold bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)]">
              {getRiskLabel(slip)}
            </span>
            <span className="px-2 py-0.5 rounded-[8px] text-[10.5px] font-semibold bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)] tabular-nums">
              {slip.legsCount} {slip.legsCount === 1 ? 'leg' : 'legs'}
            </span>
            <span
              className={`px-2 py-0.5 rounded-[8px] text-[10.5px] font-bold border ${
                isBookableSlip
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                  : 'bg-[var(--medium-soft)] border-[var(--medium)]/40 text-[var(--medium)]'
              }`}
            >
              {slipOddsLabel}
            </span>
            {!isBookableSlip && (
              <span className="px-2 py-0.5 rounded-[8px] text-[10.5px] font-bold bg-[var(--surface-2)] border border-[var(--medium)]/40 text-[var(--medium)]">
                Not bookable
              </span>
            )}
            {slip.isBestForTarget && !slip.isClosestFallback && (
              <span className="px-2 py-0.5 rounded-[8px] text-[10.5px] font-bold bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)]">
                Best for target
              </span>
            )}
            {slip.isClosestFallback && slip.closestLabel && (
              <span className="px-2 py-0.5 rounded-[8px] text-[10.5px] font-semibold bg-[var(--medium-soft)] border border-[var(--medium)]/35 text-[var(--medium)]">
                {cleanDisplayText(slip.closestLabel)}
              </span>
            )}
          </div>

          <div className="text-[12px] text-[var(--text-2)] flex items-center gap-x-2.5 gap-y-0.5 flex-wrap">
            <span className="font-semibold text-[var(--accent)] tabular-nums">
              Hit chance{' '}
              {slip.estimatedHitChancePct.toFixed(slip.estimatedHitChancePct < 1 ? 2 : 1)}%
              {slip.hitChanceRangePct && slip.hitChanceRangePct.length === 2
                ? ` (${slip.hitChanceRangePct[0].toFixed(1)}% to ${slip.hitChanceRangePct[1].toFixed(1)}%)`
                : ''}
            </span>
            <span>{cleanDisplayText(slip.targetProximityLabel)}</span>
          </div>

          {slip.locksAtText && (
            <div className="text-[11px] font-medium text-[var(--text-2)] flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>{cleanDisplayText(slip.locksAtText)}</span>
            </div>
          )}

          {slip.weakestLegLabel && (
            <div className="text-[11px] text-[var(--text-3)]">
              Weakest leg: <span className="font-semibold text-[var(--text-2)]">{cleanDisplayText(slip.weakestLegLabel)}</span>
            </div>
          )}

          {slip.bandTradeoffText && (
            <div className="text-[11px] font-medium text-[var(--text-2)] tabular-nums">
              Trade off: {cleanDisplayText(slip.bandTradeoffText)}
            </div>
          )}
          {slip.closestWarningText && (
            <div className="text-[11px] font-semibold text-[var(--medium)]">
              {cleanDisplayText(slip.closestWarningText)}
            </div>
          )}
          {slip.calibrationMessage && (
            <div className="text-[10.5px] text-[var(--text-3)]">
              {cleanDisplayText(slip.calibrationMessage)}
            </div>
          )}
        </div>

        <div className="text-right shrink-0">
          <div className="text-[10.5px] uppercase tracking-wide text-[var(--text-3)] font-semibold">
            {isBookableSlip ? 'Total odds' : 'Fair total odds'}
          </div>
          <div className="font-display text-[22px] font-bold text-[var(--text)] tabular-nums leading-tight">
            {formatOddsNumber(slip.combinedOdds)}
          </div>
          <div
            className={`text-[10px] font-semibold ${
              isBookableSlip ? 'text-[var(--accent)]' : 'text-[var(--medium)]'
            }`}
          >
            {slipOddsLabel}
          </div>
        </div>
      </div>

      {/* Kickoff within 30 minutes warning notice */}
      {slip.startsSoonNotice && (
        <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/45 flex items-start gap-2 text-[12px] font-semibold text-[var(--text)]">
          <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
          <span>{cleanDisplayText(slip.startsSoonNotice)}</span>
        </div>
      )}

      {/* High target / lottery warning banner */}
      {(slip.winFrequencyNote || slip.lotteryWarning || slip.bookmakerCapNote) && (
        <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/35 space-y-1 text-[11.5px] text-[var(--text)]">
          {slip.winFrequencyNote && (
            <div className="font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
              <span>{slip.winFrequencyNote}</span>
            </div>
          )}
          {slip.lotteryWarning && (
            <div className="text-[var(--text-2)] pl-6">{slip.lotteryWarning}</div>
          )}
          {slip.bookmakerCapNote && (
            <div className="text-[11px] text-[var(--text-3)] pl-6">{slip.bookmakerCapNote}</div>
          )}
        </div>
      )}

      {/* Model fair warning banner */}
      {!isBookableSlip && (
        <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/45 flex items-start gap-2 text-[12px] font-semibold text-[var(--text)]">
          <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
          <span className="leading-[1.45]">{fairWarningMessage}</span>
        </div>
      )}

      {/* Adjust this slip: Make it safer / Push odds up */}
      {onUpdateSlip && (
        <div className="rounded-[12px] p-2.5 bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleMakeSafer}
              disabled={!saferPreview}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[9px] border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] text-[11.5px] font-semibold disabled:opacity-45 touch-press"
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Make it safer</span>
            </button>

            <button
              type="button"
              onClick={handlePushOddsUp}
              disabled={!pushOddsPreview}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[9px] border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--bg)] text-[11.5px] font-semibold disabled:opacity-45 touch-press"
            >
              <TrendingUp className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
              <span>Push odds up</span>
            </button>
          </div>

          {slip.mutationDelta ? (
            <div className="text-[11px] font-medium text-[var(--text)] tabular-nums leading-[1.4]">
              {cleanDisplayText(
                `${
                  slip.mutationDelta.action === 'make_safer' ? 'Made safer' : 'Pushed odds up'
                } (${slip.mutationDelta.fromLabel} to ${slip.mutationDelta.toLabel}): Hit chance ${slip.mutationDelta.beforeHitChancePct.toFixed(
                  1
                )}% to ${slip.mutationDelta.afterHitChancePct.toFixed(
                  1
                )}%, odds ${formatOddsNumber(slip.mutationDelta.beforeOdds)} to ${formatOddsNumber(
                  slip.mutationDelta.afterOdds
                )} (correlation updated)`
              )}
            </div>
          ) : (
            <div className="text-[10.5px] text-[var(--text-3)]">
              {saferPreview || pushOddsPreview
                ? 'Swap a leg on the same match to shift hit chance or total odds with correlation recalculated.'
                : 'No stronger or higher odds alternative available on the same fixtures under active filters.'}
            </div>
          )}
        </div>
      )}

      {/* Risky-only add-on leg controls + live delta */}
      {onUpdateSlip && (slip.riskLevel === 'bold' || slip.style === 'bold') && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] px-3 py-2 bg-[var(--surface-2)] border border-[var(--line)]">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleAddBoldLeg}
              disabled={!nextBoldPreview || totalBoldCount >= BOLD_LEG_CONFIG.maxAddedBoldLegs}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[8px] border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] text-[11.5px] font-semibold disabled:opacity-45 touch-press"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Add a risky leg</span>
            </button>

            {addedBoldCount > 0 && (
              <button
                type="button"
                onClick={handleRemoveBoldLegs}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] text-[11.5px] font-semibold touch-press"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Remove added risky legs</span>
              </button>
            )}
          </div>

          <div className="text-[11px] font-medium text-[var(--text-2)] tabular-nums">
            {boldNote ||
              (totalBoldCount >= BOLD_LEG_CONFIG.maxAddedBoldLegs
                ? `Limit ${BOLD_LEG_CONFIG.maxAddedBoldLegs} risky legs reached`
                : nextBoldPreview
                ? `Next risky leg: +${nextBoldPreview.decimalOdds.toFixed(2)}`
                : 'No risky leg (50% to 62%) matches active filters')}
          </div>
        </div>
      )}

      {/* Legs */}
      <div className="space-y-2.5">
        {slip.legs.map((leg, idx) => {
          const isWeakest =
            leg.matchId === slip.weakestLegMatchId &&
            leg.marketCode === slip.weakestLegMarketCode;
          const isBoldLeg = Boolean(
            leg.isBold || leg.isAddedBoldLeg || leg.calibratedProbability < 0.60
          );
          const isAlternateLeg = Boolean(leg.isAlternate);
          const isGoalRunsLeg = leg.marketGroup === 'goal_runs';
          const isUnvalidatedMarket = leg.passedBacktest === false && !isGoalRunsLeg;
          const tierLabel = getTierDisplayLabel(leg.confidenceTier);

          return (
            <div
              key={`${leg.matchId}_${leg.marketCode}_${idx}`}
              className={`rounded-[14px] p-3 border space-y-2 ${
                isWeakest
                  ? 'bg-[var(--medium-soft)]/45 border-[var(--medium)]/40'
                  : 'bg-[var(--surface-2)]/70 border-[var(--line)]'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 min-w-0 text-[11px] text-[var(--text-3)]">
                  <span className="min-w-0 flex-1 truncate">
                    {cleanDisplayText(leg.competitionName)}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums shrink-0 whitespace-nowrap">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>{formatLocalKickoff(leg.kickoffTime)}</span>
                  </span>
                </div>

                <div className="flex min-w-0">
                  <div className="min-w-0 flex-1 text-[13.5px] font-semibold leading-[1.3] text-[var(--text)] line-clamp-2 break-words">
                    {cleanDisplayText(leg.matchLabel)}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {isAlternateLeg && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)] whitespace-nowrap">
                      Builder pick
                    </span>
                  )}
                  {leg.confidenceTier === 'LOW' && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/50 text-[var(--medium)] whitespace-nowrap">
                      Low tier
                    </span>
                  )}
                  {leg.isSpeculative && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/50 text-[var(--medium)] whitespace-nowrap">
                      Speculative
                    </span>
                  )}
                  {isGoalRunsLeg && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/50 text-[var(--medium)] whitespace-nowrap">
                      Goal runs
                    </span>
                  )}
                  {isUnvalidatedMarket && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/50 text-[var(--medium)] whitespace-nowrap">
                      Unvalidated market
                    </span>
                  )}
                  {isBoldLeg && leg.confidenceTier !== 'LOW' && !leg.isSpeculative && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/50 text-[var(--medium)] whitespace-nowrap">
                      Risky
                    </span>
                  )}
                  {leg.isExperimental && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)] whitespace-nowrap">
                      Experimental
                    </span>
                  )}
                  {isWeakest && (
                    <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)] whitespace-nowrap">
                      Weakest leg
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-[6px] text-[10px] font-bold border whitespace-nowrap ${
                      leg.confidenceTier === 'HIGH'
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                        : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                    }`}
                  >
                    {tierLabel}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 bg-[var(--bg)]/60 rounded-[10px] px-2.5 py-2 border border-[var(--line)]">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-bold text-[var(--text)]">
                    {cleanDisplayText(leg.selection)}
                  </div>
                  <div className="text-[11px] text-[var(--text-2)]">
                    {cleanDisplayText(leg.marketScope || leg.marketName)}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[14px] font-bold text-[var(--text)] tabular-nums">
                    {leg.decimalOdds.toFixed(2)}
                  </div>
                  <div className="text-[10.5px] text-[var(--accent)] font-semibold tabular-nums">
                    Prob {(leg.calibratedProbability * 100).toFixed(1)}%
                  </div>
                  {leg.oddsSourceType !== 'real_bookmaker' && (
                    <div className="text-[10px] font-semibold text-[var(--medium)] tabular-nums">
                      Min price:{' '}
                      {(
                        leg.minimumRequiredOdds ??
                        (leg.calibratedProbability > 0
                          ? Math.round((1 / leg.calibratedProbability) * 100) / 100
                          : leg.decimalOdds)
                      ).toFixed(2)}
                    </div>
                  )}
                </div>
              </div>

              {isAlternateLeg && (
                <div className="text-[11px] font-medium text-[var(--text-2)] leading-[1.4]">
                  {formatBuilderComparisonLine(leg, slip.targetOdds)}
                </div>
              )}

              <div className="text-[11px] text-[var(--text-2)] flex items-center justify-between gap-x-2.5 gap-y-0.5 flex-wrap">
                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {leg.oddsSourceType === 'real_bookmaker' ? (
                    <>
                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[var(--accent)] font-semibold text-[10.5px]">
                        {leg.oddsSourceLabel || 'Bookmaker price'}
                      </span>
                      <span className="font-semibold text-[var(--text)]">
                        {cleanDisplayText(leg.bookmakerName)}
                      </span>
                      <span>{cleanDisplayText(leg.priceAgeLabel)}</span>
                      {leg.derivedFrom1X2 && (
                        <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text-2)] font-semibold text-[10px]">
                          Derived from 1X2 (approximate)
                        </span>
                      )}
                      {leg.isStalePrice && (
                        <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)] font-semibold text-[10px]">
                          Stale (&gt;6h)
                        </span>
                      )}
                      {typeof leg.overround === 'number' && leg.overround > 0 && (
                        <span className="tabular-nums text-[var(--text-3)]">
                          Book {(leg.overround * 100).toFixed(1)}%
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--medium-soft)] border border-[var(--medium)]/35 text-[var(--medium)] font-semibold text-[10.5px]">
                        {leg.oddsSourceLabel || 'Fair odds (no live price)'}
                      </span>
                      <span className="font-semibold text-[var(--text)] tabular-nums">
                        Min price:{' '}
                        {(
                          leg.minimumRequiredOdds ??
                          (leg.calibratedProbability > 0
                            ? Math.round((1 / leg.calibratedProbability) * 100) / 100
                            : leg.decimalOdds)
                        ).toFixed(2)}
                      </span>
                    </>
                  )}
                </span>

                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums text-[var(--text-3)]">
                  <span>
                    {leg.oddsSourceType === 'real_bookmaker'
                      ? cleanDisplayText(leg.probabilitySourceLabel || 'same as fixtures')
                      : 'Model estimate · not bookable'}
                  </span>
                </span>
              </div>

              {leg.teamNewsLowered && leg.teamNewsNote && (
                <div className="text-[10.5px] text-[var(--medium)]">
                  {cleanDisplayText(leg.teamNewsNote)}
                </div>
              )}

              <div className="flex items-end justify-between gap-2">
                <p className="text-[11.5px] leading-[1.45] text-[var(--text-2)] flex-1">
                  {cleanDisplayText(leg.oneLineWhy)}
                </p>
                <Link
                  href={`/matches/${leg.matchId}`}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline shrink-0 whitespace-nowrap"
                >
                  <span>See analysis</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>

              {bestPriceComparison && <BookmakerComparisonToggle leg={leg} />}
            </div>
          );
        })}
      </div>

      {/* Correlation, Margin & Honest Breakdown */}
      <div className="rounded-[12px] p-3 bg-[var(--surface-2)] border border-[var(--line)] space-y-1.5 text-[11.5px]">
        <p className="font-semibold text-[var(--text)] leading-[1.45]">
          {cleanDisplayText(slip.honestNotice)}
        </p>
        {slip.correlationBreakdownText && (
          <p className="text-[var(--text-2)] leading-[1.45] tabular-nums">
            Hit chance math: {cleanDisplayText(slip.correlationBreakdownText)}
          </p>
        )}
        {slip.marginBreakdownText && (
          <p className="text-[var(--text-2)] leading-[1.45] tabular-nums">
            Margin cost: {cleanDisplayText(slip.marginBreakdownText)}
          </p>
        )}
        <p className="text-[var(--text-3)] leading-[1.45]">
          {cleanDisplayText(slip.independenceNote)}
        </p>
        {slip.penaltiesApplied && slip.penaltiesApplied.length > 0 && (
          <p className="text-[10.5px] text-[var(--text-3)] leading-[1.4]">
            Adjustments: {slip.penaltiesApplied.map((p) => cleanDisplayText(p)).join(' · ')}
          </p>
        )}
        <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-3)] pt-0.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>{cleanDisplayText(slip.responsibleFooter)}</span>
        </div>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
        {onTrackSlip &&
          (isBookableSlip ? (
            <button
              type="button"
              onClick={() => onTrackSlip(slip)}
              disabled={isTracked || isTracking}
              className={`min-h-[44px] px-2.5 rounded-[12px] border text-[12px] font-bold flex items-center justify-center gap-1.5 touch-press sm:col-span-1 ${
                isTracked
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
                  : 'bg-[var(--accent-fill)] border-transparent text-[var(--accent-ink)] hover:opacity-95 disabled:opacity-60'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{isTracked ? 'Tracked' : isTracking ? 'Saving...' : 'Track this slip'}</span>
            </button>
          ) : (
            <div className="min-h-[44px] px-2.5 rounded-[12px] border border-[var(--medium)]/35 bg-[var(--medium-soft)] text-[11px] font-semibold text-[var(--medium)] flex items-center justify-center text-center sm:col-span-1">
              Not bookable (fair odds)
            </div>
          ))}

        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] px-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--bg)] text-[12px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 touch-press"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy slip</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="min-h-[44px] px-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--bg)] text-[12px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 touch-press"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>{shareFeedback || 'Share'}</span>
        </button>

        <button
          type="button"
          onClick={() => onSaveSlip(slip)}
          className={`min-h-[44px] px-2.5 rounded-[12px] border text-[12px] font-semibold flex items-center justify-center gap-1.5 touch-press ${
            isSaved
              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
              : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
          }`}
        >
          <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-[var(--accent)]' : ''}`} />
          <span>{isSaved ? 'Saved' : 'Save slip'}</span>
        </button>
      </div>
    </article>
  );
}
