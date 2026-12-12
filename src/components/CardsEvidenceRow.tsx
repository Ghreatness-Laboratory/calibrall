'use client';

import React from 'react';
import {
  formatVenueCardedFormLabel,
  type CardsSupportingStats,
} from '@/lib/prediction/cardsEvidence';
import { cleanDisplayText } from '@/lib/utils/formatText';

interface Props {
  stats?: CardsSupportingStats | null;
  surfaceTone?: 'base' | 'inset';
}

export default function CardsEvidenceRow({ stats, surfaceTone = 'inset' }: Props) {
  if (!stats) return null;

  const homeLabel = formatVenueCardedFormLabel({
    teamName: stats.homeTeamName,
    venue: 'home',
    count: stats.homeCardedCount,
    sample: stats.homeCardedSample,
  });
  const awayLabel = formatVenueCardedFormLabel({
    teamName: stats.awayTeamName,
    venue: 'away',
    count: stats.awayCardedCount,
    sample: stats.awayCardedSample,
  });
  const baseRateLabel =
    typeof stats.leagueBaseRate === 'number' &&
    Number.isFinite(stats.leagueBaseRate) &&
    stats.leagueBaseRate > 0 &&
    stats.leagueBaseRate < 1
      ? `League base rate: ${(stats.leagueBaseRate * 100).toFixed(1)}%`
      : null;
  const refereeLabel =
    stats.refereeAnnounced &&
    stats.refereeName &&
    typeof stats.refereeAvgCardsPerGame === 'number' &&
    Number.isFinite(stats.refereeAvgCardsPerGame) &&
    stats.refereeAvgCardsPerGame > 0
      ? cleanDisplayText(
          `Ref ${stats.refereeName}: ${stats.refereeAvgCardsPerGame.toFixed(2)} cards/game`
        )
      : null;

  const items = [homeLabel, awayLabel, baseRateLabel, refereeLabel].filter(
    (item): item is string => Boolean(item)
  );

  if (items.length === 0) return null;

  const outerBg =
    surfaceTone === 'base' ? 'bg-[var(--surface-2)]' : 'bg-[var(--surface)]';
  const chipBg =
    surfaceTone === 'base' ? 'bg-[var(--surface)]' : 'bg-[var(--surface-2)]';

  return (
    <div
      data-testid="cards-evidence-row"
      className={`rounded-[10px] border border-[var(--line)] ${outerBg} px-2.5 py-2 space-y-1.5`}
    >
      <div className="flex items-center justify-between gap-2 text-[10.5px]">
        <span className="font-semibold text-[var(--text-2)]">Supporting stats</span>
        <span className="text-[var(--text-3)]">Historical context</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text)] tabular-nums">
        {items.map((text, idx) => (
          <span
            key={idx}
            className={`px-2 py-0.5 rounded-[7px] border border-[var(--line)] ${chipBg} leading-snug`}
          >
            {cleanDisplayText(text)}
          </span>
        ))}
      </div>
    </div>
  );
}
