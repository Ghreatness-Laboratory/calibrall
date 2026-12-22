'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Bookmark,
  Calendar,
  Check,
  ChevronRight,
  Info,
  Lock,
  Plus,
  Search,
  X,
} from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import { useLiveFixtures } from '@/lib/hooks/useLiveFixtures';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  resolveBasketballTeamDisplayName,
  resolveBasketballTeamShortName,
} from '@/lib/basketball/teamDisplay';
import type { BasketballMarketCategory } from '@/lib/basketball/markets';
import type { BasketballPickCandidate } from '@/lib/basketball/picker';
import {
  addManualSlipLeg,
  getStoredManualSlipLegs,
  getStoredSavedFixtures,
  toggleStoredSavedFixture,
} from '@/lib/storage/userStorage';
import type { Fixture } from '@/types';

type BbMarketTab = 'ALL' | 'moneyline' | 'spread' | 'game_total' | 'team_total' | 'h1_total';

interface MarketOverviewRow {
  id: BbMarketTab;
  label: string;
  subtitle: string;
  status: 'active' | 'withheld' | 'gated';
  badge: string;
  reason: string;
  count?: number;
}

function formatShortDate(isoDate: string | null | undefined): string | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function formatKickoff(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Scheduled';
  const d = new Date(ts);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const isTomorrow = d.toDateString() === tomorrow.toDateString();
  const timeStr = d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (isToday) return `Today ${timeStr}`;
  if (isTomorrow) return `Tomorrow ${timeStr}`;
  const dayStr = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `${dayStr}, ${timeStr}`;
}

function pickMatchesTab(cat: BasketballMarketCategory, tab: BbMarketTab): boolean {
  if (tab === 'ALL') return true;
  if (tab === 'game_total') return cat === 'game_total';
  if (tab === 'team_total') return cat === 'home_total' || cat === 'away_total';
  if (tab === 'h1_total') return cat === 'h1_game_total' || cat === 'h1_team_total';
  return false;
}

function tierBadgeClass(tier: BasketballPickCandidate['tier']): string {
  if (tier === 'HIGH') return 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40';
  if (tier === 'MEDIUM') return 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/40';
  return 'bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--line)]';
}

function tierLabel(tier: BasketballPickCandidate['tier']): string {
  if (tier === 'HIGH') return 'High';
  if (tier === 'MEDIUM') return 'Medium';
  if (tier === 'SPECULATIVE') return 'Low';
  return 'Abstain';
}

export default function BasketballMarketsView() {
  const [day, setDay] = useState<'today' | 'tomorrow' | 'ALL'>('today');
  const [league, setLeague] = useState<'ALL' | 'comp_nba' | 'comp_ncaab' | 'comp_euroleague'>('ALL');
  const [activeTab, setActiveTab] = useState<BbMarketTab>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [addedSlipKeys, setAddedSlipKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSavedIds(new Set(getStoredSavedFixtures()));
    const legs = getStoredManualSlipLegs();
    setAddedSlipKeys(new Set(legs.map((l) => `${l.matchId}::${l.marketCode}`)));
  }, []);

  const {
    fixtures,
    evaluations,
    isLoading,
    nextGameDate,
    error,
  } = useLiveFixtures(
    league === 'ALL' ? 'ALL' : league,
    'ALL',
    'basketball',
    day,
    50,
    'main'
  );

  const qLower = searchInput.trim().toLowerCase();

  const matchingFixtures = useMemo(() => {
    return fixtures.filter((f) => {
      if (!qLower) return true;
      const home = resolveBasketballTeamDisplayName(f.homeTeam).toLowerCase();
      const away = resolveBasketballTeamDisplayName(f.awayTeam).toLowerCase();
      const homeShort = resolveBasketballTeamShortName(f.homeTeam).toLowerCase();
      const awayShort = resolveBasketballTeamShortName(f.awayTeam).toLowerCase();
      const comp = (f.competition?.name || '').toLowerCase();
      const code = (f.competition?.code || '').toLowerCase();
      return (
        home.includes(qLower) ||
        away.includes(qLower) ||
        homeShort.includes(qLower) ||
        awayShort.includes(qLower) ||
        comp.includes(qLower) ||
        code.includes(qLower)
      );
    });
  }, [fixtures, qLower]);

  // Summarize picks & exact gate reasons per totals category
  const categoryStats = useMemo(() => {
    const counts = {
      game_total: 0,
      team_total: 0,
      h1_total: 0,
    };
    let historyBlocked = 0;
    let h1Blocked = 0;
    let firstGateReason: string | null = null;

    for (const f of matchingFixtures) {
      const ev = evaluations?.[f.id];
      if (!ev || ev.needsHistory) {
        historyBlocked += 1;
        if (!firstGateReason && (ev?.abstentionReason || f.basketballStats?.abstentionReason)) {
          firstGateReason = ev?.abstentionReason || f.basketballStats?.abstentionReason || null;
        }
        continue;
      }
      if (f.basketballStats?.needsH1History || ev.projection?.needsH1History) {
        h1Blocked += 1;
      }
      if (ev.picks.some((p) => p.marketCategory === 'game_total')) counts.game_total += 1;
      if (ev.picks.some((p) => p.marketCategory === 'home_total' || p.marketCategory === 'away_total')) {
        counts.team_total += 1;
      }
      if (ev.picks.some((p) => p.marketCategory === 'h1_game_total' || p.marketCategory === 'h1_team_total')) {
        counts.h1_total += 1;
      }
    }
    return { counts, historyBlocked, h1Blocked, firstGateReason };
  }, [matchingFixtures, evaluations]);

  const formattedNextDate = formatShortDate(nextGameDate);

  const marketCatalogRows: MarketOverviewRow[] = useMemo(() => {
    const noGamesReason =
      day === 'today'
        ? formattedNextDate
          ? `No basketball games today. Next games on ${formattedNextDate}.`
          : 'No basketball games today.'
        : 'No basketball games match this date and league filter.';

    const totalsReason = (
      count: number,
      extraGate?: string
    ): { status: 'active' | 'gated'; badge: string; reason: string } => {
      if (matchingFixtures.length === 0) {
        return {
          status: 'gated',
          badge: 'No games',
          reason: noGamesReason,
        };
      }
      if (count > 0) {
        return {
          status: 'active',
          badge: `${count} ${count === 1 ? 'game' : 'games'}`,
          reason: extraGate || 'Model totals active (probabilities from prior-season + current-season ratings).',
        };
      }
      return {
        status: 'gated',
        badge: 'Gated',
        reason:
          extraGate ||
          categoryStats.firstGateReason ||
          'Evidence gate withheld picks for this market on the current slate.',
      };
    };

    const gt = totalsReason(categoryStats.counts.game_total);
    const tt = totalsReason(categoryStats.counts.team_total);
    const h1 = totalsReason(
      categoryStats.counts.h1_total,
      categoryStats.h1Blocked > 0
        ? `1st half box score history unavailable for ${categoryStats.h1Blocked} ${
            categoryStats.h1Blocked === 1 ? 'game' : 'games'
          }.`
        : undefined
    );

    return [
      {
        id: 'moneyline',
        label: 'Moneyline',
        subtitle: 'Full-game winner',
        status: 'withheld',
        badge: 'Withheld',
        reason: 'Totals model only — moneyline picks are not enabled or calibrated.',
      },
      {
        id: 'spread',
        label: 'Spread',
        subtitle: 'Point handicap',
        status: 'withheld',
        badge: 'Withheld',
        reason: 'Totals model only — point spread picks are not enabled or calibrated.',
      },
      {
        id: 'game_total',
        label: 'Game totals',
        subtitle: 'Full-game Over / Under',
        status: gt.status,
        badge: gt.badge,
        reason: gt.reason,
        count: categoryStats.counts.game_total,
      },
      {
        id: 'team_total',
        label: 'Team totals',
        subtitle: 'Home & away Over / Under',
        status: tt.status,
        badge: tt.badge,
        reason: tt.reason,
        count: categoryStats.counts.team_total,
      },
      {
        id: 'h1_total',
        label: '1st half totals',
        subtitle: '1H game & team Over / Under',
        status: h1.status,
        badge: h1.badge,
        reason: h1.reason,
        count: categoryStats.counts.h1_total,
      },
    ];
  }, [day, formattedNextDate, matchingFixtures.length, categoryStats]);

  const handleToggleSave = (fixtureId: string) => {
    const isNowSaved = toggleStoredSavedFixture(fixtureId);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (isNowSaved) next.add(fixtureId);
      else next.delete(fixtureId);
      return next;
    });
  };

  const handleAddToSlip = (fixture: Fixture, pick: BasketballPickCandidate) => {
    const homeName = resolveBasketballTeamDisplayName(fixture.homeTeam);
    const awayName = resolveBasketballTeamDisplayName(fixture.awayTeam);
    addManualSlipLeg({
      matchId: fixture.id,
      sport: 'basketball',
      homeTeamName: homeName,
      awayTeamName: awayName,
      matchLabel: `${homeName} vs ${awayName}`,
      competitionName: fixture.competition?.name || fixture.basketballStats?.league || 'Basketball',
      kickoffTime: fixture.kickoffTime,
      marketCode: pick.marketCode,
      marketName: pick.marketScope || 'Basketball Total',
      selection: pick.selection,
      calibratedProbability: pick.calibratedProbability,
      confidenceTier:
        pick.tier === 'HIGH' ? 'HIGH' : pick.tier === 'MEDIUM' ? 'MEDIUM' : 'LOW',
      decimalOdds: pick.marketOdds ?? null,
      bookmakerName: pick.bookmakerName ?? null,
      priceAgeLabel: pick.isModelLine ? 'model line' : null,
      oneLineWhy: pick.evidenceLine,
      addedAt: new Date().toISOString(),
    });
    setAddedSlipKeys((prev) => {
      const next = new Set(prev);
      next.add(`${fixture.id}::${pick.marketCode}`);
      return next;
    });
  };

  const manualLegCount = addedSlipKeys.size;
  const isWithheldTab = activeTab === 'moneyline' || activeTab === 'spread';

  const marketCards = useMemo(() => {
    if (isWithheldTab) return [];
    const cards: Array<{
      fixture: Fixture;
      pick: BasketballPickCandidate | null;
      reason: string | null;
      isEarlySeason: boolean;
    }> = [];

    for (const fixture of matchingFixtures) {
      const ev = evaluations?.[fixture.id];
      const isEarlySeason = Boolean(
        !ev?.needsHistory && (ev?.isEarlySeason ?? fixture.basketballStats?.isEarlySeason)
      );

      if (!ev || ev.needsHistory) {
        cards.push({
          fixture,
          pick: null,
          reason:
            ev?.abstentionReason ||
            fixture.basketballStats?.abstentionReason ||
            'Needs more games before generating picks',
          isEarlySeason: false,
        });
        continue;
      }

      if (activeTab === 'h1_total' && (fixture.basketballStats?.needsH1History || ev.projection?.needsH1History)) {
        cards.push({
          fixture,
          pick: null,
          reason: '1st half box score history unavailable for this matchup.',
          isEarlySeason: false,
        });
        continue;
      }

      const matching = ev.picks.filter((p) => pickMatchesTab(p.marketCategory, activeTab));
      const best =
        (ev.topPick && matching.some((p) => p.marketCode === ev.topPick?.marketCode)
          ? ev.topPick
          : matching[0]) || null;

      if (best) {
        cards.push({ fixture, pick: best, reason: null, isEarlySeason });
      } else {
        cards.push({
          fixture,
          pick: null,
          reason:
            ev.abstentionReason ||
            'No line in this market cleared confidence gates.',
          isEarlySeason,
        });
      }
    }
    return cards;
  }, [isWithheldTab, matchingFixtures, evaluations, activeTab]);

  return (
    <div className="space-y-4">
      <header className="space-y-2 pt-1">
        <div className="flex items-start justify-between gap-2.5 flex-wrap">
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-[24px] sm:text-[26px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em] flex items-center gap-2">
              <Search className="w-5 h-5 text-[var(--accent)] shrink-0" />
              <span>Basketball markets</span>
            </h1>
            <p className="text-[12.5px] text-[var(--text-2)] leading-[1.45]">
              Moneyline, spread, and totals availability. Picks are shown only when the totals model is enabled and clears evidence gates.
            </p>
          </div>
          <Link
            href="/slips?sport=basketball"
            className="min-h-[44px] px-3 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[12px] font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Slip builder{manualLegCount > 0 ? ` (${manualLegCount})` : ''}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </Link>
        </div>
      </header>

      {/* Date, League & Search Filters */}
      <section
        aria-label="Basketball market filters"
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 space-y-3"
      >
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          {([
            { id: 'today', label: 'Today' },
            { id: 'tomorrow', label: 'Tomorrow' },
            { id: 'ALL', label: 'All upcoming' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDay(opt.id)}
              className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-semibold whitespace-nowrap border shrink-0 transition-colors ${
                day === opt.id
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
                  : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          {([
            { id: 'ALL', label: 'All leagues' },
            { id: 'comp_ncaab', label: 'NCAAB' },
            { id: 'comp_nba', label: 'NBA' },
            { id: 'comp_euroleague', label: 'EuroLeague' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLeague(opt.id)}
              className={`min-h-[38px] px-3 rounded-[10px] text-[12px] font-medium whitespace-nowrap border shrink-0 transition-colors ${
                league === opt.id
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)] font-semibold'
                  : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
            <Search className="w-4 h-4 text-[var(--text-3)]" strokeWidth={2} />
          </div>
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search basketball team or league"
            className="w-full min-h-[44px] pl-10 pr-10 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] focus-visible:outline-none focus-visible:border-[var(--accent)]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear search"
              className="absolute inset-y-0 right-0 min-w-[44px] flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </section>

      {/* Complete Basketball Market Directory (always lists Moneyline, Spread, Totals with reasons) */}
      <section aria-label="Basketball market availability" className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="font-display text-[15px] font-bold text-[var(--text)]">
            All basketball markets
          </h2>
          {activeTab !== 'ALL' && (
            <button
              type="button"
              onClick={() => setActiveTab('ALL')}
              className="text-[12px] font-semibold text-[var(--accent)] hover:underline"
            >
              Show all
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {marketCatalogRows.map((row) => {
            const isSelected = activeTab === row.id;
            const badgeStyle =
              row.status === 'active'
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                : row.status === 'withheld'
                ? 'bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--line)]'
                : 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35';

            return (
              <button
                key={row.id}
                type="button"
                onClick={() => setActiveTab(isSelected ? 'ALL' : row.id)}
                className={`text-left rounded-[16px] p-3.5 border transition-colors space-y-1.5 ${
                  isSelected
                    ? 'bg-[var(--accent-soft)]/40 border-[var(--accent)]/50'
                    : 'bg-[var(--surface)] border-[var(--line)] hover:border-[var(--accent)]/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-[var(--text)] flex items-center gap-1.5">
                      {row.status === 'withheld' && (
                        <Lock className="w-3.5 h-3.5 text-[var(--text-3)] shrink-0" />
                      )}
                      <span>{row.label}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">{row.subtitle}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-[8px] border text-[11px] font-semibold shrink-0 whitespace-nowrap ${badgeStyle}`}
                  >
                    {row.badge}
                  </span>
                </div>
                <p className="text-[11.5px] text-[var(--text-2)] leading-[1.4]">
                  {cleanDisplayText(row.reason)}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Withheld Market Explanation Banner */}
      {isWithheldTab ? (
        <section className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-5 space-y-2.5">
          <div className="inline-flex items-center gap-2 text-[13.5px] font-bold text-[var(--text)]">
            <Lock className="w-4 h-4 text-[var(--text-2)] shrink-0" />
            <span>
              {activeTab === 'moneyline' ? 'Moneyline picks withheld' : 'Spread picks withheld'}
            </span>
          </div>
          <p className="text-[12.5px] text-[var(--text-2)] leading-[1.5]">
            {activeTab === 'moneyline'
              ? 'The basketball engine is calibrated strictly for points totals (game total, team totals, and 1st half totals). Moneyline probabilities and picks are intentionally withheld rather than shown without calibration.'
              : 'The basketball engine is calibrated strictly for points totals (game total, team totals, and 1st half totals). Point spread probabilities and picks are intentionally withheld rather than shown without calibration.'}
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('game_total')}
            className="min-h-[42px] px-4 rounded-[11px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold inline-flex items-center gap-1.5"
          >
            <span>View active totals markets</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </section>
      ) : isLoading ? (
        <div className="space-y-2.5 animate-pulse" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-[18px] bg-[var(--surface)] border border-[var(--line)]" />
          ))}
        </div>
      ) : error && matchingFixtures.length === 0 ? (
        <div className="rounded-[18px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-5 text-[13px] text-[var(--text)]">
          {cleanDisplayText(error)}
        </div>
      ) : matchingFixtures.length === 0 ? (
        <div
          data-testid="basketball-markets-empty"
          className="border border-dashed border-[var(--border-strong)] bg-[var(--surface)] rounded-[18px] p-6 text-center space-y-3"
        >
          <div className="w-[46px] h-[46px] rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-2)] mx-auto">
            <Calendar className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="font-display text-[15px] font-semibold text-[var(--text)]">
            {day === 'today'
              ? formattedNextDate
                ? `No basketball games today. Next games on ${formattedNextDate}`
                : 'No basketball games today.'
              : 'No basketball games scheduled'}
          </div>
          <p className="text-[12.5px] text-[var(--text-2)] max-w-sm mx-auto leading-[1.5]">
            {league === 'comp_nba' || league === 'comp_euroleague'
              ? 'No games are stored for this league yet. Try All leagues or NCAAB.'
              : 'Try switching to All upcoming dates or clearing your search.'}
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {day !== 'ALL' && (
              <button
                type="button"
                onClick={() => setDay('ALL')}
                className="min-h-[42px] px-4 rounded-[11px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold"
              >
                Show upcoming games
              </button>
            )}
            {league !== 'ALL' && (
              <button
                type="button"
                onClick={() => setLeague('ALL')}
                className="min-h-[42px] px-4 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] text-[12.5px] font-semibold"
              >
                All basketball leagues
              </button>
            )}
          </div>
        </div>
      ) : (
        <section aria-label="Basketball games and totals markets" className="space-y-3">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-2)] px-0.5">
            <span>
              Showing {marketCards.length} {marketCards.length === 1 ? 'game' : 'games'}
              {activeTab !== 'ALL' ? ` · ${marketCatalogRows.find((r) => r.id === activeTab)?.label || activeTab}` : ''}
            </span>
            <Link href="/fixtures?sport=basketball" className="font-semibold text-[var(--accent)] hover:underline">
              Open fixtures
            </Link>
          </div>

          {marketCards.map(({ fixture, pick, reason, isEarlySeason }) => {
            const homeName = resolveBasketballTeamDisplayName(fixture.homeTeam);
            const awayName = resolveBasketballTeamDisplayName(fixture.awayTeam);
            const isSaved = savedIds.has(fixture.id);
            const slipKey = pick ? `${fixture.id}::${pick.marketCode}` : '';
            const isAdded = Boolean(pick && addedSlipKeys.has(slipKey));

            return (
              <article
                key={fixture.id}
                className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-2)]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-[var(--text)] truncate">
                      {cleanDisplayText(fixture.basketballStats?.league || fixture.competition?.code || 'Basketball')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums whitespace-nowrap">{formatKickoff(fixture.kickoffTime)}</span>
                    {isEarlySeason && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30">
                        Early season
                      </span>
                    )}
                  </div>
                  {pick && (
                    <span className={`px-2 py-0.5 rounded-[8px] border text-[10.5px] font-bold ${tierBadgeClass(pick.tier)}`}>
                      {tierLabel(pick.tier)}
                    </span>
                  )}
                </div>

                <Link href={`/matches/${fixture.id}`} className="flex items-center justify-between gap-2 group">
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        crestUrl={fixture.homeTeam.crestUrl}
                        teamName={homeName}
                        teamAbbr={fixture.homeTeam.tla}
                        canonicalTeamId={fixture.homeTeam.id}
                        size={24}
                      />
                      <span className="text-[14px] font-bold text-[var(--text)] group-hover:text-[var(--accent)] truncate">
                        {cleanDisplayText(homeName)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        crestUrl={fixture.awayTeam.crestUrl}
                        teamName={awayName}
                        teamAbbr={fixture.awayTeam.tla}
                        canonicalTeamId={fixture.awayTeam.id}
                        size={24}
                      />
                      <span className="text-[14px] font-bold text-[var(--text)] group-hover:text-[var(--accent)] truncate">
                        {cleanDisplayText(awayName)}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-3)] group-hover:text-[var(--accent)] shrink-0" />
                </Link>

                {pick ? (
                  <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-3 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 flex-wrap">
                      <span className="text-[13.5px] font-bold text-[var(--text)]">
                        {cleanDisplayText(pick.selection)}
                      </span>
                      <span className="text-[13px] font-bold text-[var(--accent)] tabular-nums">
                        {(pick.calibratedProbability * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-2)]">
                      {cleanDisplayText(pick.priceSource || 'model line - no market price')} · Proj {pick.projectedMean.toFixed(1)} (±{pick.projectedStd.toFixed(1)})
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 p-3 flex items-start gap-2 text-[12px] text-[var(--text)]">
                    <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                    <span>{cleanDisplayText(reason || 'Pick withheld by evidence gate.')}</span>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSave(fixture.id)}
                    className={`min-h-[42px] px-3.5 rounded-[11px] border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 ${
                      isSaved
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)]'
                    }`}
                  >
                    <Bookmark className="w-4 h-4 shrink-0" fill={isSaved ? 'currentColor' : 'none'} />
                    <span>{isSaved ? 'Saved' : 'Save'}</span>
                  </button>

                  {pick ? (
                    <button
                      type="button"
                      onClick={() => handleAddToSlip(fixture, pick)}
                      className={`flex-1 min-h-[42px] px-3.5 rounded-[11px] border text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 ${
                        isAdded
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--accent-fill)] border-transparent text-[var(--accent-ink)]'
                      }`}
                    >
                      {isAdded ? (
                        <>
                          <Check className="w-4 h-4 shrink-0" />
                          <span>Added to slip</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-4 h-4 shrink-0" />
                          <span>Add to slip</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <Link
                      href={`/matches/${fixture.id}`}
                      className="flex-1 min-h-[42px] px-3.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text)] inline-flex items-center justify-center"
                    >
                      View details
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
