'use client';

import React, { useId, useState } from 'react';
import { Info, X } from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import { Fixture, FixtureServerStats } from '@/types';
import { cleanDisplayText, displayName, formatMatchTime } from '@/lib/utils/formatText';
import { formatHeaderUpdatedTime } from '@/lib/prediction/pickPlainEnglish';

interface MatchDetailHeaderCardProps {
  fixture: Fixture;
  stats: FixtureServerStats | null;
  isDataInsufficient: boolean;
  isPastKickoff: boolean;
  lastUpdated?: string;
}

function getHeaderStatus(
  fixture: Fixture,
  isPastKickoff: boolean
): { label: string; badgeClass: string } {
  if (fixture.status === 'FINISHED') {
    return {
      label: 'Final',
      badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30',
    };
  }
  if (fixture.status === 'IN_PLAY' || fixture.status === 'PAUSED') {
    return {
      label: 'Live',
      badgeClass: 'bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/35',
    };
  }
  if (fixture.status === 'POSTPONED') {
    return {
      label: 'Postponed',
      badgeClass: 'bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30',
    };
  }
  if (fixture.status === 'CANCELED') {
    return {
      label: 'Canceled',
      badgeClass: 'bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/30',
    };
  }
  if (isPastKickoff) {
    return {
      label: 'Result pending',
      badgeClass: 'bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/35',
    };
  }
  return {
    label: 'Upcoming',
    badgeClass: 'bg-[var(--surface-2)] text-[var(--text-2)] border border-[var(--line)]',
  };
}

export default function MatchDetailHeaderCard({
  fixture,
  stats,
  isDataInsufficient,
  isPastKickoff,
  lastUpdated,
}: MatchDetailHeaderCardProps) {
  const [confidenceOpen, setConfidenceOpen] = useState(false);
  const tooltipId = useId();

  const kickoff = new Date(fixture.kickoffTime);
  const kickoffDateLabel = !isNaN(kickoff.getTime())
    ? kickoff.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : '';

  const homeName = cleanDisplayText(displayName(fixture.homeTeam));
  const awayName = cleanDisplayText(displayName(fixture.awayTeam));

  const homeXg = !isDataInsufficient && stats && stats.homeXg > 0 ? stats.homeXg : null;
  const awayXg = !isDataInsufficient && stats && stats.awayXg > 0 ? stats.awayXg : null;
  const totalXg = homeXg !== null && awayXg !== null ? homeXg + awayXg : 0;
  const homeXgSharePct = totalXg > 0 && homeXg !== null ? (homeXg / totalXg) * 100 : 50;

  const totalCorners =
    !isDataInsufficient && stats && stats.expectedCornersHome + stats.expectedCornersAway > 0
      ? stats.expectedCornersHome + stats.expectedCornersAway
      : null;

  const expectedCards =
    !isDataInsufficient && stats && stats.expectedCards > 0 ? stats.expectedCards : null;

  const confidencePct =
    !isDataInsufficient &&
    stats &&
    stats.uncertaintyScore !== null &&
    stats.uncertaintyScore !== undefined
      ? Math.round((1 - stats.uncertaintyScore) * 100)
      : null;

  const statusInfo = getHeaderStatus(fixture, isPastKickoff);
  const updatedLabel = formatHeaderUpdatedTime(
    fixture.lastCheckedAt || fixture.dataFreshness,
    lastUpdated
  );

  const isFinished = fixture.status === 'FINISHED';
  const showScoreCenter =
    isFinished ||
    ((fixture.status === 'IN_PLAY' || fixture.status === 'PAUSED') &&
      typeof fixture.homeScore === 'number' &&
      typeof fixture.awayScore === 'number');

  return (
    <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-3">
      {/* 1. Top row: league & matchday left, kickoff date right */}
      <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-2)]">
        <div className="flex items-center gap-1.5 min-w-0 truncate">
          <span className="font-semibold text-[var(--text)] truncate">
            {cleanDisplayText(fixture.competition.name)}
          </span>
          {fixture.matchday !== null && fixture.matchday !== undefined && (
            <>
              <span className="text-[var(--text-3)] shrink-0">·</span>
              <span className="tabular-nums shrink-0 whitespace-nowrap">
                Matchday {fixture.matchday}
              </span>
            </>
          )}
        </div>
        {kickoffDateLabel && (
          <span
            className="text-[11.5px] text-[var(--text-2)] whitespace-nowrap shrink-0 tabular-nums"
            suppressHydrationWarning
          >
            {kickoffDateLabel}
          </span>
        )}
      </div>

      {/* 2. Crests & Centre Row: 64px crests top-aligned, equal 2-line team name slots, center time/score + status chip + Updated */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-2 items-start text-center">
        <div className="flex flex-col items-center gap-1.5 min-w-0">
          <TeamCrest
            canonicalTeamId={fixture.homeTeam.id}
            crestUrl={fixture.homeTeam.crestUrl}
            fallbackCrestUrl={fixture.homeTeam.fallbackCrestUrl}
            teamName={homeName}
            teamAbbr={fixture.homeTeam.tla}
            size={64}
          />
          <span className="font-display text-[13px] font-semibold text-[var(--text)] leading-[1.3] line-clamp-2 min-h-[34px] w-full flex items-start justify-center break-words">
            {homeName}
          </span>
        </div>

        <div className="flex flex-col items-center justify-center min-w-[84px] pt-1.5 px-1">
          <span
            className="font-display text-[22px] font-bold text-[var(--text)] tabular-nums leading-none whitespace-nowrap"
            suppressHydrationWarning
          >
            {showScoreCenter
              ? `${fixture.homeScore ?? 0} \u2013 ${fixture.awayScore ?? 0}`
              : formatMatchTime(fixture.kickoffTime)}
          </span>

          <span
            className={`mt-1.5 inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap ${statusInfo.badgeClass}`}
          >
            {statusInfo.label}
          </span>

          {updatedLabel && (
            <span
              className="mt-1 text-[10.5px] text-[var(--text-3)] whitespace-nowrap tabular-nums leading-tight"
              suppressHydrationWarning
            >
              {updatedLabel}
            </span>
          )}
        </div>

        <div className="flex flex-col items-center gap-1.5 min-w-0">
          <TeamCrest
            canonicalTeamId={fixture.awayTeam.id}
            crestUrl={fixture.awayTeam.crestUrl}
            fallbackCrestUrl={fixture.awayTeam.fallbackCrestUrl}
            teamName={awayName}
            teamAbbr={fixture.awayTeam.tla}
            size={64}
          />
          <span className="font-display text-[13px] font-semibold text-[var(--text)] leading-[1.3] line-clamp-2 min-h-[34px] w-full flex items-start justify-center break-words">
            {awayName}
          </span>
        </div>
      </div>

      {/* 3. Expected goals split bar with short team names above each end */}
      <div className="space-y-1.5 pt-2.5 border-t border-[var(--line)]">
        <div className="flex items-center justify-between gap-3 text-[11.5px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate font-medium text-[var(--text-2)]">{homeName}</span>
            <span className="font-semibold text-[var(--accent)] shrink-0 whitespace-nowrap">
              {homeXg !== null ? `${homeXg.toFixed(2)} xG` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-end gap-1.5 min-w-0">
            <span className="font-semibold text-[var(--info)] shrink-0 whitespace-nowrap">
              {awayXg !== null ? `${awayXg.toFixed(2)} xG` : '—'}
            </span>
            <span className="truncate font-medium text-[var(--text-2)]">{awayName}</span>
          </div>
        </div>
        <div
          className="w-full h-2 rounded-full bg-[var(--surface-2)] overflow-hidden flex gap-[2px]"
          role="img"
          aria-label={
            homeXg !== null && awayXg !== null
              ? `Expected goals: ${homeName} ${homeXg.toFixed(2)} xG, ${awayName} ${awayXg.toFixed(2)} xG`
              : 'Expected goals unavailable'
          }
        >
          {totalXg > 0 ? (
            <>
              <div
                className="h-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${homeXgSharePct}%` }}
              />
              <div
                className="h-full bg-[var(--info)] transition-all duration-300"
                style={{ width: `${100 - homeXgSharePct}%` }}
              />
            </>
          ) : (
            <div className="h-full w-full bg-[var(--surface-2)]" />
          )}
        </div>
      </div>

      {/* 4. Stat tiles: Expected corners, Expected cards, Confidence (with tap tooltip) */}
      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-2 items-stretch">
          <div className="p-2 bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] text-center min-h-[58px] flex flex-col items-center justify-center">
            <span className="text-[10.5px] text-[var(--text-2)] leading-tight block">
              Expected corners
            </span>
            <span
              className={`font-display text-[15px] font-bold tabular-nums mt-0.5 block leading-tight ${
                totalCorners !== null ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
              }`}
            >
              {totalCorners !== null ? totalCorners.toFixed(1) : '—'}
            </span>
          </div>

          <div className="p-2 bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] text-center min-h-[58px] flex flex-col items-center justify-center">
            <span className="text-[10.5px] text-[var(--text-2)] leading-tight block">
              Expected cards
            </span>
            <span
              className={`font-display text-[15px] font-bold tabular-nums mt-0.5 block leading-tight ${
                expectedCards !== null ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
              }`}
            >
              {expectedCards !== null ? expectedCards.toFixed(1) : '—'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setConfidenceOpen((prev) => !prev)}
            aria-expanded={confidenceOpen}
            aria-controls={tooltipId}
            className={`p-2 bg-[var(--surface-2)] border rounded-[12px] text-center min-h-[58px] w-full flex flex-col items-center justify-center touch-press transition-colors ${
              confidenceOpen
                ? 'border-[var(--accent)]/50'
                : 'border-[var(--line)] hover:border-[var(--border-strong)]'
            }`}
          >
            <span className="inline-flex items-center justify-center gap-1 text-[10.5px] text-[var(--text-2)] leading-tight">
              <span>Confidence</span>
              <Info className="w-3 h-3 text-[var(--text-3)] shrink-0" aria-hidden="true" />
            </span>
            <span
              className={`font-display text-[15px] font-bold tabular-nums mt-0.5 block leading-tight ${
                confidencePct !== null ? 'text-[var(--accent)]' : 'text-[var(--text-3)]'
              }`}
            >
              {confidencePct !== null ? `${confidencePct}%` : '—'}
            </span>
          </button>
        </div>

        {confidenceOpen && (
          <div
            id={tooltipId}
            role="note"
            className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5 flex items-start justify-between gap-2 text-[11.5px] text-[var(--text-2)] leading-[1.45]"
          >
            <p>
              <span className="font-semibold text-[var(--text)]">Match certainty (100% minus uncertainty): </span>
              reflects stored match sample size, attack and defense rating gap, promoted team status, and verified referee, lineup, and odds coverage. It does not measure the pick&apos;s win probability.
            </p>
            <button
              type="button"
              onClick={() => setConfidenceOpen(false)}
              aria-label="Close confidence explanation"
              className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-[var(--text-3)] hover:text-[var(--text)] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
