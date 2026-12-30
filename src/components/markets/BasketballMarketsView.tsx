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
  Sparkles,
  X,
} from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import ChangePlanSheet from '@/components/ChangePlanSheet';
import { useLiveFixtures } from '@/lib/hooks/useLiveFixtures';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  DEFAULT_DISPLAY_TIME_ZONE,
  addDaysToIsoDate,
  formatDateInTimeZone,
  formatDateSelectionParam,
  formatMatchDateTime,
  getClientTimeZone,
  parseSelectedDatesParam,
} from '@/lib/utils/dateWindow';
import {
  resolveBasketballTeamDisplayName,
  resolveBasketballTeamShortName,
} from '@/lib/basketball/teamDisplay';
import {
  BASKETBALL_ALL_CATEGORIES,
  BASKETBALL_CATEGORY_LABELS,
  isHalfScoreBasketballCategory,
  type BasketballMarketCategory,
} from '@/lib/basketball/markets';
import type {
  BasketballLineLadderOption,
  BasketballPickCandidate,
} from '@/lib/basketball/picker';
import {
  addManualSlipLeg,
  getStoredManualSlipLegs,
  getStoredSavedFixtures,
  toggleStoredSavedFixture,
} from '@/lib/storage/userStorage';
import { UPGRADE_TO_SEE_ALL_LABEL } from '@/lib/tiers';
import type { Fixture } from '@/types';

type ViewMode = 'top' | 'by_market';
type SelectedFamily = 'ALL' | BasketballMarketCategory;

interface MarketFamilyMeta {
  id: BasketballMarketCategory;
  label: string;
  subtitle: string;
}

const FAMILY_META: Record<BasketballMarketCategory, MarketFamilyMeta> = {
  moneyline: { id: 'moneyline', label: 'Moneyline', subtitle: 'Full-game winner' },
  spread: { id: 'spread', label: 'Spread', subtitle: 'Point handicap ladder' },
  game_total: { id: 'game_total', label: 'Game total', subtitle: 'Full-game Over / Under ladder' },
  home_total: { id: 'home_total', label: 'Home team total', subtitle: 'Home points Over / Under ladder' },
  away_total: { id: 'away_total', label: 'Away team total', subtitle: 'Away points Over / Under ladder' },
  h1_moneyline: { id: 'h1_moneyline', label: '1st half moneyline', subtitle: '1H winner (requires half scores)' },
  h1_spread: { id: 'h1_spread', label: '1st half spread', subtitle: '1H handicap (requires half scores)' },
  h1_game_total: { id: 'h1_game_total', label: '1st half game total', subtitle: '1H Over / Under (requires half scores)' },
  h1_team_total: { id: 'h1_team_total', label: '1st half team total', subtitle: '1H team points (requires half scores)' },
};

type FinderDirection = 'over' | 'under' | 'any';

interface FinderVariant {
  id: string;
  category: BasketballMarketCategory;
  direction: FinderDirection;
  label: string;
  subtitle: string;
}

const TOTAL_CATEGORIES: BasketballMarketCategory[] = [
  'game_total',
  'home_total',
  'away_total',
  'h1_game_total',
  'h1_team_total',
];

// One tile per option, like the football Market Finder. Totals get separate Over and Under tiles.
const FINDER_VARIANTS: FinderVariant[] = BASKETBALL_ALL_CATEGORIES.flatMap((cat): FinderVariant[] => {
  const meta = FAMILY_META[cat];
  if (TOTAL_CATEGORIES.includes(cat)) {
    return [
      { id: `${cat}:under`, category: cat, direction: 'under' as const, label: `${meta.label} Under`, subtitle: meta.subtitle },
      { id: `${cat}:over`, category: cat, direction: 'over' as const, label: `${meta.label} Over`, subtitle: meta.subtitle },
    ];
  }
  return [{ id: `${cat}:any`, category: cat, direction: 'any' as const, label: meta.label, subtitle: meta.subtitle }];
});

function findVariant(id: string | null): FinderVariant | null {
  if (!id) return null;
  return FINDER_VARIANTS.find((v) => v.id === id) || null;
}

function optionDirectionMatches(code: string, direction: FinderDirection): boolean {
  if (direction === 'any') return true;
  return direction === 'under' ? /_UNDER$/.test(code) : /_OVER$/.test(code);
}

const FINDER_MIN_PROBABILITY = 0.6;

function pickToOption(p: BasketballPickCandidate): BasketballLineLadderOption {
  return {
    marketCode: p.marketCode,
    marketCategory: p.marketCategory,
    side: p.side,
    selection: p.selection,
    line: p.line,
    rawProbability: p.rawProbability,
    calibratedProbability: p.calibratedProbability,
    probIntervalPct: p.probIntervalPct,
    fairOdds: p.fairOdds,
    tier: p.tier,
    isExperimental: p.isExperimental,
  };
}

// Builds the card pick for one option of the finder: the line that is closest to the
// projection while still clearing the confidence floor; otherwise the strongest line available.
function buildVariantPick(
  picks: BasketballPickCandidate[],
  variant: FinderVariant
): { pick: BasketballPickCandidate | null; clears: boolean } {
  const options: Array<{ opt: BasketballLineLadderOption; base: BasketballPickCandidate }> = [];
  const seen = new Set<string>();
  for (const base of picks) {
    for (const opt of [pickToOption(base), ...(base.lineLadder || [])]) {
      if (!optionDirectionMatches(opt.marketCode, variant.direction)) continue;
      const key = `${opt.marketCode}_${opt.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ opt, base });
    }
  }
  if (options.length === 0) return { pick: null, clears: false };

  const clearing = options
    .filter((o) => o.opt.calibratedProbability >= FINDER_MIN_PROBABILITY)
    .sort((a, b) => a.opt.calibratedProbability - b.opt.calibratedProbability);
  const chosen =
    clearing[0] ||
    options.slice().sort((a, b) => b.opt.calibratedProbability - a.opt.calibratedProbability)[0];

  const ladder = options
    .map((o) => o.opt)
    .sort((a, b) => a.line - b.line || a.marketCode.localeCompare(b.marketCode));
  const { opt, base } = chosen;
  return {
    clears: clearing.length > 0,
    pick: {
      ...base,
      marketCode: opt.marketCode,
      side: opt.side,
      selection: opt.selection,
      line: opt.line,
      rawProbability: opt.rawProbability,
      calibratedProbability: opt.calibratedProbability,
      probIntervalPct: opt.probIntervalPct,
      fairOdds: opt.fairOdds,
      tier: opt.tier,
      isExperimental: opt.isExperimental,
      marketOdds: null,
      impliedProbability: null,
      expectedValue: null,
      isModelLine: true,
      lineLadder: ladder,
    },
  };
}

interface MarketOverviewRow {
  id: BasketballMarketCategory;
  label: string;
  subtitle: string;
  status: 'active' | 'experimental' | 'gated';
  badge: string;
  reason: string;
  count: number;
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
  const formatted = formatMatchDateTime(iso);
  return formatted === 'TBD' ? 'Scheduled' : formatted;
}

function tierBadgeClass(tier: BasketballPickCandidate['tier'], isExperimental?: boolean): string {
  if (isExperimental) return 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35';
  if (tier === 'HIGH') return 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40';
  if (tier === 'MEDIUM') return 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/40';
  return 'bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--line)]';
}

function tierLabel(tier: BasketballPickCandidate['tier'], isExperimental?: boolean): string {
  if (isExperimental) return 'Experimental';
  if (tier === 'HIGH') return 'High';
  if (tier === 'MEDIUM') return 'Medium';
  if (tier === 'SPECULATIVE') return 'Low';
  return 'Abstain';
}

export default function BasketballMarketsView() {
  const [day, setDay] = useState<string>('today');
  const [league, setLeague] = useState<'ALL' | 'comp_nba' | 'comp_ncaab' | 'comp_euroleague'>('ALL');
  const [clientTz, setClientTz] = useState<string>(DEFAULT_DISPLAY_TIME_ZONE);
  const [urlHydrated, setUrlHydrated] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('top');
  const [activeFamily, setActiveFamily] = useState<SelectedFamily>('ALL');
  const [finderVariantId, setFinderVariantId] = useState<string | null>(null);
  const [selectedLadderByCard, setSelectedLadderByCard] = useState<Record<string, string>>({});
  const [searchInput, setSearchInput] = useState('');
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [addedSlipKeys, setAddedSlipKeys] = useState<Set<string>>(new Set());
  const [upgradeSheetOpen, setUpgradeSheetOpen] = useState(false);

  useEffect(() => {
    setSavedIds(new Set(getStoredSavedFixtures()));
    const legs = getStoredManualSlipLegs();
    setAddedSlipKeys(new Set(legs.map((l) => `${l.matchId}::${l.marketCode}`)));

    const tz = getClientTimeZone();
    setClientTz(tz);

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const rawLeague = params.get('league') || params.get('competition') || '';
      const firstLeague = rawLeague.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)[0];
      if (firstLeague === 'comp_nba' || firstLeague === 'comp_ncaab' || firstLeague === 'comp_euroleague') {
        setLeague(firstLeague);
      }

      const urlVariant = findVariant(params.get('market'));
      if (params.get('screen') === 'results' && urlVariant) {
        setViewMode('by_market');
        setActiveFamily(urlVariant.category);
        setFinderVariantId(urlVariant.id);
      }

      const rawDate = params.get('date') || params.get('day');
      if (rawDate) {
        const lower = rawDate.trim().toLowerCase();
        if (lower === 'all') {
          setDay('ALL');
        } else if (lower === 'today' || lower === 'tomorrow') {
          setDay(lower);
        } else {
          const parsed = parseSelectedDatesParam(rawDate, tz, new Date());
          const token = formatDateSelectionParam(parsed);
          if (token) setDay(token);
        }
      }
      setUrlHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!urlHydrated || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const todayIso = formatDateInTimeZone(new Date(), clientTz);
    params.delete('day');
    params.delete('competition');
    params.delete('competition_id');
    params.set('sport', 'basketball');

    if (day === 'ALL') {
      params.delete('date');
    } else if (day === 'today') {
      params.set('date', todayIso);
    } else if (day === 'tomorrow') {
      params.set('date', addDaysToIsoDate(todayIso, 1));
    } else {
      params.set('date', day);
    }

    if (league !== 'ALL') {
      params.set('league', league);
    } else {
      params.delete('league');
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [urlHydrated, day, league, clientTz]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      const v = findVariant(params.get('market'));
      if (params.get('screen') === 'results' && v) {
        setViewMode('by_market');
        setActiveFamily(v.category);
        setFinderVariantId(v.id);
      } else {
        setFinderVariantId(null);
        setActiveFamily('ALL');
      }
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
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
    'main',
    urlHydrated ? clientTz : undefined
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

  const familyStats = useMemo(() => {
    const counts: Record<BasketballMarketCategory, number> = {
      moneyline: 0,
      spread: 0,
      game_total: 0,
      home_total: 0,
      away_total: 0,
      h1_moneyline: 0,
      h1_spread: 0,
      h1_game_total: 0,
      h1_team_total: 0,
    };
    const experimentalCounts: Record<BasketballMarketCategory, number> = { ...counts };
    const dropReasons: Partial<Record<BasketballMarketCategory, string>> = {};
    let h1Blocked = 0;

    for (const f of matchingFixtures) {
      const ev = evaluations?.[f.id];
      if (!ev || ev.predictionLocked) continue;

      if (f.basketballStats?.needsH1History || ev.projection?.needsH1History) {
        h1Blocked += 1;
      }

      if (ev.checkedMarkets) {
        for (const cm of ev.checkedMarkets) {
          if (cm.status === 'DROPPED' && !dropReasons[cm.marketCategory]) {
            dropReasons[cm.marketCategory] = cm.reason;
          }
        }
      }

      const seenCats = new Set<BasketballMarketCategory>();
      for (const p of ev.picks || []) {
        if (!seenCats.has(p.marketCategory)) {
          seenCats.add(p.marketCategory);
          counts[p.marketCategory] += 1;
          if (p.isExperimental) experimentalCounts[p.marketCategory] += 1;
        }
      }
    }

    return { counts, experimentalCounts, dropReasons, h1Blocked };
  }, [matchingFixtures, evaluations]);

  const formattedNextDate = formatShortDate(nextGameDate);

  const marketCatalogRows: MarketOverviewRow[] = useMemo(() => {
    const noGamesReason =
      day === 'today'
        ? formattedNextDate
          ? `No basketball games today. Next games on ${formattedNextDate}.`
          : 'No basketball games today.'
        : 'No basketball games match this date and league filter.';

    return BASKETBALL_ALL_CATEGORIES.map((cat) => {
      const meta = FAMILY_META[cat];
      const count = familyStats.counts[cat];
      const expCount = familyStats.experimentalCounts[cat];

      if (matchingFixtures.length === 0) {
        return {
          id: cat,
          label: meta.label,
          subtitle: meta.subtitle,
          status: 'gated' as const,
          badge: 'No games',
          reason: noGamesReason,
          count: 0,
        };
      }

      if (count > 0 && expCount === count) {
        return {
          id: cat,
          label: meta.label,
          subtitle: meta.subtitle,
          status: 'experimental' as const,
          badge: `Experimental · ${count}`,
          reason: 'Did not beat baseline in walk-forward check; hidden from Daily best and Slip builder.',
          count,
        };
      }

      if (count > 0) {
        return {
          id: cat,
          label: meta.label,
          subtitle: meta.subtitle,
          status: 'active' as const,
          badge: `${count} ${count === 1 ? 'game' : 'games'}`,
          reason: 'Calibrated from joint bivariate normal (H, A) model.',
          count,
        };
      }

      const h1Extra =
        isHalfScoreBasketballCategory(cat) && familyStats.h1Blocked > 0
          ? `1st half box score history unavailable for ${familyStats.h1Blocked} ${
              familyStats.h1Blocked === 1 ? 'game' : 'games'
            }.`
          : null;

      return {
        id: cat,
        label: meta.label,
        subtitle: meta.subtitle,
        status: 'gated' as const,
        badge: 'Gated',
        reason:
          familyStats.dropReasons[cat] ||
          h1Extra ||
          'Evidence gate withheld picks for this family on the current slate.',
        count: 0,
      };
    });
  }, [day, formattedNextDate, matchingFixtures.length, familyStats]);

  const handleToggleSave = (fixtureId: string) => {
    const isNowSaved = toggleStoredSavedFixture(fixtureId);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (isNowSaved) next.add(fixtureId);
      else next.delete(fixtureId);
      return next;
    });
  };

  const handleAddToSlip = (
    fixture: Fixture,
    pick: BasketballPickCandidate,
    activeOption?: BasketballLineLadderOption | null
  ) => {
    if (pick.isExperimental || fixture.basketballStats?.isEarlySeason) return;
    const marketCode = activeOption?.marketCode || pick.marketCode;
    const selection = activeOption?.selection || pick.selection;
    const calibratedProbability = activeOption?.calibratedProbability ?? pick.calibratedProbability;
    const tier = activeOption?.tier || pick.tier;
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
      marketCode,
      marketName: pick.marketScope || BASKETBALL_CATEGORY_LABELS[pick.marketCategory],
      selection,
      calibratedProbability,
      confidenceTier: tier === 'HIGH' ? 'HIGH' : tier === 'MEDIUM' ? 'MEDIUM' : 'LOW',
      decimalOdds: activeOption ? null : pick.marketOdds ?? null,
      bookmakerName: activeOption ? null : pick.bookmakerName ?? null,
      priceAgeLabel: activeOption || pick.isModelLine ? 'Fair odds (no live price)' : null,
      oneLineWhy: pick.evidenceLine,
      addedAt: new Date().toISOString(),
    });
    setAddedSlipKeys((prev) => {
      const next = new Set(prev);
      next.add(`${fixture.id}::${marketCode}`);
      return next;
    });
  };

  const manualLegCount = addedSlipKeys.size;

  const finderVariant = useMemo(() => findVariant(finderVariantId), [finderVariantId]);

  const variantStats = useMemo(() => {
    const stats: Record<string, { games: number; clearing: number; blocked: number }> = {};
    for (const v of FINDER_VARIANTS) {
      let games = 0;
      let clearing = 0;
      let blocked = 0;
      for (const f of matchingFixtures) {
        const ev = evaluations?.[f.id];
        if (!ev || ev.predictionLocked || ev.needsHistory) continue;
        if (
          isHalfScoreBasketballCategory(v.category) &&
          (f.basketballStats?.needsH1History || ev.projection?.needsH1History)
        ) {
          blocked += 1;
          continue;
        }
        const built = buildVariantPick(
          (ev.picks || []).filter((p) => p.marketCategory === v.category),
          v
        );
        if (built.pick) {
          games += 1;
          if (built.clears) clearing += 1;
        }
      }
      stats[v.id] = { games, clearing, blocked };
    }
    return stats;
  }, [matchingFixtures, evaluations]);

  const marketCards = useMemo(() => {
    const cards: Array<{
      fixture: Fixture;
      locked: boolean;
      lockedLabel?: string;
      pick: BasketballPickCandidate | null;
      alternatives: BasketballPickCandidate[];
      droppedReasons: Array<{ label: string; reason: string }>;
      reason: string | null;
      isEarlySeason: boolean;
    }> = [];

    for (const fixture of matchingFixtures) {
      const ev = evaluations?.[fixture.id];
      const locked = Boolean(fixture.predictionLocked || ev?.predictionLocked);
      if (locked) {
        cards.push({
          fixture,
          locked: true,
          lockedLabel: fixture.lockedLabel || ev?.lockedLabel || UPGRADE_TO_SEE_ALL_LABEL,
          pick: null,
          alternatives: [],
          droppedReasons: [],
          reason: null,
          isEarlySeason: false,
        });
        continue;
      }

      const isEarlySeason = Boolean(
        !ev?.needsHistory && (ev?.isEarlySeason ?? fixture.basketballStats?.isEarlySeason)
      );
      const droppedReasons = (ev?.checkedMarkets || [])
        .filter((c) => c.status === 'DROPPED')
        .map((c) => ({ label: c.label, reason: c.reason }));

      if (!ev || ev.needsHistory) {
        cards.push({
          fixture,
          locked: false,
          pick: null,
          alternatives: [],
          droppedReasons,
          reason:
            ev?.abstentionReason ||
            fixture.basketballStats?.abstentionReason ||
            'Needs more games before generating picks',
          isEarlySeason: false,
        });
        continue;
      }

      if (
        activeFamily !== 'ALL' &&
        isHalfScoreBasketballCategory(activeFamily) &&
        (fixture.basketballStats?.needsH1History || ev.projection?.needsH1History)
      ) {
        cards.push({
          fixture,
          locked: false,
          pick: null,
          alternatives: [],
          droppedReasons,
          reason: '1st half box score history unavailable for this matchup.',
          isEarlySeason: false,
        });
        continue;
      }

      const matching =
        activeFamily === 'ALL'
          ? ev.picks
          : ev.picks.filter((p) => p.marketCategory === activeFamily);

      if (finderVariant) {
        const built = buildVariantPick(matching, finderVariant);
        cards.push({
          fixture,
          locked: false,
          pick: built.pick,
          alternatives: [],
          droppedReasons,
          reason: built.pick
            ? null
            : ev.checkedMarkets?.find((c) => c.marketCategory === finderVariant.category)?.reason ||
              ev.abstentionReason ||
              `No ${finderVariant.label} line was offered for this game by the model.`,
          isEarlySeason,
        });
        continue;
      }

      const best =
        activeFamily === 'ALL'
          ? ev.topPick || matching[0] || null
          : matching.slice().sort((a, b) => b.calibratedProbability - a.calibratedProbability)[0] ||
            null;

      const alternatives =
        activeFamily === 'ALL'
          ? (ev.recommendedAlternatives || [])
              .filter((p) => !best || p.marketCode !== best.marketCode || p.line !== best.line)
              .slice(0, 3)
          : matching
              .filter((p) => !best || p.marketCode !== best.marketCode || p.line !== best.line)
              .slice(0, 3);

      cards.push({
        fixture,
        locked: false,
        pick: best,
        alternatives,
        droppedReasons,
        reason: best
          ? null
          : ev.checkedMarkets?.find((c) => c.marketCategory === activeFamily)?.reason ||
            ev.abstentionReason ||
            'No line in this market cleared confidence gates.',
        isEarlySeason,
      });
    }

    if (finderVariant) {
      return cards.sort((a, b) => {
        if (a.locked !== b.locked) return a.locked ? 1 : -1;
        const pa = a.pick ? a.pick.calibratedProbability : -1;
        const pb = b.pick ? b.pick.calibratedProbability : -1;
        return pb - pa;
      });
    }
    if (viewMode === 'top') {
      return cards.sort((a, b) => {
        if (a.locked !== b.locked) return a.locked ? 1 : -1;
        const pa = a.pick && !a.pick.isExperimental ? a.pick.calibratedProbability : -1;
        const pb = b.pick && !b.pick.isExperimental ? b.pick.calibratedProbability : -1;
        return pb - pa;
      });
    }
    return cards;
  }, [matchingFixtures, evaluations, activeFamily, viewMode, finderVariant]);

  const handleSelectFamily = (cat: SelectedFamily) => {
    setActiveFamily(cat);
    if (cat !== 'ALL') setViewMode('by_market');
  };

  // Opens the results page for one option (new page, browser Back returns to the option list).
  const openVariant = (v: FinderVariant) => {
    setViewMode('by_market');
    setActiveFamily(v.category);
    setFinderVariantId(v.id);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('screen', 'results');
      params.set('market', v.id);
      window.history.pushState(null, '', `${window.location.pathname}?${params.toString()}`);
      window.scrollTo({ top: 0 });
    }
  };

  const closeVariant = () => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('screen') === 'results') {
        window.history.back();
        return;
      }
    }
    setFinderVariantId(null);
    setActiveFamily('ALL');
  };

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
              9 calibrated families derived from the joint (H, A) score distribution — Moneyline, Spread, Totals &amp; 1st half. No quarter markets.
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

      {/* Date, League, View Switch & Search */}
      <section
        aria-label="Basketball market filters"
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 space-y-3"
      >
        <div className="grid grid-cols-2 gap-1.5 bg-[var(--surface-2)] p-1 rounded-[12px] border border-[var(--line)]">
          <button
            type="button"
            onClick={() => {
              setViewMode('top');
              setActiveFamily('ALL');
              setFinderVariantId(null);
            }}
            className={`min-h-[38px] rounded-[9px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              viewMode === 'top'
                ? 'bg-[var(--surface)] text-[var(--accent)] border border-[var(--accent)]/40'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Top picks</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('by_market')}
            className={`min-h-[38px] rounded-[9px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              viewMode === 'by_market'
                ? 'bg-[var(--surface)] text-[var(--accent)] border border-[var(--accent)]/40'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <span>By market</span>
          </button>
        </div>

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

      {/* Option list (By market, pick screen) / back bar (results screen) / compact chips (Top picks) */}
      {viewMode === 'by_market' && !finderVariant ? (
        <section aria-label="Basketball market options" className="space-y-2">
          <div className="px-0.5 space-y-0.5">
            <h2 className="font-display text-[15px] font-bold text-[var(--text)]">Choose a market</h2>
            <p className="text-[11.5px] text-[var(--text-2)]">
              Tap an option to open its games on a new page. Lines are model lines with fair odds (no live price).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {FINDER_VARIANTS.map((v) => {
              const st = variantStats[v.id] || { games: 0, clearing: 0, blocked: 0 };
              const badge =
                matchingFixtures.length === 0
                  ? 'No games'
                  : st.games > 0
                  ? `${st.clearing} of ${st.games} at 60%+`
                  : st.blocked > 0
                  ? 'Needs 1st half history'
                  : 'No lines yet';
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => openVariant(v)}
                  className="text-left rounded-[16px] p-3.5 border bg-[var(--surface)] border-[var(--line)] hover:border-[var(--accent)]/40 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-bold text-[var(--text)] truncate">{v.label}</div>
                      <div className="text-[11px] text-[var(--text-3)] truncate">{v.subtitle}</div>
                    </div>
                    <span className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-[8px] border text-[10.5px] font-semibold whitespace-nowrap ${
                          st.clearing > 0
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                            : 'bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--line)]'
                        }`}
                      >
                        {badge}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[var(--text-3)]" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : finderVariant ? (
        <section aria-label="Selected market" className="space-y-1.5">
          <button
            type="button"
            onClick={closeVariant}
            className="min-h-[40px] px-3 rounded-[11px] bg-[var(--surface)] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] inline-flex items-center gap-1.5"
          >
            <ChevronRight className="w-3.5 h-3.5 rotate-180" />
            <span>All markets</span>
          </button>
          <h2 className="font-display text-[17px] font-bold text-[var(--text)] px-0.5">{finderVariant.label}</h2>
          <p className="text-[11.5px] text-[var(--text-2)] px-0.5 leading-[1.45]">
            For each game, the line closest to the projection that still reaches {Math.round(FINDER_MIN_PROBABILITY * 100)}%
            calibrated probability. If none does, the strongest line is shown as below the bar. Tap a line to switch.
            {isHalfScoreBasketballCategory(finderVariant.category)
              ? ' Needs 1st half box score history for both teams; games without it are listed with the reason.'
              : ''}
          </p>
        </section>
      ) : (
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
          <button
            type="button"
            onClick={() => setActiveFamily('ALL')}
            className={`min-h-[36px] px-3 rounded-full text-[11.5px] font-semibold border whitespace-nowrap shrink-0 ${
              activeFamily === 'ALL'
                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
            }`}
          >
            All ({matchingFixtures.length})
          </button>
          {marketCatalogRows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => handleSelectFamily(row.id)}
              className={`min-h-[36px] px-3 rounded-full text-[11.5px] font-medium border whitespace-nowrap shrink-0 ${
                activeFamily === row.id
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)] font-semibold'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {row.label} {row.count > 0 ? row.count : ''}
            </button>
          ))}
        </div>
      )}

      {/* Results List */}
      {viewMode === 'by_market' && !finderVariant ? null : isLoading ? (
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
        <section aria-label="Basketball games and market lines" className="space-y-3">
          <div className="flex items-center justify-between text-[12px] text-[var(--text-2)] px-0.5">
            <span>
              Showing {marketCards.length} {marketCards.length === 1 ? 'game' : 'games'}
              {activeFamily !== 'ALL' ? ` · ${BASKETBALL_CATEGORY_LABELS[activeFamily]}` : ''}
            </span>
            <Link href="/fixtures?sport=basketball" className="font-semibold text-[var(--accent)] hover:underline">
              Open fixtures
            </Link>
          </div>

          {marketCards.map(({ fixture, locked, lockedLabel, pick, alternatives, droppedReasons, reason, isEarlySeason }) => {
            const homeName = resolveBasketballTeamDisplayName(fixture.homeTeam);
            const awayName = resolveBasketballTeamDisplayName(fixture.awayTeam);
            const isSaved = savedIds.has(fixture.id);

            const cardKey = `${fixture.id}::${pick?.marketCode || 'none'}`;
            const ladder = pick?.lineLadder || [];
            const selectedKey = selectedLadderByCard[cardKey];
            const activeLadderOption =
              ladder.length > 0 && selectedKey
                ? ladder.find((o) => `${o.marketCode}_${o.line}` === selectedKey) || null
                : null;

            const shownCode = activeLadderOption?.marketCode || pick?.marketCode || '';
            const shownSelection = activeLadderOption?.selection || pick?.selection || '';
            const shownProb = activeLadderOption?.calibratedProbability ?? pick?.calibratedProbability ?? 0;
            const shownInterval = activeLadderOption?.probIntervalPct ?? pick?.probIntervalPct;
            const shownFairOdds =
              activeLadderOption?.fairOdds ??
              pick?.fairOdds ??
              (shownProb > 0 ? 1 / Math.max(0.01, Math.min(0.99, shownProb)) : 0);
            const shownExperimental = Boolean(activeLadderOption?.isExperimental ?? pick?.isExperimental);
            const shownTier = activeLadderOption?.tier || pick?.tier || 'SPECULATIVE';
            const slipKey = shownCode ? `${fixture.id}::${shownCode}` : '';
            const isAdded = Boolean(shownCode && addedSlipKeys.has(slipKey));
            const canAddToSlip = Boolean(pick && !shownExperimental && !isEarlySeason && !locked);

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
                    {isEarlySeason && !locked && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30">
                        Early season
                      </span>
                    )}
                  </div>
                  {pick && !locked && (
                    <span className={`px-2 py-0.5 rounded-[8px] border text-[10.5px] font-bold ${tierBadgeClass(shownTier, shownExperimental)}`}>
                      {tierLabel(shownTier, shownExperimental)}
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

                {locked ? (
                  <div
                    data-testid="locked-market-card"
                    className="relative bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] rounded-[12px] p-3.5 space-y-2.5 overflow-hidden"
                  >
                    <div aria-hidden="true" className="space-y-2 blur-[5px] opacity-45 select-none pointer-events-none">
                      <div className="flex items-center justify-between gap-2">
                        <span className="h-3.5 w-28 rounded bg-[var(--text-3)]/40" />
                        <span className="h-3.5 w-10 rounded bg-[var(--accent)]/40" />
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
                        <div className="h-full w-3/5 rounded-full bg-[var(--accent-fill)]" />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="text-[12px] font-semibold text-[var(--text)] leading-snug">
                          {lockedLabel || UPGRADE_TO_SEE_ALL_LABEL}
                        </span>
                      </div>
                      <Link
                        href="/pricing"
                        onClick={(e) => e.stopPropagation()}
                        className="min-h-[38px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold inline-flex items-center shrink-0 hover:opacity-95 transition-opacity"
                      >
                        Upgrade to unlock
                      </Link>
                    </div>
                  </div>
                ) : pick ? (
                  <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-3 space-y-2">
                    <div className="flex items-baseline justify-between gap-2 flex-wrap">
                      <div className="min-w-0">
                        <div className="text-[10.5px] text-[var(--text-3)]">
                          {cleanDisplayText(pick.marketScope || BASKETBALL_CATEGORY_LABELS[pick.marketCategory])}
                        </div>
                        <span className="text-[13.5px] font-bold text-[var(--text)]">
                          {cleanDisplayText(shownSelection)}
                        </span>
                      </div>
                      <span className="text-[13.5px] font-bold text-[var(--accent)] tabular-nums shrink-0">
                        {(shownProb * 100).toFixed(1)}%
                        {typeof shownInterval === 'number' ? (
                          <span className="text-[10.5px] font-normal text-[var(--text-3)] ml-1">
                            ±{shownInterval.toFixed(1)}%
                          </span>
                        ) : null}
                      </span>
                    </div>

                    <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                      {!activeLadderOption && !pick.isModelLine && pick.marketOdds != null
                        ? `${cleanDisplayText(pick.priceSource)} @${pick.marketOdds.toFixed(2)}`
                        : `Fair odds ${shownFairOdds.toFixed(2)} (no live price)`}
                      {' · '}
                      Proj {pick.projectedMean.toFixed(1)} (±{pick.projectedStd.toFixed(1)})
                    </div>

                    {pick.evidenceLine && (
                      <p className="text-[11px] text-[var(--text-2)] leading-[1.4]">
                        {cleanDisplayText(pick.evidenceLine)}
                      </p>
                    )}

                    {/* Variant / Line ladder selector */}
                    {ladder.length > 1 && (
                      <div className="pt-1.5 border-t border-[var(--line)] space-y-1">
                        <div className="text-[10.5px] font-semibold text-[var(--text-2)]">Line ladder</div>
                        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                          {ladder.slice(0, 7).map((opt) => {
                            const optKey = `${opt.marketCode}_${opt.line}`;
                            const isOptActive = activeLadderOption
                              ? `${activeLadderOption.marketCode}_${activeLadderOption.line}` === optKey
                              : opt.marketCode === pick.marketCode && opt.line === pick.line;
                            return (
                              <button
                                key={optKey}
                                type="button"
                                onClick={() =>
                                  setSelectedLadderByCard((prev) => ({ ...prev, [cardKey]: optKey }))
                                }
                                className={`min-h-[30px] px-2.5 rounded-[8px] border text-[10.5px] whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                                  isOptActive
                                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)] font-semibold'
                                    : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                                }`}
                              >
                                {cleanDisplayText(opt.selection)} · {(opt.calibratedProbability * 100).toFixed(0)}%
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {alternatives.length > 0 && (
                      <div className="pt-1.5 border-t border-[var(--line)] space-y-1">
                        <div className="text-[10.5px] font-semibold text-[var(--text-2)]">Also strong:</div>
                        <div className="flex flex-wrap gap-1.5">
                          {alternatives.map((alt) => (
                            <span
                              key={`${alt.marketCode}_${alt.line}`}
                              className="px-2 py-0.5 rounded-[8px] bg-[var(--surface)] border border-[var(--line)] text-[10.5px] text-[var(--text)] tabular-nums"
                            >
                              {cleanDisplayText(alt.selection)} · {(alt.calibratedProbability * 100).toFixed(1)}%
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 p-3 space-y-1 text-[12px] text-[var(--text)]">
                    <div className="flex items-start gap-2">
                      <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                      <span>{cleanDisplayText(reason || 'Pick withheld by evidence gate.')}</span>
                    </div>
                    {droppedReasons.length > 0 && (
                      <div className="pl-6 space-y-0.5 text-[10.5px] text-[var(--text-2)]">
                        {droppedReasons.slice(0, 3).map((d) => (
                          <div key={d.label} className="truncate">
                            <span className="font-semibold text-[var(--text)]">{cleanDisplayText(d.label)}:</span>{' '}
                            {cleanDisplayText(d.reason)}
                          </div>
                        ))}
                      </div>
                    )}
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

                  {canAddToSlip && pick ? (
                    <button
                      type="button"
                      onClick={() => handleAddToSlip(fixture, pick, activeLadderOption)}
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
                      {locked
                        ? 'Upgrade to unlock'
                        : shownExperimental
                        ? 'Experimental (hidden from slips)'
                        : isEarlySeason
                        ? 'Early season (hidden from slips)'
                        : 'View details'}
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      <ChangePlanSheet
        open={upgradeSheetOpen}
        onClose={() => setUpgradeSheetOpen(false)}
        initialFocusPlan="basic"
      />
    </div>
  );
}
