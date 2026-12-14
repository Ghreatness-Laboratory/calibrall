'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import { cleanDisplayText } from '@/lib/utils/formatText';
import type { CorrectScoreMatchRow } from '@/lib/markets/correctScoreService';

interface Props {
  row: CorrectScoreMatchRow | null;
  kickoffLabel: string;
  onClose: () => void;
}

export default function CorrectScoreDetailModal({ row, kickoffLabel, onClose }: Props) {
  useEffect(() => {
    if (!row) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [row, onClose]);

  if (!row) return null;

  const homeName = cleanDisplayText(row.homeTeamName);
  const awayName = cleanDisplayText(row.awayTeamName);

  const resultRows = [
    { label: 'Home win', prob: row.impliedResult.homeWin },
    { label: 'Draw', prob: row.impliedResult.draw },
    { label: 'Away win', prob: row.impliedResult.awayWin },
  ] as const;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cs-detail-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-[20px] sm:rounded-[20px] bg-[var(--surface)] border border-[var(--line)] p-4 sm:p-5 space-y-4 shadow-xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-[11.5px] text-[var(--text-2)] flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-[var(--text)]">
                {cleanDisplayText(row.competitionName)}
              </span>
              <span aria-hidden="true">&middot;</span>
              <span className="tabular-nums">{kickoffLabel}</span>
            </div>
            <h2
              id="cs-detail-title"
              className="font-display text-[17px] sm:text-[18px] font-bold text-[var(--text)] leading-snug"
            >
              {homeName} vs {awayName}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close score breakdown"
            className="w-9 h-9 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Teams + Expected Goals per Team */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] space-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <TeamCrest
                crestUrl={row.homeCrestUrl}
                teamName={homeName}
                teamAbbr={row.homeTeamAbbr}
                canonicalTeamId={row.homeTeamId}
                size={22}
              />
              <span className="text-[12.5px] font-semibold text-[var(--text)] truncate">
                {homeName}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-3)]">Expected goals</div>
            <div className="text-[16px] font-bold text-[var(--text)] tabular-nums">
              {row.expectedGoals.home.toFixed(2)}
            </div>
          </div>

          <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] space-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <TeamCrest
                crestUrl={row.awayCrestUrl}
                teamName={awayName}
                teamAbbr={row.awayTeamAbbr}
                canonicalTeamId={row.awayTeamId}
                size={22}
              />
              <span className="text-[12.5px] font-semibold text-[var(--text)] truncate">
                {awayName}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-3)]">Expected goals</div>
            <div className="text-[16px] font-bold text-[var(--text)] tabular-nums">
              {row.expectedGoals.away.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Top 6 Most Likely Scores */}
        <div className="space-y-2">
          <div className="text-[12px] font-semibold text-[var(--text)]">
            Most likely scores (top 6)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {row.top6.map((score, idx) => {
              const isTop = idx === 0;
              return (
                <div
                  key={score.key}
                  className={`p-2.5 rounded-[11px] border flex items-center justify-between gap-2 ${
                    isTop
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
                      : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)]'
                  }`}
                >
                  <span className="text-[14px] font-bold tabular-nums">{score.label}</span>
                  <span
                    className={`text-[12.5px] font-semibold tabular-nums ${
                      isTop ? 'text-[var(--accent)]' : 'text-[var(--text-2)]'
                    }`}
                  >
                    {(score.probability * 100).toFixed(1)}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Matrix-Implied Result & Total Goals */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--text-2)]">
                Implied match result
              </span>
              <span className="text-[11.5px] font-bold text-[var(--accent)]">
                {row.impliedResult.mostLikelyLabel}
              </span>
            </div>
            <div className="space-y-1">
              {resultRows.map((item) => {
                const isBest = item.label === row.impliedResult.mostLikelyLabel;
                return (
                  <div
                    key={item.label}
                    className="flex items-center justify-between text-[12px]"
                  >
                    <span
                      className={
                        isBest ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-2)]'
                      }
                    >
                      {item.label}
                    </span>
                    <span
                      className={`tabular-nums ${
                        isBest ? 'font-bold text-[var(--accent)]' : 'text-[var(--text-2)]'
                      }`}
                    >
                      {(item.prob * 100).toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--text-2)]">
                Implied total goals
              </span>
              <span className="text-[11.5px] font-bold text-[var(--accent)] tabular-nums">
                {row.impliedTotalGoals.expectedTotal.toFixed(2)} xG
              </span>
            </div>
            <div className="space-y-1 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-2)]">Most likely total</span>
                <span className="font-semibold text-[var(--text)] tabular-nums">
                  {row.impliedTotalGoals.mostLikelyTotalLabel} (
                  {(row.impliedTotalGoals.mostLikelyTotalProbability * 100).toFixed(1)}%)
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-2)]">Over 2.5 goals</span>
                <span className="tabular-nums text-[var(--text)]">
                  {(row.impliedTotalGoals.over25Probability * 100).toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-2)]">Under 2.5 goals</span>
                <span className="tabular-nums text-[var(--text)]">
                  {(row.impliedTotalGoals.under25Probability * 100).toFixed(1)}%
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Plain Context Line */}
        <p className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[12px] text-[var(--text-2)] leading-[1.5]">
          {row.plainSummaryLine}
        </p>
      </div>
    </div>
  );
}
