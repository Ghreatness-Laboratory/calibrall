'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { Fixture } from '@/types';
import { Bookmark, ChevronDown, ChevronRight, Lock } from 'lucide-react';
import { toggleStoredSavedFixture, getStoredSavedFixtures } from '@/lib/storage/userStorage';
import TeamCrest from '../TeamCrest';
import { formatMatchDateTime } from '@/lib/utils/dateWindow';
import { cleanDisplayText, getTeamName } from '@/lib/utils/formatText';
import {
  resolveBasketballTeamDisplayName,
  resolveBasketballTeamShortName,
} from '@/lib/basketball/teamDisplay';
import type { BasketballGameEvaluation, BasketballPickCandidate } from '@/lib/basketball/picker';
import {
  BASKETBALL_CATEGORY_LABELS,
  basketballCategoryMatchesFilter,
  type BasketballMarketCategory,
  type BasketballMarketFilterGroup,
} from '@/lib/basketball/markets';
import { generateBasketballExplanationForPick } from '@/lib/prediction/explanationGenerator';
import { classifyNoPickReason } from '@/lib/prediction/noPickReason';
import WhyThisPickSheet from '../WhyThisPickSheet';
import ChangePlanSheet from '../ChangePlanSheet';
import { UPGRADE_TO_SEE_ALL_LABEL } from '@/lib/tiers';

export type BasketballMarketGroupFilter = BasketballMarketFilterGroup;

interface NBAGameCardProps {
  fixture: Fixture;
  evaluation?: BasketballGameEvaluation;
  marketGroupFilter?: BasketballMarketGroupFilter;
  isSavedInitial?: boolean;
}

const CATEGORY_SHORT_LABEL: Record<BasketballMarketCategory, string> = BASKETBALL_CATEGORY_LABELS;

function formatBbSelection(sel: string, category?: BasketballMarketCategory): string {
  const cleaned = cleanDisplayText(sel);
  if (
    category === 'moneyline' ||
    category === 'spread' ||
    category === 'h1_moneyline' ||
    category === 'h1_spread'
  ) {
    return cleaned;
  }
  if (/win|moneyline|spread|[+-]\d/i.test(cleaned) && !/\b(over|under)\b/i.test(cleaned)) {
    return cleaned;
  }
  return /\bpts\b/i.test(cleaned) ? cleaned : `${cleaned} pts`;
}

function selectPickForFilter(
  evaluation: BasketballGameEvaluation | undefined,
  filter: BasketballMarketGroupFilter
): BasketballPickCandidate | null {
  if (!evaluation || evaluation.needsHistory || evaluation.picks.length === 0) {
    return null;
  }

  if (filter === 'ALL') {
    return evaluation.topPick || evaluation.picks[0] || null;
  }

  const matching = evaluation.picks.filter((p) =>
    basketballCategoryMatchesFilter(p.marketCategory, filter)
  );

  if (matching.length === 0) return null;
  if (
    evaluation.topPick &&
    matching.some(
      (p) => p.marketCode === evaluation.topPick?.marketCode && p.line === evaluation.topPick?.line
    )
  ) {
    return evaluation.topPick;
  }
  return matching[0];
}

export default function NBAGameCard({
  fixture,
  evaluation,
  marketGroupFilter = 'ALL',
  isSavedInitial,
}: NBAGameCardProps) {
  const [isSaved, setIsSaved] = useState<boolean>(isSavedInitial ?? false);
  const [whySheetOpen, setWhySheetOpen] = useState<boolean>(false);
  const [upgradeSheetOpen, setUpgradeSheetOpen] = useState<boolean>(false);
  const [marketsExpanded, setMarketsExpanded] = useState<boolean>(false);
  const baseWrittenExplanation = fixture.writtenExplanation || evaluation?.writtenExplanation;

  useEffect(() => {
    if (isSavedInitial === undefined) {
      setIsSaved(getStoredSavedFixtures().includes(fixture.id));
    }
  }, [fixture.id, isSavedInitial]);

  const handleToggleBookmark = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const updated = toggleStoredSavedFixture(fixture.id);
    setIsSaved(updated);
  };

  const stats = fixture.basketballStats;
  const isFinished = fixture.status === 'FINISHED';
  const isLive = fixture.status === 'IN_PLAY' || fixture.status === 'PAUSED';
  const isPostponed = fixture.status === 'POSTPONED';
  const isCanceled = fixture.status === 'CANCELED';

  const timeStr = useMemo(() => formatMatchDateTime(fixture.kickoffTime), [fixture.kickoffTime]);

  const rawLeague = stats?.league || fixture.competition?.code || 'NBA';
  const leagueLabel = rawLeague === 'EUROLEAGUE' ? 'EuroLeague' : rawLeague;
  const seasonDisplay = fixture.seasonYear || '2026-27';

  const baseNeedsHistory = Boolean(
    evaluation?.needsHistory ?? stats?.needsHistory ?? fixture.insufficientData
  );
  const h1NeedsHistory = marketGroupFilter === 'h1_total' && Boolean(stats?.needsH1History);
  const needsHistory = baseNeedsHistory || h1NeedsHistory;
  const abstentionReason = h1NeedsHistory
    ? 'Needs history: 1st half box score history unavailable'
    : evaluation?.abstentionReason || stats?.abstentionReason || 'Needs history';

  const homeName = resolveBasketballTeamDisplayName(fixture.homeTeam) || getTeamName(fixture.homeTeam);
  const awayName = resolveBasketballTeamDisplayName(fixture.awayTeam) || getTeamName(fixture.awayTeam);
  const homeShortName = resolveBasketballTeamShortName(fixture.homeTeam) || homeName;
  const awayShortName = resolveBasketballTeamShortName(fixture.awayTeam) || awayName;
  const isFinalized = isFinished || isPostponed || isCanceled;

  const hasFinalScores =
    (isFinished || isLive) &&
    fixture.homeScore !== null &&
    fixture.homeScore !== undefined &&
    fixture.awayScore !== null &&
    fixture.awayScore !== undefined;

  const homeScoreDisplay = hasFinalScores
    ? String(fixture.homeScore)
    : !baseNeedsHistory && stats?.homeProjected != null
    ? stats.homeProjected.toFixed(1)
    : '—';
  const awayScoreDisplay = hasFinalScores
    ? String(fixture.awayScore)
    : !baseNeedsHistory && stats?.awayProjected != null
    ? stats.awayProjected.toFixed(1)
    : '—';

  const minGamesReq = stats?.minGamesRequired ?? 6;
  const homeGames = stats?.homeGamesPlayed ?? 0;
  const awayGames = stats?.awayGamesPlayed ?? 0;
  const homeMissing = Math.max(0, minGamesReq - homeGames);
  const awayMissing = Math.max(0, minGamesReq - awayGames);
  const isEarlySeason = Boolean(
    !needsHistory && (evaluation?.isEarlySeason ?? stats?.isEarlySeason)
  );
  const fmtMissing = (n: number) => (n === 1 ? 'Needs 1 more game' : `Needs ${n} more games`);

  const homeSubLine =
    homeGames > 0 && stats?.homeOff != null && stats?.homeDef != null
      ? `Avg ${stats.homeOff.toFixed(1)} for · ${stats.homeDef.toFixed(1)} against over ${homeGames} ${
          homeGames === 1 ? 'game' : 'games'
        }${
          stats.homeIsB2B
            ? ' · B2B'
            : stats.homeRestDays !== null && stats.homeRestDays !== undefined
            ? ` · ${stats.homeRestDays}d rest`
            : ''
        }`
      : fmtMissing(homeMissing || minGamesReq);

  const awaySubLine =
    awayGames > 0 && stats?.awayOff != null && stats?.awayDef != null
      ? `Avg ${stats.awayOff.toFixed(1)} for · ${stats.awayDef.toFixed(1)} against over ${awayGames} ${
          awayGames === 1 ? 'game' : 'games'
        }${
          stats.awayIsB2B
            ? ' · B2B'
            : stats.awayRestDays !== null && stats.awayRestDays !== undefined
            ? ` · ${stats.awayRestDays}d rest`
            : ''
        }`
      : fmtMissing(awayMissing || minGamesReq);

  const displayPick = selectPickForFilter(evaluation, marketGroupFilter);
  const writtenExplanation = (() => {
    if (!baseWrittenExplanation) return undefined;
    if (baseWrittenExplanation.tierLocked) {
      if (
        !baseWrittenExplanation.dailySummaryLimitReached &&
        displayPick &&
        evaluation &&
        baseWrittenExplanation.activePickMarketCode &&
        baseWrittenExplanation.activePickMarketCode !== displayPick.marketCode
      ) {
        const regen = generateBasketballExplanationForPick({
          fixture,
          evaluation,
          activePick: displayPick,
        });
        return regen
          ? {
              ...baseWrittenExplanation,
              oneLineSummary: regen.oneLineSummary,
              activePickMarketCode: regen.activePickMarketCode,
              activePickMarketScope: regen.activePickMarketScope,
              activePickSelection: regen.activePickSelection,
              activePickProbability: regen.activePickProbability,
              activePickTier: regen.activePickTier,
            }
          : baseWrittenExplanation;
      }
      return baseWrittenExplanation;
    }
    if (
      displayPick &&
      evaluation &&
      baseWrittenExplanation.activePickMarketCode !== displayPick.marketCode
    ) {
      return (
        generateBasketballExplanationForPick({
          fixture,
          evaluation,
          activePick: displayPick,
        }) || baseWrittenExplanation
      );
    }
    return baseWrittenExplanation;
  })();
  const projTotalStr =
    !baseNeedsHistory && stats?.projectedTotal != null ? stats.projectedTotal.toFixed(1) : '—';
  const h1ProjStr =
    !baseNeedsHistory && !stats?.needsH1History && stats?.h1ProjectedTotal != null
      ? stats.h1ProjectedTotal.toFixed(1)
      : '—';

  const footerProjText = (() => {
    if (baseNeedsHistory) return 'Proj — · 1H —';
    if (!displayPick) return `Proj ${projTotalStr} · 1H ${h1ProjStr}`;
    if (displayPick.marketCategory === 'moneyline' || displayPick.marketCategory === 'spread') {
      const margin = stats?.homeProjected != null && stats?.awayProjected != null
        ? (stats.homeProjected - stats.awayProjected)
        : displayPick.projectedMean;
      return `Proj margin ${margin >= 0 ? '+' : ''}${margin.toFixed(1)}`;
    }
    if (displayPick.marketCategory === 'h1_moneyline' || displayPick.marketCategory === 'h1_spread') {
      return `1H proj margin ${displayPick.projectedMean >= 0 ? '+' : ''}${displayPick.projectedMean.toFixed(1)}`;
    }
    if (displayPick.marketCategory === 'home_total') {
      const val = stats?.homeProjected != null ? stats.homeProjected.toFixed(1) : displayPick.projectedMean.toFixed(1);
      return `Proj ${cleanDisplayText(homeName)} ${val}`;
    }
    if (displayPick.marketCategory === 'away_total') {
      const val = stats?.awayProjected != null ? stats.awayProjected.toFixed(1) : displayPick.projectedMean.toFixed(1);
      return `Proj ${cleanDisplayText(awayName)} ${val}`;
    }
    if (displayPick.marketCategory === 'h1_game_total') {
      return `1H proj ${h1ProjStr}`;
    }
    if (displayPick.marketCategory === 'h1_team_total') {
      const team = displayPick.side === 'away' ? awayName : homeName;
      return `1H ${cleanDisplayText(team)} ${displayPick.projectedMean.toFixed(1)}`;
    }
    return `Proj ${projTotalStr} · 1H ${h1ProjStr}`;
  })();

  const hasRealPrice = Boolean(
    displayPick &&
      !displayPick.isModelLine &&
      displayPick.marketOdds !== null &&
      displayPick.marketOdds !== undefined
  );

  const tierBadgeClass =
    displayPick?.tier === 'HIGH'
      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35'
      : displayPick?.tier === 'MEDIUM'
      ? 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35'
      : 'bg-[var(--muted-soft)] text-[var(--muted)] border-[var(--line)]';

  const tierLabel = displayPick?.isExperimental
    ? 'Experimental'
    : displayPick?.tier === 'HIGH'
    ? 'High'
    : displayPick?.tier === 'MEDIUM'
    ? 'Medium'
    : 'Low';

  const probPct = displayPick ? (displayPick.calibratedProbability * 100).toFixed(1) : null;
  const probProgress = probPct ? Math.min(100, Math.max(0, parseFloat(probPct))) : 0;
  const fairOddsValue = displayPick
    ? displayPick.fairOdds ?? 1 / Math.max(0.01, Math.min(0.99, displayPick.calibratedProbability))
    : null;
  const otherMarkets = (evaluation?.picks || []).filter(
    (p) => !displayPick || p.marketCode !== displayPick.marketCode || p.line !== displayPick.line
  );
  const alsoStrong = (evaluation?.recommendedAlternatives || [])
    .filter((p) => !displayPick || p.marketCode !== displayPick.marketCode || p.line !== displayPick.line)
    .slice(0, 3);
  const droppedMarkets = (evaluation?.checkedMarkets || []).filter((c) => c.status === 'DROPPED');

  return (
    <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between text-[11px] text-[var(--text-2)] gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span className="font-semibold text-[var(--text)]">{leagueLabel}</span>
          <span className="text-[var(--text-3)]">·</span>
          <span className="truncate">{seasonDisplay}</span>
          {stats?.neutral && (
            <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--surface-2)] text-[var(--text-2)] border border-[var(--line)]">
              Neutral
            </span>
          )}
          {isEarlySeason && (
            <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30 font-medium">
              Early season
            </span>
          )}
          {!isFinished && !isPostponed && !isCanceled && !needsHistory && displayPick && !hasRealPrice && (
            <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--surface-2)] text-[var(--text-2)] border border-[var(--line)]">
              Awaiting lines
            </span>
          )}
          {isFinished && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-semibold border border-[var(--accent)]/30">
              Final
            </span>
          )}
          {isLive && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35 text-[10.5px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
              Live
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11.5px] font-semibold text-[var(--text)] tabular-nums" suppressHydrationWarning>
            {isFinished ? 'FT' : isLive ? 'Live' : isPostponed ? 'Postponed' : isCanceled ? 'Canceled' : timeStr}
          </span>
          <button
            onClick={handleToggleBookmark}
            type="button"
            className="w-[44px] h-[44px] -my-2 -mr-2 flex items-center justify-center rounded-[12px] hover:bg-[var(--surface-2)] transition-colors touch-press"
            title={isSaved ? 'Remove bookmark' : 'Bookmark game'}
            aria-label={isSaved ? 'Remove bookmark' : 'Bookmark game'}
          >
            <Bookmark
              strokeWidth={2}
              className={`w-4 h-4 transition-colors ${
                isSaved ? 'text-[var(--medium)] fill-[var(--medium)]' : 'text-[var(--text-2)]'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Team Rows with 28px crests */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <TeamCrest
              canonicalTeamId={fixture.homeTeam.id}
              crestUrl={fixture.homeTeam.crestUrl}
              fallbackCrestUrl={fixture.homeTeam.fallbackCrestUrl}
              teamName={cleanDisplayText(homeName)}
              teamAbbr={fixture.homeTeam.tla}
              size={28}
            />
            <div className="flex flex-col min-w-0">
              <span className="font-display text-[14px] font-semibold text-[var(--text)] leading-tight line-clamp-2 sm:hidden">
                {cleanDisplayText(homeShortName)}
              </span>
              <span className="font-display text-[14px] font-semibold text-[var(--text)] leading-tight line-clamp-2 hidden sm:block">
                {cleanDisplayText(homeName)}
              </span>
              <span className="text-[10.5px] text-[var(--text-3)] tabular-nums leading-snug">
                {homeSubLine}
              </span>
            </div>
          </div>
          <span className="font-display text-[16px] leading-none tabular-nums font-bold text-[var(--text)] shrink-0">
            {homeScoreDisplay}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <TeamCrest
              canonicalTeamId={fixture.awayTeam.id}
              crestUrl={fixture.awayTeam.crestUrl}
              fallbackCrestUrl={fixture.awayTeam.fallbackCrestUrl}
              teamName={cleanDisplayText(awayName)}
              teamAbbr={fixture.awayTeam.tla}
              size={28}
            />
            <div className="flex flex-col min-w-0">
              <span className="font-display text-[14px] font-semibold text-[var(--text)] leading-tight line-clamp-2 sm:hidden">
                {cleanDisplayText(awayShortName)}
              </span>
              <span className="font-display text-[14px] font-semibold text-[var(--text)] leading-tight line-clamp-2 hidden sm:block">
                {cleanDisplayText(awayName)}
              </span>
              <span className="text-[10.5px] text-[var(--text-3)] tabular-nums leading-snug">
                {awaySubLine}
              </span>
            </div>
          </div>
          <span className="font-display text-[16px] leading-none tabular-nums font-bold text-[var(--text)] shrink-0">
            {awayScoreDisplay}
          </span>
        </div>
      </div>

      {/* Inset 12px projection or settlement panel */}
      {fixture.predictionLocked || evaluation?.predictionLocked ? (
        <div
          data-testid="locked-prediction-card"
          className="relative bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] rounded-[12px] p-3.5 space-y-2.5 overflow-hidden"
        >
          {/* Decorative blurred bars only — no real probability or pick values are sent to the browser */}
          <div aria-hidden="true" className="space-y-2 blur-[5px] opacity-45 select-none pointer-events-none">
            <div className="flex items-center justify-between gap-2">
              <span className="h-3.5 w-28 rounded bg-[var(--text-3)]/40" />
              <span className="h-3.5 w-10 rounded bg-[var(--accent)]/40" />
            </div>
            <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
              <div className="h-full w-3/5 rounded-full bg-[var(--accent-fill)]" />
            </div>
            <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
              <div className="h-full w-2/5 rounded-full bg-[var(--text-3)]/50" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <span className="text-[12.5px] font-semibold text-[var(--text)] leading-snug">
                {fixture.lockedLabel || evaluation?.lockedLabel || UPGRADE_TO_SEE_ALL_LABEL}
              </span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setUpgradeSheetOpen(true);
              }}
              className="min-h-[38px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold inline-flex items-center shrink-0 hover:opacity-95 transition-opacity touch-press"
            >
              Upgrade
            </button>
          </div>
        </div>
      ) : isFinalized ? (
        stats?.storedPickSelection ? (
          (() => {
            const outcome = stats.pickOutcome || 'PENDING';
            const outcomeText =
              outcome === 'WON'
                ? 'Won'
                : outcome === 'LOST'
                ? 'Lost'
                : outcome === 'PUSH'
                ? 'Push'
                : outcome === 'VOID'
                ? 'Void'
                : 'Pending';
            const outcomeClass =
              outcome === 'WON'
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35'
                : outcome === 'LOST'
                ? 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger)]/35'
                : 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35';
            return (
              <div className="bg-[var(--surface-2)] rounded-[12px] p-3 space-y-1.5 border border-[var(--line)]">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--text-2)] font-medium">Stored pick</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${outcomeClass}`}>
                    {outcomeText}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-[15px] font-bold text-[var(--text)]">
                    {formatBbSelection(stats.storedPickSelection)}
                  </span>
                  {stats.storedPickProbability != null && (
                    <span className="font-display text-[14px] font-bold text-[var(--accent)] tabular-nums shrink-0">
                      {(stats.storedPickProbability * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
                {stats.pickOutcomeLabel && (
                  <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                    Result: {cleanDisplayText(stats.pickOutcomeLabel)}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="bg-[var(--surface-2)] rounded-[12px] p-3 flex items-start justify-between gap-2 text-[11.5px] border border-[var(--line)]">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-[var(--text-2)] border border-[var(--line)] font-semibold text-[10.5px] shrink-0">
              No pick was made
            </span>
            <span className="text-[var(--text-2)] text-right leading-snug">
              {cleanDisplayText(
                stats?.noPickReason ||
                  (needsHistory
                    ? abstentionReason
                    : 'No market cleared pre-tipoff confidence thresholds')
              )}
            </span>
          </div>
        )
      ) : needsHistory ? (
        <div className="bg-[var(--surface-2)] rounded-[12px] p-3 flex items-start justify-between gap-2 text-[11.5px] border border-[var(--line)]">
          <span className="px-2.5 py-0.5 rounded-full bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30 font-semibold text-[10.5px] shrink-0">
            {(() => {
              const needMax = Math.max(homeMissing, awayMissing);
              if (needMax > 0) return fmtMissing(needMax);
              return /interval too wide/i.test(abstentionReason) ? 'Interval too wide' : 'Needs more games';
            })()}
          </span>
          <span className="text-[var(--text-2)] text-right leading-snug">
            {cleanDisplayText(abstentionReason)}
          </span>
        </div>
      ) : displayPick ? (
        <div className="bg-[var(--surface-2)] rounded-[12px] p-3 space-y-2 border border-[var(--line)]">
          <div className="flex items-center justify-between text-[11px] gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[var(--text-2)] truncate">
                {cleanDisplayText(displayPick.marketScope || CATEGORY_SHORT_LABEL[displayPick.marketCategory])}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border leading-tight ${
                  displayPick.isExperimental
                    ? 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35'
                    : tierBadgeClass
                }`}
              >
                {tierLabel}
              </span>
            </div>
            <span className="text-[10.5px] text-[var(--text-2)] shrink-0">
              {hasRealPrice ? 'Live price' : 'Fair odds'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[15px] font-bold text-[var(--text)] truncate">
              {formatBbSelection(displayPick.selection, displayPick.marketCategory)}
            </span>
            {probPct && (
              <span className="font-display text-[15px] font-bold text-[var(--accent)] tabular-nums shrink-0">
                {probPct}%
                {typeof displayPick.probIntervalPct === 'number' ? (
                  <span className="text-[10.5px] font-normal text-[var(--text-3)] ml-1">
                    ±{displayPick.probIntervalPct.toFixed(1)}%
                  </span>
                ) : null}
              </span>
            )}
          </div>

          <div className="relative w-full h-1.5 bg-[var(--surface)] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300 bg-[var(--accent-fill)]"
              style={{ width: `${probProgress}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            {hasRealPrice ? (
              <span className="text-[var(--text)] truncate">
                {displayPick.priceSource} @{displayPick.marketOdds?.toFixed(2)}
              </span>
            ) : (
              <span className="text-[var(--text-2)] truncate">
                Fair odds {fairOddsValue ? fairOddsValue.toFixed(2) : '—'} (no live price)
              </span>
            )}

            <span className="text-[var(--text-3)] shrink-0">
              {footerProjText}
            </span>
          </div>

          {displayPick.evidenceLine && (
            <p className="text-[11px] text-[var(--text-2)] leading-[1.4]">
              {cleanDisplayText(displayPick.evidenceLine)}
            </p>
          )}

          {alsoStrong.length > 0 && (
            <div className="pt-1.5 border-t border-[var(--line)] space-y-1">
              <div className="text-[10.5px] font-semibold text-[var(--text-2)]">Also strong:</div>
              <div className="flex flex-wrap gap-1.5">
                {alsoStrong.map((alt) => (
                  <span
                    key={`${alt.marketCode}_${alt.line}`}
                    className="px-2 py-0.5 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] text-[10.5px] text-[var(--text)] tabular-nums"
                  >
                    {formatBbSelection(alt.selection, alt.marketCategory)} · {(alt.calibratedProbability * 100).toFixed(1)}%
                  </span>
                ))}
              </div>
            </div>
          )}

          {otherMarkets.length > 0 && (
            <div className="pt-1 border-t border-[var(--line)]">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMarketsExpanded((prev) => !prev);
                }}
                className="w-full min-h-[34px] flex items-center justify-between text-[11px] font-semibold text-[var(--accent)] hover:underline"
              >
                <span>
                  {marketsExpanded
                    ? 'Hide other markets & lines'
                    : `Other markets & lines (${otherMarkets.length})`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${marketsExpanded ? 'rotate-180' : ''}`}
                />
              </button>
              {marketsExpanded && (
                <div className="mt-1.5 space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                  {otherMarkets.map((om) => (
                    <div
                      key={`${om.marketCode}_${om.line}`}
                      className="rounded-[10px] bg-[var(--surface)] border border-[var(--line)] px-2.5 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text-2)] truncate">
                          {cleanDisplayText(om.marketScope || CATEGORY_SHORT_LABEL[om.marketCategory])}
                          {om.isExperimental ? ' · Experimental' : ''}
                        </span>
                        <span className="font-bold text-[var(--text)] tabular-nums shrink-0">
                          {(om.calibratedProbability * 100).toFixed(1)}%
                          {typeof om.probIntervalPct === 'number' ? ` ±${om.probIntervalPct.toFixed(1)}%` : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11.5px] tabular-nums">
                        <span className="font-semibold text-[var(--text)] truncate">
                          {formatBbSelection(om.selection, om.marketCategory)}
                        </span>
                        <span className="text-[10.5px] text-[var(--text-3)] shrink-0">
                          Fair {(om.fairOdds ?? 1 / Math.max(0.01, om.calibratedProbability)).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[var(--surface-2)] rounded-[12px] p-3 space-y-1.5 text-[11.5px] text-[var(--text-2)] border border-[var(--line)]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text)]">
              {marketGroupFilter === 'moneyline'
                ? 'No moneyline pick cleared gates'
                : marketGroupFilter === 'spread'
                ? 'No spread pick cleared gates'
                : marketGroupFilter === 'h1_total'
                ? 'No 1st half pick cleared gates'
                : marketGroupFilter === 'team_total'
                ? 'No team total pick cleared gates'
                : marketGroupFilter === 'game_total'
                ? 'No game total pick cleared gates'
                : 'No market passed gates'}
            </span>
            <span className="tabular-nums shrink-0 text-[var(--text)]">
              Proj {projTotalStr} · 1H {h1ProjStr}
            </span>
          </div>
          {droppedMarkets.length > 0 && (
            <div className="space-y-0.5 text-[10.5px] text-[var(--text-2)]">
              {droppedMarkets.slice(0, 4).map((cm) => (
                <div key={cm.marketCategory} className="truncate">
                  <span className="font-semibold text-[var(--text)]">{cleanDisplayText(cm.label)}:</span>{' '}
                  {cleanDisplayText(cm.reason)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {writtenExplanation?.oneLineSummary && (
        <div className="pt-1 border-t border-[var(--line)] space-y-1">
          <p className="text-[12.5px] leading-[1.5] text-[var(--text-2)]">
            {cleanDisplayText(writtenExplanation.oneLineSummary)}
          </p>
          <button
            type="button"
            onClick={() => setWhySheetOpen(true)}
            className="min-h-[44px] inline-flex items-center text-[12px] font-semibold text-[var(--accent)] touch-press -my-1"
          >
            {displayPick ? 'Why this pick' : 'Why no pick'}
          </button>
        </div>
      )}

      <Link
        href={`/matches/${fixture.id}`}
        className="min-h-[44px] -mx-1 px-2 rounded-[12px] flex items-center justify-between text-[12.5px] font-semibold text-[var(--accent)] hover:bg-[var(--surface-2)] transition-colors touch-press"
      >
        <span>View full analysis</span>
        <ChevronRight className="w-4 h-4" strokeWidth={2} />
      </Link>

      {(() => {
        const noPickInfo = displayPick
          ? null
          : classifyNoPickReason({
              fixture,
              explanation: writtenExplanation,
              rawReason: evaluation?.abstentionReason || undefined,
              hasPredictionRow: Boolean(evaluation || writtenExplanation),
            });
        return (
          <WhyThisPickSheet
            open={whySheetOpen}
            onClose={() => setWhySheetOpen(false)}
            matchTitle={`${homeName} vs ${awayName}`}
            pickLabel={displayPick ? formatBbSelection(displayPick.selection, displayPick.marketCategory) : undefined}
            explanation={writtenExplanation}
            isNoPick={!displayPick}
            exclusionCode={noPickInfo?.code}
            exclusionLabel={noPickInfo?.badgeLabel}
            exclusionSummary={noPickInfo?.explanation}
          />
        );
      })()}
      <ChangePlanSheet
        open={upgradeSheetOpen}
        onClose={() => setUpgradeSheetOpen(false)}
        initialFocusPlan="basic"
      />
    </div>
  );
}
