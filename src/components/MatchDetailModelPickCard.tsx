'use client';

import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import CardsEvidenceRow from '@/components/CardsEvidenceRow';
import MarketTrackRecordLine from '@/components/MarketTrackRecordLine';
import { extractCardsSupportingStats } from '@/lib/prediction/cardsEvidence';
import {
  formatOdds,
  formatSelectionName,
  getRiskTierBadge,
  resolveFootballMarketLabelAndScope,
} from '@/lib/prediction/marketCatalog';
import {
  findNextStricterLine,
  getModelPickMarketLabel,
  getVerifiedPickMeaning,
} from '@/lib/prediction/pickPlainEnglish';
import {
  cleanDisplayText,
  containsObjectObject,
  formatSettlementBadgeLabel,
  getTeamName,
  repairObjectObjectText,
} from '@/lib/utils/formatText';
import { Fixture, MarketPrediction, WrittenMatchExplanation } from '@/types';

interface MatchDetailModelPickCardProps {
  fixture: Fixture;
  topPick: MarketPrediction;
  predictions: MarketPrediction[];
  syncedFootballExplanation: WrittenMatchExplanation | null;
  homeTeamName: string;
  awayTeamName: string;
}

function formatQualificationLabel(status?: string): string | null {
  switch (status) {
    case 'QUALIFIED':
      return 'Cleared all calibration and probability checks';
    case 'QUALIFIED_SPECULATIVE':
      return 'Qualified as speculative (experimental or lower sample gate)';
    case 'UNQUALIFIED_NO_ODDS':
      return 'Probability only (no live bookmaker price)';
    case 'UNQUALIFIED_BELOW_MIN_PROB':
      return 'Below minimum probability threshold';
    case 'UNQUALIFIED_HIGH_UNCERTAINTY':
      return 'Elevated model uncertainty';
    case 'UNQUALIFIED_INSUFFICIENT_EDGE':
      return 'Insufficient edge over baseline';
    default:
      return null;
  }
}

export default function MatchDetailModelPickCard({
  fixture,
  topPick,
  predictions,
  syncedFootballExplanation,
  homeTeamName,
  awayTeamName,
}: MatchDetailModelPickCardProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();

  const probPct =
    (syncedFootballExplanation?.activePickProbability ??
      topPick.calibratedProbability ??
      topPick.modelProbability) * 100;
  const clampedProbPct = Math.min(100, Math.max(0, probPct));

  const rawProb =
    syncedFootballExplanation?.rawProbability ??
    topPick.rawModelProbability ??
    topPick.rawProbability;

  const spreadPct =
    typeof topPick.uncertaintySpread === 'number' && Number.isFinite(topPick.uncertaintySpread)
      ? topPick.uncertaintySpread * 100
      : null;

  const tierBadge = getRiskTierBadge(topPick.confidenceTier || topPick.riskTier, {
    isSpeculative: topPick.isSpeculative,
    isExperimental: Boolean(topPick.experimentalLabel || topPick.optionType === 'goal_runs'),
  });

  const safeHomeName = getTeamName(homeTeamName, getTeamName(fixture.homeTeam, 'Home'));
  const safeAwayName = getTeamName(awayTeamName, getTeamName(fixture.awayTeam, 'Away'));
  const pickSide: 'home' | 'away' | undefined =
    topPick.side === 'away' || /_AWAY_/.test(String(topPick.marketCode || ''))
      ? 'away'
      : topPick.side === 'home' || /_HOME_/.test(String(topPick.marketCode || ''))
      ? 'home'
      : undefined;
  const scopedPick = resolveFootballMarketLabelAndScope({
    marketCode: topPick.marketCode,
    optionType: topPick.optionType,
    marketCategory: topPick.marketCategory,
    rawMarketName: containsObjectObject(topPick.marketName) ? undefined : topPick.marketName,
    rawSelection: containsObjectObject(topPick.selection) ? '' : topPick.selection,
    homeTeam: safeHomeName,
    awayTeam: safeAwayName,
    line: topPick.line,
    period: topPick.period,
    side: topPick.side,
    multiGoalsMeta: topPick.multiGoalsMeta,
  });

  const rawMarketLabel = getModelPickMarketLabel(topPick, syncedFootballExplanation);
  const marketLabel = containsObjectObject(rawMarketLabel)
    ? scopedPick.marketScope || scopedPick.marketName
    : rawMarketLabel;
  const rawPickSelection = syncedFootballExplanation?.activePickSelection || topPick.selection;
  const pickSelectionText = cleanDisplayText(
    formatSelectionName(
      containsObjectObject(rawPickSelection) ? scopedPick.selection : rawPickSelection
    )
  );

  const verifiedMeaning = useMemo(
    () =>
      getVerifiedPickMeaning({
        prediction: topPick,
        homeTeamName: safeHomeName,
        awayTeamName: safeAwayName,
      }),
    [topPick, safeHomeName, safeAwayName]
  );

  const nextStricterLine = useMemo(
    () =>
      findNextStricterLine({
        topPick,
        predictions,
        marketBoard: syncedFootballExplanation?.marketBoard,
        homeTeamName: safeHomeName,
        awayTeamName: safeAwayName,
      }),
    [topPick, predictions, syncedFootballExplanation?.marketBoard, safeHomeName, safeAwayName]
  );

  const fullExplanationText = useMemo(() => {
    const rawPickReason = repairObjectObjectText(
      topPick.plainEnglishReason || topPick.evidence?.whyLineChosen || '',
      safeHomeName,
      safeAwayName,
      pickSide
    );
    if (syncedFootballExplanation && !syncedFootballExplanation.tierLocked) {
      return repairObjectObjectText(
        syncedFootballExplanation.fullSummary ||
          syncedFootballExplanation.oneLineSummary ||
          rawPickReason,
        safeHomeName,
        safeAwayName,
        pickSide
      );
    }
    return repairObjectObjectText(
      rawPickReason || syncedFootballExplanation?.oneLineSummary || '',
      safeHomeName,
      safeAwayName,
      pickSide
    );
  }, [syncedFootballExplanation, topPick.plainEnglishReason, topPick.evidence?.whyLineChosen, safeHomeName, safeAwayName, pickSide]);

  const qualificationAndConfidenceReasons = useMemo(() => {
    const reasons: string[] = [];
    const seen = new Set<string>();
    const addReason = (text?: string | null) => {
      if (!text) return;
      const cleaned = cleanDisplayText(text).trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        reasons.push(cleaned);
      }
    };

    if (syncedFootballExplanation?.headlineSelectionReason) {
      addReason(syncedFootballExplanation.headlineSelectionReason);
    }
    if (topPick.headlineSelectionReason) {
      addReason(topPick.headlineSelectionReason);
    }
    if (topPick.confidenceReason) {
      addReason(topPick.confidenceReason);
    }
    if (Array.isArray((topPick as Record<string, unknown>).confidenceReasons)) {
      for (const r of (topPick as Record<string, unknown>).confidenceReasons as unknown[]) {
        if (typeof r === 'string') addReason(r);
      }
    }
    addReason(formatQualificationLabel(topPick.qualificationStatus));
    if (topPick.whyPanel?.uncertaintySummary) {
      addReason(topPick.whyPanel.uncertaintySummary);
    }
    if (Array.isArray(topPick.whyPanel?.factorsFor)) {
      for (const f of topPick.whyPanel.factorsFor.slice(0, 3)) {
        addReason(f);
      }
    }
    if (Array.isArray(topPick.explanation?.supportingReasons)) {
      for (const s of topPick.explanation.supportingReasons.slice(0, 3)) {
        addReason(s);
      }
    }

    return reasons;
  }, [syncedFootballExplanation?.headlineSelectionReason, topPick]);

  const cardsStats = useMemo(
    () =>
      extractCardsSupportingStats({
        prediction: topPick,
        fixture,
        explanation: syncedFootballExplanation,
      }),
    [topPick, fixture, syncedFootballExplanation]
  );

  // Donut ring geometry (84x84)
  const ringSize = 84;
  const strokeWidth = 6;
  const radius = (ringSize - strokeWidth) / 2 - 2; // 37
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedProbPct / 100);

  const hasBookmakerPrice = Boolean(topPick.marketOdds && topPick.marketOdds > 1.0);
  const priceFootnote = hasBookmakerPrice
    ? cleanDisplayText(
        `Bookmaker price · @${formatOdds(topPick.marketOdds!)}${
          topPick.bookmakerName ? ` · ${topPick.bookmakerName}` : ''
        }`
      )
    : 'Probability only, no market price';

  return (
    <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-3">
      {/* 1. Header row: "Model pick" left, tier chip (+ settled outcome if finished) right */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[14px] font-semibold text-[var(--text)]">
          Model pick
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          {fixture.status === 'FINISHED' && topPick.settlementStatus && (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                topPick.settlementStatus === 'WON' || topPick.settlementStatus === 'HALF_WON'
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35 text-[var(--accent)]'
                  : topPick.settlementStatus === 'LOST' || topPick.settlementStatus === 'HALF_LOST'
                  ? 'bg-[var(--danger-soft)] border-[var(--danger)]/35 text-[var(--danger)]'
                  : 'bg-[var(--medium-soft)] border-[var(--medium)]/35 text-[var(--medium)]'
              }`}
            >
              {formatSettlementBadgeLabel(topPick.settlementStatus)}
            </span>
          )}
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${tierBadge.badgeClass}`}
          >
            {tierBadge.label}
          </span>
        </div>
      </div>

      {/* 2. Market label + Pick left, Donut Probability Ring right */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-[var(--text-2)] leading-tight truncate">
            {marketLabel}
          </div>
          <div className="font-display text-[20px] sm:text-[22px] font-bold text-[var(--text)] leading-[1.2] mt-1 break-words">
            {pickSelectionText}
          </div>
        </div>

        <div
          className="relative shrink-0 flex items-center justify-center"
          style={{ width: ringSize, height: ringSize }}
          role="img"
          aria-label={`Model probability ${probPct.toFixed(1)}%${
            spreadPct !== null ? ` plus or minus ${spreadPct.toFixed(1)}%` : ''
          }`}
        >
          <svg
            width={ringSize}
            height={ringSize}
            viewBox={`0 0 ${ringSize} ${ringSize}`}
            className="block"
            aria-hidden="true"
          >
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={radius}
              fill="none"
              stroke="var(--surface-2)"
              strokeWidth={strokeWidth}
            />
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={radius}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-1">
            <span className="font-display text-[15px] font-bold text-[var(--text)] tabular-nums leading-none">
              {probPct.toFixed(1)}%
            </span>
            {spreadPct !== null && (
              <span className="text-[10px] text-[var(--text-2)] tabular-nums leading-none mt-1">
                ±{spreadPct.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2b. Real settled track record for this kind of market */}
      <MarketTrackRecordLine marketCode={topPick.marketCode} />

      {/* 3. Verified "What this means." bordered box (hidden if no verified template exists) */}
      {verifiedMeaning && (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)]/70 px-3 py-2.5">
          <div className="text-[11.5px] font-semibold text-[var(--text)]">
            What this means.
          </div>
          <p className="text-[12.5px] text-[var(--text-2)] leading-[1.45] mt-0.5">
            {verifiedMeaning}
          </p>
        </div>
      )}

      {/* 4. Action row: "Read more" left, next stricter line + probability right */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls={detailsId}
          className="min-h-[44px] -my-2 -ml-1.5 px-1.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--accent)] touch-press shrink-0"
        >
          <span>{expanded ? 'Show less' : 'Read more'}</span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {nextStricterLine && (
          <span className="text-[12px] text-[var(--text-2)] tabular-nums text-right truncate">
            {nextStricterLine.label}
          </span>
        )}
      </div>

      {/* 5. Expanded details (nothing shown here when collapsed) */}
      {expanded && (
        <div
          id={detailsId}
          className="pt-2.5 border-t border-[var(--line)] space-y-2.5 text-[12.5px]"
        >
          {fullExplanationText && (
            <p className="text-[var(--text)] leading-[1.5]">
              {fullExplanationText}
            </p>
          )}

          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums">
            <span className="text-[var(--text-2)]">
              {typeof rawProb === 'number' && Number.isFinite(rawProb)
                ? `Raw model ${(rawProb * 100).toFixed(1)}% · Calibrated ${probPct.toFixed(1)}%`
                : `Calibrated probability ${probPct.toFixed(1)}%`}
            </span>
            {spreadPct !== null && (
              <span className="text-[var(--text-3)]">Range ±{spreadPct.toFixed(1)}%</span>
            )}
          </div>

          {qualificationAndConfidenceReasons.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[var(--text-2)]">
                Qualification & confidence basis
              </div>
              <ul className="space-y-1 text-[12px] text-[var(--text-2)] leading-[1.45] list-disc pl-4">
                {qualificationAndConfidenceReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {cardsStats && <CardsEvidenceRow stats={cardsStats} surfaceTone="base" />}
        </div>
      )}

      {/* 6. Footnote at bottom of card */}
      <div className="text-[11px] text-[var(--text-3)] leading-tight pt-0.5">
        {priceFootnote}
      </div>
    </section>
  );
}
