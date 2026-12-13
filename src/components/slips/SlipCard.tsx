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
  PlusCircle,
  RotateCcw,
  Shield,
  TrendingUp,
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
import {
  SLIP_MARKET_OPTIONS,
  type BuiltSlip,
  type SlipCalibrationLegRow,
  type SlipCandidateLeg,
} from '@/lib/slips/types';
import {
  formatBuilderComparisonLine,
  legDiffersFromFixtures,
} from '@/lib/slips/comparisonCopy';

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

const LONG_TZ_ABBREV_MAP: Record<string, string> = {
  'West Africa Standard Time': 'WAT',
  'West Africa Time': 'WAT',
  'Central Africa Time': 'CAT',
  'East Africa Time': 'EAT',
  'South Africa Standard Time': 'SAST',
  'Greenwich Mean Time': 'GMT',
  'British Summer Time': 'BST',
  'Central European Standard Time': 'CET',
  'Central European Summer Time': 'CEST',
  'Central European Time': 'CET',
  'Eastern European Standard Time': 'EET',
  'Eastern European Summer Time': 'EEST',
};

export function getLocalTimezoneAbbrev(date: Date): string {
  try {
    const shortParts = new Intl.DateTimeFormat('en-US', {
      timeZoneName: 'short',
    }).formatToParts(date);
    const shortVal =
      shortParts.find((p) => p.type === 'timeZoneName')?.value || '';
    if (shortVal && !/^(GMT|UTC)[+-]\d/.test(shortVal)) {
      return shortVal;
    }

    const longParts = new Intl.DateTimeFormat('en-US', {
      timeZoneName: 'long',
    }).formatToParts(date);
    const longVal =
      longParts.find((p) => p.type === 'timeZoneName')?.value || '';
    if (longVal && LONG_TZ_ABBREV_MAP[longVal]) {
      return LONG_TZ_ABBREV_MAP[longVal];
    }

    const tzId = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tzId) {
      const ngShort = new Intl.DateTimeFormat('en-NG', {
        timeZoneName: 'short',
        timeZone: tzId,
      })
        .formatToParts(date)
        .find((p) => p.type === 'timeZoneName')?.value;
      if (ngShort && !/^(GMT|UTC)[+-]\d/.test(ngShort)) {
        return ngShort;
      }
    }

    return shortVal || 'Local';
  } catch {
    return 'Local';
  }
}

export function formatLocalKickoffWithTz(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Scheduled';
  try {
    const day = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(d);
    let time = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    if (time.startsWith('24:')) {
      time = `00:${time.slice(3)}`;
    }
    const tz = getLocalTimezoneAbbrev(d);
    return cleanDisplayText(`${day} ${time} (${tz})`);
  } catch {
    return 'Scheduled';
  }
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

function getMarketFamilyLabel(leg: SlipCandidateLeg): string {
  if (leg.marketGroup === 'match_result') return 'Match result';
  if (leg.marketGroup === 'goal_runs') return 'Goal runs';
  const matched = SLIP_MARKET_OPTIONS.find((opt) => opt.key === leg.marketGroup);
  if (matched) return cleanDisplayText(matched.label);
  return cleanDisplayText(leg.marketScope || leg.marketName);
}

function formatPctIntOrOneDecimal(pct: number): string {
  if (!Number.isFinite(pct)) return '0%';
  return pct >= 1 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
}

function formatRangeCompact(range?: [number, number]): string | null {
  if (!range || range.length !== 2) return null;
  const low = range[0] >= 10 ? Math.round(range[0]) : Number(range[0].toFixed(1));
  const high = range[1] >= 10 ? Math.round(range[1]) : Number(range[1].toFixed(1));
  return `${low}–${high}%`;
}

export function formatSlipAsPlainText(slip: BuiltSlip): string {
  const lines: string[] = [];
  const variantTag = slip.variantLabel ? ` [${slip.variantLabel}]` : '';
  lines.push(`Calibrall Slip ${slip.rank}${variantTag} (${getRiskLabel(slip)})`);

  const firstKickoffIso =
    slip.firstKickoffUtc || slip.legs[0]?.kickoffTime || slip.createdAt;
  const localKickoff = formatLocalKickoffWithTz(firstKickoffIso);
  const pctStr = formatPctIntOrOneDecimal(slip.estimatedHitChancePct);

  if (slip.legsCount === 1) {
    lines.push(`1 leg, ${pctStr} chance. Kicks off ${localKickoff}.`);
  } else {
    const weakestText = cleanDisplayText(
      slip.weakestLegLabel ||
        `${slip.legs[0]?.matchLabel || ''} ${slip.legs[0]?.selection || ''}`
    );
    lines.push(
      `${slip.legsCount} legs, ${pctStr} chance. Weakest leg: ${weakestText}. First kickoff ${localKickoff}.`
    );
  }

  const isBookableSlip = slip.isBookable !== false && !slip.includesModelFairOdds;
  const slipOddsLabel = isBookableSlip ? 'Bookmaker odds' : 'Fair odds';
  const rangeStr = formatRangeCompact(slip.hitChanceRangePct);
  lines.push(
    `Combined odds: ${formatOddsNumber(slip.combinedOdds)} (${slipOddsLabel}) | Hit chance: ${pctStr}${
      rangeStr ? ` (range ${rangeStr})` : ''
    } | Slip locks at ${localKickoff}`
  );
  if (!isBookableSlip) {
    const fairTotalText = formatOddsNumber(slip.fairTotalOdds ?? slip.combinedOdds);
    lines.push(
      `Play only if your bookmaker offers at least ${fairTotalText}. Lower is not worth it.`
    );
  }
  lines.push('');

  slip.legs.forEach((leg, idx) => {
    const showWeakest =
      slip.legsCount >= 2 &&
      leg.matchId === slip.weakestLegMatchId &&
      leg.marketCode === slip.weakestLegMarketCode;
    const tierText = getTierDisplayLabel(leg.confidenceTier);
    const comparisonLine = formatBuilderComparisonLine(leg, {
      bandId: slip.bandId,
      riskLevel: slip.riskLevel,
      targetOdds: slip.targetOdds,
      legsCount: slip.legsCount,
      mutationAction: slip.mutationDelta?.action ?? null,
    });
    lines.push(
      `${idx + 1}. ${cleanDisplayText(leg.matchLabel)} (${cleanDisplayText(
        leg.competitionName
      )}, ${formatLocalKickoffWithTz(leg.kickoffTime)})`
    );
    lines.push(
      `   Pick: ${cleanDisplayText(leg.selection)} (${getMarketFamilyLabel(leg)}) | Odds: ${leg.decimalOdds.toFixed(
        2
      )} | Prob: ${Math.round(leg.calibratedProbability * 100)}% | Tier: ${tierText}${
        showWeakest ? ' [Weakest leg]' : ''
      }`
    );
    if (comparisonLine) {
      lines.push(`   ${comparisonLine}`);
    }
  });
  lines.push('');
  lines.push(cleanDisplayText(slip.responsibleFooter));
  return lines.join('\n');
}

function BookmakerComparisonToggle({ leg }: { leg: SlipCandidateLeg }) {
  const [expanded, setExpanded] = useState(false);
  if (!leg.bookmakerQuotes || leg.bookmakerQuotes.length <= 1) return null;

  return (
    <div className="pt-1">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
      >
        <span>
          {expanded
            ? 'Hide bookmaker prices'
            : `Compare ${leg.bookmakerQuotes.length} bookmaker prices`}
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
                  {q.isStalePrice || q.isStale ? ' · Stale (>6h)' : ''}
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
  fixtureAlternatives = [],
  boldCandidates = [],
  calibrationRows,
  onUpdateSlip,
}: SlipCardProps) {
  const [copied, setCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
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
      setShareFeedback('Copied');
      setTimeout(() => setShareFeedback(null), 1800);
    } catch {
      setShareFeedback(null);
    }
  };

  const isBookableSlip = slip.isBookable !== false && !slip.includesModelFairOdds;
  const fairTotalDisplay = formatOddsNumber(slip.fairTotalOdds ?? slip.combinedOdds);
  const fairWarningMessage = `Play only if your bookmaker offers at least ${fairTotalDisplay}. Lower is not worth it.`;

  const firstKickoffIso =
    slip.firstKickoffUtc || slip.legs[0]?.kickoffTime || slip.createdAt;
  const localFirstKickoff = formatLocalKickoffWithTz(firstKickoffIso);
  const hitChanceDisplay = formatPctIntOrOneDecimal(slip.estimatedHitChancePct);
  const rangeDisplay = formatRangeCompact(slip.hitChanceRangePct);
  const weakestLegText = cleanDisplayText(
    slip.weakestLegLabel ||
      `${slip.legs[0]?.matchLabel || ''} ${slip.legs[0]?.selection || ''}`
  );
  const summaryBoxText =
    slip.legsCount === 1
      ? `1 leg, ${hitChanceDisplay} chance. Kicks off ${localFirstKickoff}.`
      : `${slip.legsCount} legs, ${hitChanceDisplay} chance. Weakest leg: ${weakestLegText}. First kickoff ${localFirstKickoff}.`;

  const showAdjustBox = Boolean(
    onUpdateSlip && (saferPreview || pushOddsPreview || slip.mutationDelta)
  );

  return (
    <article className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-3">
      {/* Row 1: Slip N + Risk chip on left; FAIR ODDS / BOOKMAKER ODDS + large lime total odds on right */}
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap min-w-0 pt-0.5">
            <span className="font-display text-[16px] font-bold text-[var(--text)] whitespace-nowrap">
              {slip.variantLabel ? cleanDisplayText(slip.variantLabel) : `Slip ${slip.rank}`}
            </span>
            <span className="px-2 py-0.5 rounded-[7px] text-[10.5px] font-semibold bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)] whitespace-nowrap">
              {getRiskLabel(slip)}
            </span>
            {slip.isClosestFallback && (
              <span className="px-2 py-0.5 rounded-[7px] text-[10.5px] font-semibold bg-[var(--medium-soft)] border border-[var(--medium)]/35 text-[var(--medium)] whitespace-nowrap">
                Closest match
              </span>
            )}
          </div>

          <div className="text-right shrink-0">
            <div className="text-[9.5px] uppercase tracking-[0.06em] text-[var(--text-3)] font-bold leading-none">
              {isBookableSlip ? 'BOOKMAKER ODDS' : 'FAIR ODDS'}
            </div>
            <div className="font-display text-[22px] font-bold text-[var(--accent)] tabular-nums leading-tight mt-0.5">
              {formatOddsNumber(slip.combinedOdds)}
            </div>
          </div>
        </div>

        {/* Row 2: Bold hit chance + muted range on left; single status chip on right */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap tabular-nums">
            <span className="text-[14px] font-bold text-[var(--text)]">
              {hitChanceDisplay}
            </span>
            <span className="text-[12px] text-[var(--text-2)]">
              {rangeDisplay ? `chance · range ${rangeDisplay}` : 'chance'}
            </span>
          </div>

          <span
            className={`px-2 py-0.5 rounded-[7px] text-[10.5px] font-bold border shrink-0 whitespace-nowrap ${
              isBookableSlip
                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                : 'bg-[var(--medium-soft)] border-[var(--medium)]/40 text-[var(--medium)]'
            }`}
          >
            {isBookableSlip ? 'Live price' : 'No live price'}
          </span>
        </div>
      </div>

      {/* Summary box: single line */}
      <div className="rounded-[12px] px-3 py-2 bg-[var(--surface-2)] border border-[var(--line)] text-[12px] font-medium text-[var(--text)] leading-[1.4] tabular-nums">
        {cleanDisplayText(summaryBoxText)}
      </div>

      {/* Kickoff within 30 minutes warning notice */}
      {slip.startsSoonNotice && (
        <div className="rounded-[12px] px-3 py-2 bg-[var(--medium-soft)] border border-[var(--medium)]/45 flex items-start gap-2 text-[11.5px] font-semibold text-[var(--text)]">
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

      {/* Legs */}
      <div className="space-y-2.5">
        {slip.legs.map((leg, idx) => {
          const isWeakestMatch =
            leg.matchId === slip.weakestLegMatchId &&
            leg.marketCode === slip.weakestLegMarketCode;
          const showWeakest = slip.legsCount >= 2 && isWeakestMatch;
          const isBoldLeg = Boolean(
            leg.isBold || leg.isAddedBoldLeg || leg.calibratedProbability < 0.60
          );
          const comparisonLine = formatBuilderComparisonLine(leg, {
            bandId: slip.bandId,
            riskLevel: slip.riskLevel,
            targetOdds: slip.targetOdds,
            legsCount: slip.legsCount,
            mutationAction: slip.mutationDelta?.action ?? null,
          });
          const isGoalRunsLeg = leg.marketGroup === 'goal_runs';
          const isUnvalidatedMarket = leg.passedBacktest === false && !isGoalRunsLeg;
          const tierLabel = getTierDisplayLabel(leg.confidenceTier);
          const marketFamilyLabel = getMarketFamilyLabel(leg);

          return (
            <div
              key={`${leg.matchId}_${leg.marketCode}_${idx}`}
              className={`rounded-[14px] p-3 border space-y-2 ${
                showWeakest
                  ? 'bg-[var(--medium-soft)]/35 border-[var(--medium)]/40'
                  : 'bg-[var(--surface-2)]/70 border-[var(--line)]'
              }`}
            >
              {/* Leg row 1: league + kickoff on left, tier chip (+ Weakest leg if 2+ legs) on right */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1 flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                  <span className="truncate">{cleanDisplayText(leg.competitionName)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums whitespace-nowrap shrink-0">
                    {formatLocalKickoffWithTz(leg.kickoffTime)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {leg.isSpeculative && (
                    <span className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/45 text-[var(--medium)] whitespace-nowrap">
                      Speculative
                    </span>
                  )}
                  {isGoalRunsLeg && (
                    <span className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/45 text-[var(--medium)] whitespace-nowrap">
                      Goal runs
                    </span>
                  )}
                  {isUnvalidatedMarket && (
                    <span className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/45 text-[var(--medium)] whitespace-nowrap">
                      Unvalidated
                    </span>
                  )}
                  {isBoldLeg && leg.confidenceTier !== 'LOW' && !leg.isSpeculative && (
                    <span className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/45 text-[var(--medium)] whitespace-nowrap">
                      Risky
                    </span>
                  )}
                  {showWeakest && (
                    <span className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold bg-[var(--medium-soft)] border border-[var(--medium)]/45 text-[var(--medium)] whitespace-nowrap">
                      Weakest leg
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-[6px] text-[10px] font-bold border whitespace-nowrap ${
                      leg.confidenceTier === 'HIGH'
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                        : leg.confidenceTier === 'LOW'
                        ? 'bg-[var(--medium-soft)] border-[var(--medium)]/45 text-[var(--medium)]'
                        : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                    }`}
                  >
                    {tierLabel}
                  </span>
                </div>
              </div>

              {/* Match name */}
              <div className="min-w-0">
                <Link
                  href={`/matches/${leg.matchId}`}
                  className="text-[13.5px] sm:text-[14px] font-semibold leading-[1.3] text-[var(--text)] hover:text-[var(--accent)] transition-colors block break-words"
                >
                  {cleanDisplayText(leg.matchLabel)}
                </Link>
              </div>

              {/* Pick in lime + market family once on left; price & prob on right */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-[13px] font-bold text-[var(--accent)] leading-[1.3]">
                    {cleanDisplayText(leg.selection)}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)] leading-[1.35]">
                    {marketFamilyLabel}
                    {leg.oddsSourceType === 'real_bookmaker' && leg.bookmakerName
                      ? ` · ${cleanDisplayText(leg.bookmakerName)}`
                      : ''}
                  </div>
                </div>

                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-[14px] font-bold text-[var(--text)] leading-[1.2]">
                    {leg.decimalOdds.toFixed(2)}
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--text-2)]">
                    {Math.round(leg.calibratedProbability * 100)}%
                  </div>
                </div>
              </div>

              {/* Thin divider + one line of why ONLY when it differs from Fixtures pick */}
              {comparisonLine && legDiffersFromFixtures(leg) && (
                <div className="pt-2 border-t border-[var(--line)] text-[11px] text-[var(--text-2)] leading-[1.4]">
                  {cleanDisplayText(comparisonLine)}
                </div>
              )}

              {bestPriceComparison && <BookmakerComparisonToggle leg={leg} />}
            </div>
          );
        })}
      </div>

      {/* Amber warning box ONLY for slips with fair-odds legs */}
      {!isBookableSlip && (
        <div className="rounded-[12px] px-3 py-2.5 bg-[var(--medium-soft)] border border-[var(--medium)]/45 flex items-start gap-2 text-[12px] font-medium text-[var(--text)]">
          <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
          <span className="leading-[1.4]">{fairWarningMessage}</span>
        </div>
      )}

      {/* Optional adjust controls (shown only when real same-match swaps exist) */}
      {showAdjustBox && (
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

          {slip.mutationDelta && (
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
                )}`
              )}
            </div>
          )}
        </div>
      )}

      {/* Risky-only add-on leg controls */}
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
                <span>Remove added</span>
              </button>
            )}
          </div>

          <div className="text-[11px] font-medium text-[var(--text-2)] tabular-nums">
            {boldNote ||
              (totalBoldCount >= BOLD_LEG_CONFIG.maxAddedBoldLegs
                ? `Limit ${BOLD_LEG_CONFIG.maxAddedBoldLegs} risky legs reached`
                : nextBoldPreview
                ? `Next risky leg: +${nextBoldPreview.decimalOdds.toFixed(2)}`
                : 'No risky leg matches active filters')}
          </div>
        </div>
      )}

      {/* Compact expandable probability/margin math + footer */}
      <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-3)] pt-0.5">
        <button
          type="button"
          onClick={() => setDetailsOpen((prev) => !prev)}
          className="inline-flex items-center gap-1 font-medium text-[var(--text-2)] hover:text-[var(--text)]"
        >
          <span>{detailsOpen ? 'Hide probability details' : 'Probability & margin details'}</span>
          {detailsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
        <span>{cleanDisplayText(slip.responsibleFooter)}</span>
      </div>

      {detailsOpen && (
        <div className="rounded-[12px] p-3 bg-[var(--surface-2)] border border-[var(--line)] space-y-1 text-[11px] text-[var(--text-2)] leading-[1.45]">
          <p className="font-medium text-[var(--text)]">{cleanDisplayText(slip.honestNotice)}</p>
          {slip.correlationBreakdownText && (
            <p className="tabular-nums">Hit chance math: {cleanDisplayText(slip.correlationBreakdownText)}</p>
          )}
          {slip.marginBreakdownText && (
            <p className="tabular-nums">Margin cost: {cleanDisplayText(slip.marginBreakdownText)}</p>
          )}
          <p className="text-[var(--text-3)]">{cleanDisplayText(slip.independenceNote)}</p>
        </div>
      )}

      {/* Action row: three equal buttons (Copy, Share, Save slip highlighted in lime) */}
      <div className="grid grid-cols-3 gap-2 pt-0.5">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] px-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--bg)] text-[12px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 whitespace-nowrap touch-press"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>Copy</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="min-h-[44px] px-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--bg)] text-[12px] font-semibold text-[var(--text)] flex items-center justify-center gap-1.5 whitespace-nowrap touch-press"
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" />
          <span>{shareFeedback || 'Share'}</span>
        </button>

        <button
          type="button"
          onClick={() => onSaveSlip(slip)}
          className={`min-h-[44px] px-2 rounded-[12px] border text-[12px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap touch-press ${
            isSaved
              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
              : 'bg-[var(--accent-fill)] border-transparent text-[var(--accent-ink)] hover:opacity-95'
          }`}
        >
          <Bookmark className={`w-3.5 h-3.5 shrink-0 ${isSaved ? 'fill-[var(--accent)]' : ''}`} />
          <span>{isSaved ? 'Saved' : 'Save slip'}</span>
        </button>
      </div>
    </article>
  );
}
