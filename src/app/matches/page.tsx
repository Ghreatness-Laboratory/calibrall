'use client';

import React, { useState, useMemo, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { getFixtureStatistics, buildFixtureContextFromStats } from '@/lib/data/fixtureStatisticsClient';
import { useSport } from '@/lib/context/SportContext';
import { useLiveFixtures } from '@/lib/hooks/useLiveFixtures';
import { useScrollRestoration } from '@/lib/hooks/useScrollRestoration';
import { evaluateFixtureMarkets } from '@/lib/prediction/marketSelection';
import { applyCanonicalTopPick } from '@/lib/prediction/canonicalHeadlinePick';
import {
  generateFootballExplanation,
  syncSlateExplanations,
} from '@/lib/prediction/explanationGenerator';
import FixtureCard from '@/components/FixtureCard';
import NBAGameCard, { BasketballMarketGroupFilter } from '@/components/nba/NBAGameCard';
import CompetitionFilter from '@/components/CompetitionFilter';
import FilterBottomSheet from '@/components/FilterBottomSheet';
import LeaguesBottomSheet from '@/components/LeaguesBottomSheet';
import DateCalendarBottomSheet from '@/components/DateCalendarBottomSheet';
import {
  CountryCompetitionGroup,
  UnmappedFixtureEntry,
  CANONICAL_COMPETITIONS_CATALOG,
  buildCompetitionGroupsFromFixtures,
  fixtureMatchesSearchQuery,
  getFixtureCanonicalCompetitionId,
  normalizeSelectedCompetitionIds,
} from '@/lib/data/competitionSearch';
import {
  DEFAULT_DISPLAY_TIME_ZONE,
  matchesDayFilter,
  getClientTimeZone,
  formatDateInTimeZone,
  formatDateSelectionParam,
  formatSelectedDatesSummary,
  formatStickyDateHeader,
  getDateChipOptions,
  getWeekendDates,
  isPastIsoDate,
  isSameDateSet,
  parseSelectedDatesParam,
} from '@/lib/utils/dateWindow';
import {
  countBasketballByLeague,
  matchesBasketballFilters,
  normalizeBasketballLeagueToCompId,
} from '@/lib/basketball/fixtureFilter';
import { resolveBasketballTeamDisplayName } from '@/lib/basketball/teamDisplay';
import { Fixture, MarketPrediction } from '@/types';
import Link from 'next/link';
import { RotateCw, Info, Search, Calendar, X, AlertCircle, AlertTriangle, Layers, ChevronRight, SlidersHorizontal, ListFilter, Lock } from 'lucide-react';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';

type FootballMarketGroup = 'ALL' | 'results' | 'goals' | 'multi_goals' | 'goal_runs' | 'corners' | 'cards';
type BasketballMarketFilter = BasketballMarketGroupFilter;

const COMP_STORAGE_PREFIX = 'calibrall_selected_competitions_v1:';

function LiveClock() {
  const [timeText, setTimeText] = useState<string>('');

  useEffect(() => {
    const updateClock = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = new Date();
      setTimeText(
        now.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 60000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', updateClock);
    }
    return () => {
      clearInterval(id);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', updateClock);
      }
    };
  }, []);

  return (
    <span className="tabular-nums font-medium" suppressHydrationWarning>
      {timeText || '00:00'}
    </span>
  );
}

function MatchesPageInner() {
  const { sport, isSwitching } = useSport();
  const isBasketball = sport === 'basketball';
  const isMultiSport = sport === 'all';

  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'main' | 'results'>('main');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedFootballGroup, setSelectedFootballGroup] = useState<FootballMarketGroup>('ALL');
  const [selectedBbGroup, setSelectedBbGroup] = useState<BasketballMarketFilter>('ALL');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [apiCompGroups, setApiCompGroups] = useState<CountryCompetitionGroup[] | null>(null);
  const [apiTotalFixtures, setApiTotalFixtures] = useState<number | null>(null);
  const [apiCountsByDate, setApiCountsByDate] = useState<Record<string, number>>({});
  const [unmappedFixtures, setUnmappedFixtures] = useState<UnmappedFixtureEntry[]>([]);
  const [showUnmappedDetails, setShowUnmappedDetails] = useState<boolean>(false);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState<boolean>(false);
  const [leaguesSheetOpen, setLeaguesSheetOpen] = useState<boolean>(false);
  const [calendarSheetOpen, setCalendarSheetOpen] = useState<boolean>(false);
  const [clientTz, setClientTz] = useState<string>(DEFAULT_DISPLAY_TIME_ZONE);
  const [tzHydrated, setTzHydrated] = useState<boolean>(false);
  const [nextGames, setNextGames] = useState<Fixture[]>([]);
  const [nextGamesEvals, setNextGamesEvals] = useState<Record<string, any>>({});
  const [isLoadingNextGames, setIsLoadingNextGames] = useState<boolean>(false);

  const closeFiltersSheet = useCallback(() => setFiltersSheetOpen(false), []);
  const closeLeaguesSheet = useCallback(() => setLeaguesSheetOpen(false), []);
  const closeCalendarSheet = useCallback(() => setCalendarSheetOpen(false), []);

  useEffect(() => {
    setClientTz(getClientTimeZone());
    setTzHydrated(true);
  }, []);

  const selectedDay = useMemo(
    () => formatDateSelectionParam(selectedDates) || 'ALL',
    [selectedDates]
  );

  const selectedDatesSet = useMemo(() => new Set(selectedDates), [selectedDates]);
  const nowMemo = useMemo(() => new Date(), [tzHydrated, clientTz]);
  const todayIso = useMemo(() => formatDateInTimeZone(nowMemo, clientTz), [nowMemo, clientTz]);
  const weekendDates = useMemo(() => getWeekendDates(nowMemo, clientTz), [nowMemo, clientTz]);
  const dateChipOptions = useMemo(() => getDateChipOptions(nowMemo, clientTz, 7), [nowMemo, clientTz]);

  const isWeekendActive = useMemo(
    () => isSameDateSet(selectedDates, weekendDates),
    [selectedDates, weekendDates]
  );
  const isOnlyTodayActive = useMemo(
    () => selectedDates.length === 1 && selectedDates[0] === todayIso,
    [selectedDates, todayIso]
  );

  // Debounce top search input (immediate clear when empty)
  useEffect(() => {
    if (!searchQuery.trim()) {
      setDebouncedSearchQuery('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Helper to update URL query string with ?date=...&league=...
  const replaceUrlParams = useCallback(
    (updates: { league?: string[]; dates?: string[] }) => {
      const nextParams = new URLSearchParams(Array.from(searchParams.entries()));
      nextParams.delete('competition_id');
      nextParams.delete('competition');
      nextParams.delete('day');

      const leagueIds = updates.league !== undefined ? updates.league : selectedCompIds;
      const datesList = updates.dates !== undefined ? updates.dates : selectedDates;

      if (leagueIds.length > 0) {
        nextParams.set('league', leagueIds.join(','));
      } else {
        nextParams.delete('league');
      }

      const dateToken = formatDateSelectionParam(datesList);
      if (dateToken) {
        nextParams.set('date', dateToken);
      } else {
        nextParams.delete('date');
      }

      const currentQs = searchParams.toString();
      const nextQs = nextParams.toString();
      if (nextQs !== currentQs) {
        router.replace(nextQs ? `${pathname}?${nextQs}` : pathname, { scroll: false });
      }
    },
    [searchParams, pathname, router, selectedCompIds, selectedDates]
  );

  // Sync date filter from URL (?date=..., fallback ?day=...)
  useEffect(() => {
    if (!tzHydrated) return;
    const rawDate = searchParams.get('date') ?? searchParams.get('day');
    if (rawDate === null) {
      return;
    }
    const parsed = parseSelectedDatesParam(rawDate, clientTz, new Date());
    setSelectedDates(parsed);
    if (parsed.length > 0 && parsed.every((d) => isPastIsoDate(d, new Date(), clientTz))) {
      setActiveTab('results');
    }
  }, [searchParams, tzHydrated, clientTz]);

  // Sync competition filter from URL (?league=..., fallback ?competition=... / ?competition_id=...) or localStorage
  useEffect(() => {
    const urlComp =
      searchParams.get('league') ??
      searchParams.get('competition') ??
      searchParams.get('competition_id');
    const storageKey = `${COMP_STORAGE_PREFIX}${sport}`;

    let hadForeignSportParam = false;
    if (urlComp !== null) {
      const hasRawValues = urlComp
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .some((s) => Boolean(s) && s !== 'all');
      const normalized = normalizeSelectedCompetitionIds(urlComp, sport);
      if (normalized.length > 0 || !hasRawValues) {
        setSelectedCompIds(normalized);
        try {
          window.localStorage.setItem(storageKey, normalized.length > 0 ? normalized.join(',') : 'ALL');
        } catch {
          // ignore storage failures
        }
        return;
      }
      hadForeignSportParam = hasRawValues;
    }

    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved && saved.toUpperCase() !== 'ALL') {
        const restored = normalizeSelectedCompetitionIds(saved, sport);
        setSelectedCompIds(restored);
        if (restored.length > 0) {
          const currentQs = searchParams.toString();
          const nextParams = new URLSearchParams(Array.from(searchParams.entries()));
          nextParams.delete('competition');
          nextParams.delete('competition_id');
          nextParams.set('league', restored.join(','));
          const nextQs = nextParams.toString();
          if (nextQs !== currentQs) {
            router.replace(`${pathname}?${nextQs}`, { scroll: false });
          }
        }
        return;
      }
    } catch {
      // ignore storage failures
    }

    setSelectedCompIds([]);
    if (hadForeignSportParam) {
      const currentQs = searchParams.toString();
      const nextParams = new URLSearchParams(Array.from(searchParams.entries()));
      nextParams.delete('league');
      nextParams.delete('competition');
      nextParams.delete('competition_id');
      const nextQs = nextParams.toString();
      if (nextQs !== currentQs) {
        router.replace(nextQs ? `${pathname}?${nextQs}` : pathname, { scroll: false });
      }
    }
  }, [sport, searchParams, pathname, router]);

  const applyCompetitionIds = useCallback(
    (nextIds: string[]) => {
      const clean = normalizeSelectedCompetitionIds(nextIds, sport);
      setSelectedCompIds(clean);

      const storageKey = `${COMP_STORAGE_PREFIX}${sport}`;
      try {
        window.localStorage.setItem(storageKey, clean.length > 0 ? clean.join(',') : 'ALL');
      } catch {
        // ignore storage failures
      }

      replaceUrlParams({ league: clean });
    },
    [sport, replaceUrlParams]
  );

  const applySelectedDates = useCallback(
    (nextDates: string[], forceTab?: 'main' | 'results') => {
      const clean = Array.from(new Set(nextDates)).sort();
      setSelectedDates(clean);
      if (forceTab) {
        setActiveTab(forceTab);
      } else if (clean.length > 0 && clean.every((d) => isPastIsoDate(d, new Date(), clientTz))) {
        setActiveTab('results');
      } else if (clean.length > 0 && activeTab === 'results') {
        setActiveTab('main');
      }
      replaceUrlParams({ dates: clean });
    },
    [clientTz, activeTab, replaceUrlParams]
  );

  const handleToggleDateChip = useCallback(
    (isoDate: string) => {
      const next = new Set(selectedDates);
      if (next.has(isoDate)) {
        next.delete(isoDate);
      } else {
        next.add(isoDate);
      }
      applySelectedDates(Array.from(next).sort(), 'main');
    },
    [selectedDates, applySelectedDates]
  );

  const handleToggleWeekend = useCallback(() => {
    if (isSameDateSet(selectedDates, weekendDates)) {
      applySelectedDates([], 'main');
    } else {
      applySelectedDates([...weekendDates], 'main');
    }
  }, [selectedDates, weekendDates, applySelectedDates]);

  const handleSelectPastDate = useCallback(
    (isoDate: string) => {
      applySelectedDates([isoDate], 'results');
    },
    [applySelectedDates]
  );

  const loadCompetitions = useCallback(async () => {
    if (!tzHydrated) return;
    try {
      const params = new URLSearchParams();
      params.set('sport', sport);
      params.set('include_empty', 'true');
      params.set('tz', clientTz);
      params.set('view', activeTab);
      if (selectedDay && selectedDay !== 'ALL') {
        params.set('day', selectedDay);
      }
      if (selectedStatus && selectedStatus !== 'ALL') {
        params.set('status', selectedStatus);
      }
      if (debouncedSearchQuery.trim()) {
        params.set('q', debouncedSearchQuery.trim());
      }
      if (selectedCompIds.length > 0) {
        params.set('league', selectedCompIds.join(','));
      }

      const res = await cachedFetchJson<any>(`/api/v1/competitions?${params.toString()}`, {
        ttlMs: 120_000,
      });
      if (!res.ok || !res.data) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = res.data;
      if (Array.isArray(json.groupedByCountry)) {
        setApiCompGroups(json.groupedByCountry);
      }
      if (typeof json.totalFixtures === 'number') {
        setApiTotalFixtures(json.totalFixtures);
      }
      if (json.countsByDate && typeof json.countsByDate === 'object') {
        setApiCountsByDate(json.countsByDate);
      } else {
        setApiCountsByDate({});
      }
      if (Array.isArray(json.unmappedFixtures)) {
        setUnmappedFixtures(json.unmappedFixtures);
      } else {
        setUnmappedFixtures([]);
      }
    } catch (err) {
      console.error('[MatchesPage] Error fetching canonical competitions:', err);
      setApiCompGroups(null);
      setApiTotalFixtures(null);
    }
  }, [sport, selectedDay, activeTab, selectedStatus, debouncedSearchQuery, selectedCompIds, clientTz, tzHydrated]);

  useEffect(() => {
    loadCompetitions();
  }, [loadCompetitions]);

  const {
    fixtures,
    total: totalAvailableFixtures,
    hasMore,
    isLoading,
    isLoadingMore,
    liveDataAvailable,
    lastUpdated,
    isDelayed,
    staleLimitMinutes,
    hasFreeFixturesSource,
    storedHistoryMode,
    error,
    serverStatus,
    isOffline,
    isSavedCopy,
    failedProvider,
    quotaHeaders,
    evaluations,
    freeVisibleLimit,
    freeTotalGames,
    lockedCount,
    nextGameDate,
    refetch,
    loadMore,
  } = useLiveFixtures(
    selectedCompIds.length > 0 ? selectedCompIds : 'ALL',
    selectedStatus,
    sport,
    selectedDay,
    50,
    activeTab,
    tzHydrated ? clientTz : undefined
  );

  // Coming back from a match analysis returns to the same place in the list.
  useScrollRestoration(
    `${pathname}?${searchParams.toString()}|${sport}|${activeTab}`,
    !isLoading && fixtures.length > 0
  );

  const buildFilterableBbItem = useCallback((f: Fixture) => {
    const compId = normalizeBasketballLeagueToCompId(getFixtureCanonicalCompetitionId(f) || f.competition?.code || '');
    const homeName = resolveBasketballTeamDisplayName(f.homeTeam);
    const awayName = resolveBasketballTeamDisplayName(f.awayTeam);
    return {
      id: f.id,
      competitionId: compId,
      kickoffTime: f.kickoffTime,
      status: f.status,
      searchTerms: [
        homeName,
        awayName,
        f.homeTeam?.id || '',
        f.awayTeam?.id || '',
        f.homeTeam?.name || '',
        f.awayTeam?.name || '',
        f.competition?.name || '',
        f.competition?.code || '',
      ],
    };
  }, []);

  // Build canonical competition groups:
  // For basketball, compute counts via the single shared countBasketballByLeague helper when all matching rows are loaded,
  // and always match /api/v1/competitions (which uses the exact same matchesBasketballFilters helper) when paginated.
  const { compGroups, totalCompetitionsFixtures } = useMemo(() => {
    const apiHasGroups = Array.isArray(apiCompGroups) && apiCompGroups.length > 0;
    const apiCount = typeof apiTotalFixtures === 'number' ? apiTotalFixtures : 0;

    if (isBasketball && !hasMore && selectedCompIds.length === 0 && !isLoading) {
      const counts = countBasketballByLeague(fixtures.map(buildFilterableBbItem), {
        day: activeTab === 'results' ? 'ALL' : selectedDay,
        status: selectedStatus,
        view: activeTab,
        searchQuery: debouncedSearchQuery,
        timeZone: clientTz,
      });
      const baseGroups: CountryCompetitionGroup[] = apiHasGroups
        ? apiCompGroups
        : buildCompetitionGroupsFromFixtures({
            fixtures,
            sport,
            day: activeTab === 'results' ? 'ALL' : selectedDay,
            hideZeroFixtures: false,
          }).groupedByCountry;
      const updatedGroups = baseGroups.map((grp) => ({
        ...grp,
        competitions: grp.competitions.map((c) => {
          const cid = normalizeBasketballLeagueToCompId(c.id);
          return {
            ...c,
            fixtureCount: counts[cid] ?? 0,
          };
        }),
      }));
      const totalDerived = Object.values(counts).reduce((sum, n) => sum + n, 0);
      return {
        compGroups: updatedGroups,
        totalCompetitionsFixtures: totalDerived,
      };
    }

    if (apiHasGroups && (apiCount > 0 || fixtures.length === 0 || selectedCompIds.length > 0)) {
      return {
        compGroups: apiCompGroups,
        totalCompetitionsFixtures: apiCount,
      };
    }

    const derived = buildCompetitionGroupsFromFixtures({
      fixtures,
      sport,
      day: selectedDay,
      hideZeroFixtures: false,
    });

    if (apiHasGroups && apiCount === 0 && derived.totalFixtures === 0) {
      return {
        compGroups: apiCompGroups,
        totalCompetitionsFixtures: 0,
      };
    }

    return {
      compGroups: derived.groupedByCountry,
      totalCompetitionsFixtures: derived.totalFixtures,
    };
  }, [
    apiCompGroups,
    apiTotalFixtures,
    fixtures,
    sport,
    selectedDay,
    selectedCompIds.length,
    isBasketball,
    hasMore,
    isLoading,
    buildFilterableBbItem,
    activeTab,
    selectedStatus,
    debouncedSearchQuery,
    clientTz,
  ]);

  const compMetaById = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const grp of compGroups) {
      for (const comp of grp.competitions) {
        map.set(comp.id.toLowerCase(), {
          name: cleanDisplayText(comp.name),
          count: comp.fixtureCount,
        });
      }
    }
    return map;
  }, [compGroups]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([loadCompetitions(), refetch ? refetch() : Promise.resolve()]);
    setTimeout(() => setIsRefreshing(false), 400);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setDebouncedSearchQuery('');
    setSelectedStatus('ALL');
    setSelectedFootballGroup('ALL');
    setSelectedBbGroup('ALL');
    setSelectedCompIds([]);
    setSelectedDates([]);
    const storageKey = `${COMP_STORAGE_PREFIX}${sport}`;
    try {
      window.localStorage.setItem(storageKey, 'ALL');
    } catch {
      // ignore
    }
    replaceUrlParams({ league: [], dates: [] });
  };

  const matchesStatusFilter = (fixture: Fixture, statusFilter: string): boolean => {
    if (!statusFilter || statusFilter === 'ALL') return true;
    if (statusFilter === 'TIMED') {
      return fixture.status === 'TIMED' || fixture.status === 'SCHEDULED';
    }
    if (statusFilter === 'IN_PLAY') {
      return fixture.status === 'IN_PLAY' || fixture.status === 'PAUSED';
    }
    return fixture.status === statusFilter;
  };

  const matchesFootballMarketGroup = (p: MarketPrediction, group: FootballMarketGroup): boolean => {
    if (group === 'ALL') return true;
    if (group === 'goals') {
      return (
        p.optionType === 'over_under_goals' ||
        p.optionType === 'first_half_goals' ||
        p.marketCategory === 'total_goals' ||
        p.marketCategory === 'team_goals' ||
        p.marketCategory === 'btts'
      );
    }
    if (group === 'multi_goals') {
      return (
        p.optionType === 'multi_goals' ||
        p.optionType === 'team_multi_goals' ||
        p.optionType === 'first_half_multi_goals' ||
        p.marketCategory === 'multi_goals'
      );
    }
    if (group === 'goal_runs') {
      return p.optionType === 'goal_runs' || p.marketCategory === 'goal_runs';
    }
    if (group === 'corners') {
      return (
        p.optionType === 'corners' ||
        p.optionType === 'corner_handicap' ||
        p.marketCategory === 'total_corners' ||
        p.marketCategory === 'team_corners'
      );
    }
    if (group === 'cards') {
      return (
        p.optionType === 'bookings' ||
        p.optionType === 'team_bookings' ||
        p.optionType === 'booking_points' ||
        p.marketCategory === 'bookings'
      );
    }
    if (group === 'results') {
      return (
        p.optionType === 'win' ||
        p.optionType === 'draw' ||
        p.optionType === 'double_chance' ||
        p.optionType === 'draw_no_bet' ||
        p.optionType === 'win_draw_combo' ||
        p.marketCategory === 'match_result' ||
        p.marketCategory === 'double_chance' ||
        p.marketCategory === 'draw_no_bet' ||
        p.marketCategory === 'combos'
      );
    }
    return true;
  };

  const evaluatedFootballFixtures = useMemo(() => {
    if (isBasketball) return [];
    const footballOnly = fixtures.filter((f) => f.sport !== 'basketball');
    const canonical = footballOnly.map((fixture) => {
      if (fixture.predictionLocked) {
        return {
          fixtureId: fixture.id,
          fixture,
          context: undefined as any,
          topPick: null,
          predictions: [] as MarketPrediction[],
          noRecommendationReason: fixture.lockedLabel || 'Upgrade to see all',
          writtenExplanation: undefined,
        };
      }
      const stats = getFixtureStatistics(fixture);
      const context = buildFixtureContextFromStats(fixture, stats);
      const evalResult = applyCanonicalTopPick(
        evaluateFixtureMarkets(context),
        fixture.writtenExplanation,
        fixture
      );

      return {
        fixtureId: fixture.id,
        fixture,
        context,
        topPick: evalResult.topPick,
        predictions: evalResult.predictions,
        noRecommendationReason: evalResult.noRecommendationReason || stats.noRecommendationReason,
        writtenExplanation: fixture.writtenExplanation,
      };
    });
    return syncSlateExplanations(canonical);
  }, [fixtures, isBasketball]);

  const footballEvalById = useMemo(() => {
    const map = new Map<string, (typeof evaluatedFootballFixtures)[number]>();
    for (const item of evaluatedFootballFixtures) {
      map.set(item.fixtureId, item);
    }
    return map;
  }, [evaluatedFootballFixtures]);

  const selectedCompSet = useMemo(() => new Set(selectedCompIds), [selectedCompIds]);

  const filteredFootball = useMemo(() => {
    if (isBasketball || isMultiSport) return [];
    return evaluatedFootballFixtures.filter(({ fixture, predictions }) => {
      if (selectedCompSet.size > 0) {
        const fixtureCompId = getFixtureCanonicalCompetitionId(fixture);
        if (!selectedCompSet.has(fixtureCompId)) return false;
      }
      if (selectedDay !== 'ALL' && !matchesDayFilter(fixture.kickoffTime, selectedDay, nowMemo, clientTz)) {
        return false;
      }
      if (!matchesStatusFilter(fixture, selectedStatus)) {
        return false;
      }
      if (debouncedSearchQuery.trim() && !fixtureMatchesSearchQuery(fixture, debouncedSearchQuery)) {
        return false;
      }
      if (selectedFootballGroup !== 'ALL') {
        const hasMatchingMarket =
          selectedFootballGroup === 'multi_goals'
            ? predictions.some(
                (p) =>
                  matchesFootballMarketGroup(p, 'multi_goals') &&
                  !p.isSpeculative &&
                  Boolean(p.isValidated) &&
                  (p.rankingScore ?? 0) > 0
              )
            : predictions.some((p) => matchesFootballMarketGroup(p, selectedFootballGroup));
        if (!hasMatchingMarket) return false;
      }
      return true;
    });
  }, [
    evaluatedFootballFixtures,
    selectedCompSet,
    selectedDay,
    selectedStatus,
    debouncedSearchQuery,
    selectedFootballGroup,
    isBasketball,
    isMultiSport,
    clientTz,
    nowMemo,
  ]);

  const filteredBasketball = useMemo(() => {
    if (!isBasketball) return [];
    // Never hide basketball games based on whether they have a pick or passed evidence gates.
    // Market focus chips highlight/focus that market inside NBAGameCard and display the reason when absent.
    return fixtures.filter((f) =>
      matchesBasketballFilters(buildFilterableBbItem(f), {
        competitionIds: selectedCompIds.length > 0 ? selectedCompIds : null,
        day: activeTab === 'results' ? 'ALL' : selectedDay,
        status: selectedStatus,
        view: activeTab,
        searchQuery: debouncedSearchQuery,
        timeZone: clientTz,
      })
    );
  }, [
    fixtures,
    debouncedSearchQuery,
    isBasketball,
    selectedCompIds,
    selectedDay,
    selectedStatus,
    activeTab,
    clientTz,
    buildFilterableBbItem,
  ]);

  // Fetch up to 6 real upcoming basketball games when "Today" has 0 games so we can show a "Next games" section
  useEffect(() => {
    if (
      !isBasketball ||
      !tzHydrated ||
      activeTab !== 'main' ||
      !isOnlyTodayActive ||
      isLoading ||
      filteredBasketball.length > 0 ||
      !nextGameDate
    ) {
      setNextGames([]);
      setNextGamesEvals({});
      setIsLoadingNextGames(false);
      return;
    }

    let cancelled = false;
    setIsLoadingNextGames(true);
    const params = new URLSearchParams();
    params.set('sport', 'basketball');
    params.set('day', nextGameDate);
    params.set('tz', clientTz);
    params.set('view', 'main');
    params.set('limit', '6');

    fetch(`/api/v1/fixtures?${params.toString()}`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        const rows: Fixture[] = Array.isArray(json?.data) ? json.data : [];
        setNextGames(rows);
        setNextGamesEvals(json?.evaluations && typeof json.evaluations === 'object' ? json.evaluations : {});
      })
      .catch(() => {
        if (!cancelled) {
          setNextGames([]);
          setNextGamesEvals({});
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingNextGames(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isBasketball, tzHydrated, activeTab, isOnlyTodayActive, isLoading, filteredBasketball.length, nextGameDate, clientTz]);

  const filteredAllSports = useMemo(() => {
    if (!isMultiSport) return [];
    return fixtures.filter((f) => {
      if (selectedCompSet.size > 0) {
        const fixtureCompId = getFixtureCanonicalCompetitionId(f);
        if (!selectedCompSet.has(fixtureCompId)) return false;
      }
      if (selectedDay !== 'ALL' && !matchesDayFilter(f.kickoffTime, selectedDay, nowMemo, clientTz)) {
        return false;
      }
      if (!matchesStatusFilter(f, selectedStatus)) {
        return false;
      }
      if (debouncedSearchQuery.trim() && !fixtureMatchesSearchQuery(f, debouncedSearchQuery)) {
        return false;
      }
      return true;
    });
  }, [fixtures, isMultiSport, selectedCompSet, selectedDay, selectedStatus, debouncedSearchQuery, clientTz, nowMemo]);

  const quickLeagueChips = useMemo(() => {
    const flat: { id: string; label: string; count: number }[] = [];
    for (const grp of compGroups) {
      for (const comp of grp.competitions) {
        if (comp.fixtureCount > 0) {
          flat.push({ id: comp.id, label: cleanDisplayText(comp.name), count: comp.fixtureCount });
        }
      }
    }
    return flat.sort((a, b) => b.count - a.count).slice(0, 6);
  }, [compGroups]);

  const toggleQuickChip = (compId: string) => {
    const clean = compId.toLowerCase();
    if (selectedCompSet.has(clean)) {
      applyCompetitionIds(selectedCompIds.filter((id) => id !== clean));
    } else {
      applyCompetitionIds([...selectedCompIds, clean]);
    }
  };

  const footballMarketFilters: { id: FootballMarketGroup; label: string }[] = [
    { id: 'ALL', label: 'All markets' },
    { id: 'results', label: 'Results' },
    { id: 'goals', label: 'Goals' },
    { id: 'multi_goals', label: 'Multi goals' },
    { id: 'goal_runs', label: 'Goal runs' },
    { id: 'corners', label: 'Corners' },
    { id: 'cards', label: 'Cards' },
  ];

  const basketballMarketFilters: { id: BasketballMarketFilter; label: string }[] = [
    { id: 'ALL', label: 'All' },
    { id: 'moneyline', label: 'Moneyline' },
    { id: 'spread', label: 'Spread' },
    { id: 'game_total', label: 'Game total' },
    { id: 'team_total', label: 'Team total' },
    { id: 'h1_total', label: '1st half' },
  ];

  const sharedQueryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (sport && sport !== 'football') p.set('sport', sport);
    const dateParam = formatDateSelectionParam(selectedDates);
    if (dateParam) p.set('date', dateParam);
    if (selectedCompIds.length > 0) p.set('league', selectedCompIds.join(','));
    const qs = p.toString();
    return qs ? `?${qs}` : '';
  }, [sport, selectedDates, selectedCompIds]);

  const sportQuery = sport && sport !== 'football' ? `?sport=${encodeURIComponent(sport)}` : '';

  const formattedNextBbDate = useMemo(() => {
    if (!nextGameDate || !/^\d{4}-\d{2}-\d{2}$/.test(nextGameDate)) return null;
    const [y, m, d] = nextGameDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    if (Number.isNaN(dt.getTime())) return nextGameDate;
    return dt.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  }, [nextGameDate]);

  const marketFinderHrefForGroup = useMemo(() => {
    const familyMap: Record<Exclude<FootballMarketGroup, 'ALL'>, string> = {
      results: 'results',
      goals: 'goals',
      multi_goals: 'multi_goals',
      goal_runs: 'goal_runs',
      corners: 'corners',
      cards: 'bookings',
    };
    const p = new URLSearchParams();
    if (sport && sport !== 'football') p.set('sport', sport);
    const dateParam = formatDateSelectionParam(selectedDates);
    if (dateParam) p.set('date', dateParam);
    if (selectedCompIds.length > 0) p.set('league', selectedCompIds.join(','));
    if (selectedFootballGroup !== 'ALL') p.set('family', familyMap[selectedFootballGroup]);
    const qs = p.toString();
    return qs ? `/markets?${qs}` : '/markets';
  }, [selectedFootballGroup, sport, selectedDates, selectedCompIds]);

  const displayedLeagueCounts = useMemo(() => {
    const map = new Map<string, number>();
    const activeList = isBasketball
      ? filteredBasketball
      : isMultiSport
      ? filteredAllSports
      : filteredFootball.map((x) => x.fixture);
    for (const f of activeList) {
      const cid = getFixtureCanonicalCompetitionId(f);
      if (cid) map.set(cid, (map.get(cid) || 0) + 1);
    }
    return map;
  }, [isBasketball, isMultiSport, filteredBasketball, filteredAllSports, filteredFootball]);

  const activeDateSummary = useMemo(
    () => formatSelectedDatesSummary(selectedDates, nowMemo, clientTz),
    [selectedDates, nowMemo, clientTz]
  );

  const activeLeagueNames = useMemo(() => {
    return selectedCompIds.map(
      (id) =>
        compMetaById.get(id)?.name ||
        CANONICAL_COMPETITIONS_CATALOG[id]?.name ||
        id
    );
  }, [selectedCompIds, compMetaById]);

  const emptyStateMessage = useMemo(() => {
    const parts: string[] = [];
    if (selectedDates.length > 0) {
      parts.push(`on ${activeDateSummary}`);
    }
    if (activeLeagueNames.length > 0) {
      parts.push(`in ${activeLeagueNames.join(', ')}`);
    }
    if (selectedStatus !== 'ALL') {
      const statusLabel =
        selectedStatus === 'TIMED'
          ? 'Upcoming'
          : selectedStatus === 'IN_PLAY'
          ? 'Live now'
          : selectedStatus === 'FINISHED'
          ? 'Completed'
          : selectedStatus;
      parts.push(`(${statusLabel})`);
    }
    if (debouncedSearchQuery.trim()) {
      parts.push(`matching "${debouncedSearchQuery.trim()}"`);
    }
    if (parts.length === 0) {
      return activeTab === 'results'
        ? 'No completed matches are available for this window.'
        : 'No games matched your current filters.';
    }
    return activeTab === 'results'
      ? `No results found ${parts.join(' ')}.`
      : `No games scheduled ${parts.join(' ')}.`;
  }, [selectedDates.length, activeDateSummary, activeLeagueNames, selectedStatus, debouncedSearchQuery, activeTab]);

  if (isSwitching) {
    return (
      <div className="space-y-4 py-2 animate-pulse">
        <div className="h-4 w-32 bg-[var(--surface)] rounded-[8px]" />
        <div className="h-8 w-40 bg-[var(--surface)] rounded-[8px]" />
        <div className="h-11 bg-[var(--surface)] rounded-[12px]" />
        <div className="h-48 bg-[var(--surface)] rounded-[18px]" />
        <div className="h-48 bg-[var(--surface)] rounded-[18px]" />
      </div>
    );
  }

  const displayedCount = isBasketball
    ? filteredBasketball.length
    : isMultiSport
    ? filteredAllSports.length
    : filteredFootball.length;

  const hasClientOnlyGroupFilter = isBasketball ? false : !isMultiSport && selectedFootballGroup !== 'ALL';
  const totalBadgeCount =
    hasMore && totalAvailableFixtures > displayedCount && !debouncedSearchQuery.trim() && !hasClientOnlyGroupFilter
      ? `${displayedCount} of ${totalAvailableFixtures}`
      : `${displayedCount}`;

  const scheduledCount =
    activeTab === 'results'
      ? `${totalBadgeCount} results`
      : isBasketball
      ? `${totalBadgeCount} matchups`
      : `${totalBadgeCount} scheduled`;

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedCompIds.length > 0 ||
    selectedDay !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    (isBasketball ? selectedBbGroup !== 'ALL' : !isMultiSport && selectedFootballGroup !== 'ALL');

  const filtersOnlyCount =
    (searchQuery.trim() !== '' ? 1 : 0) +
    (selectedStatus !== 'ALL' ? 1 : 0) +
    ((isBasketball ? selectedBbGroup !== 'ALL' : !isMultiSport && selectedFootballGroup !== 'ALL') ? 1 : 0);

  const showStaleBanner = Boolean(isDelayed && !storedHistoryMode && (fixtures.length > 0 || error));
  const staleWindowLabel =
    (staleLimitMinutes || 4320) >= 1440
      ? `${Math.round((staleLimitMinutes || 4320) / 1440)} days`
      : `${staleLimitMinutes || 4320} minutes`;

  return (
    <div className="space-y-4 pb-1">
      {/* Sticky Compact Header: Underlined Tabs + Leagues/Filters + Date Chips */}
      <div
        className="sticky z-20 -mx-4 px-4 bg-[var(--bg-sticky)] backdrop-blur-sm border-b border-[var(--line)] transition-[top] duration-200 ease-out"
        style={{
          top: 'calc(var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px))) + var(--sport-bar-offset, 0px))',
        }}
      >
        <nav
          aria-label="Fixtures views"
          role="tablist"
          data-testid="fixtures-market-switch"
          className="flex items-center gap-6 border-b border-[var(--line)] overflow-x-auto scrollbar-none flex-nowrap"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'main'}
            onClick={() => setActiveTab('main')}
            className={`relative min-h-[44px] text-[14px] inline-flex items-center whitespace-nowrap shrink-0 transition-colors outline-none focus-visible:text-[var(--accent)] ${
              activeTab === 'main'
                ? 'text-[var(--text)] font-semibold'
                : 'text-[var(--text-2)] font-medium hover:text-[var(--text)]'
            }`}
          >
            <span>Fixtures</span>
            {activeTab === 'main' && (
              <span
                aria-hidden="true"
                className="absolute left-0 right-0 bottom-0 h-[2.5px] rounded-full bg-[var(--accent)]"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'results'}
            onClick={() => {
              setActiveTab('results');
              if (selectedDates.length > 0 && selectedDates.some((d) => !isPastIsoDate(d, new Date(), clientTz))) {
                applySelectedDates([], 'results');
              }
            }}
            className={`relative min-h-[44px] text-[14px] inline-flex items-center whitespace-nowrap shrink-0 transition-colors outline-none focus-visible:text-[var(--accent)] ${
              activeTab === 'results'
                ? 'text-[var(--text)] font-semibold'
                : 'text-[var(--text-2)] font-medium hover:text-[var(--text)]'
            }`}
          >
            <span>Results</span>
            {activeTab === 'results' && (
              <span
                aria-hidden="true"
                className="absolute left-0 right-0 bottom-0 h-[2.5px] rounded-full bg-[var(--accent)]"
              />
            )}
          </button>

          <Link
            href={`/markets${sharedQueryParams}`}
            className="relative min-h-[44px] text-[14px] inline-flex items-center whitespace-nowrap shrink-0 font-medium text-[var(--text-2)] hover:text-[var(--text)] transition-colors outline-none focus-visible:text-[var(--accent)]"
          >
            <span>By market</span>
          </Link>
        </nav>

        {/* Two Equal 44px Buttons: Leagues & Filters */}
        <div className="grid grid-cols-2 gap-2 pt-2.5 pb-2">
          <button
            type="button"
            onClick={() => setLeaguesSheetOpen(true)}
            data-testid="fixtures-leagues-button"
            aria-label="Choose leagues"
            className={`h-[44px] min-h-[44px] px-3 rounded-[12px] border inline-flex items-center justify-center gap-2 text-[13px] whitespace-nowrap transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)] ${
              selectedCompIds.length > 0
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text)] font-medium hover:border-[var(--accent-border)]'
            }`}
          >
            <ListFilter className="w-4 h-4 shrink-0" strokeWidth={2} />
            <span>Leagues</span>
            {selectedCompIds.length > 0 && (
              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[var(--accent-fill)] text-[#0A0E0D] text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
                {selectedCompIds.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setFiltersSheetOpen(true)}
            data-testid="fixtures-filters-button"
            aria-label="Open filters"
            className={`h-[44px] min-h-[44px] px-3 rounded-[12px] border inline-flex items-center justify-center gap-2 text-[13px] whitespace-nowrap transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)] ${
              filtersOnlyCount > 0
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text)] font-medium hover:border-[var(--accent-border)]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" strokeWidth={2} />
            <span>Filters</span>
            {filtersOnlyCount > 0 && (
              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[var(--accent-fill)] text-[#0A0E0D] text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
                {filtersOnlyCount}
              </span>
            )}
          </button>
        </div>

        {/* Date Chips Row: Today, Tomorrow, Weekend, next 7 days + Calendar button */}
        {activeTab === 'main' ? (
          <div className="flex items-center gap-2 pb-2.5">
            <div className="relative flex-1 min-w-0">
              <div
                className="flex items-center gap-2 overflow-x-auto scrollbar-none flex-nowrap pr-8"
                role="group"
                aria-label="Date filter"
              >
                {/* Today & Tomorrow */}
                {dateChipOptions.slice(0, 2).map((chip) => {
                  const isActive = selectedDatesSet.has(chip.isoDate);
                  const count = apiCountsByDate[chip.isoDate] ?? 0;
                  const isZero = count === 0;
                  return (
                    <button
                      key={chip.isoDate}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleToggleDateChip(chip.isoDate)}
                      className={`h-[36px] min-h-[36px] px-3.5 rounded-full text-[12.5px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)] border ${
                        isActive
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                          : isZero
                          ? 'bg-transparent border-[var(--line)] text-[var(--text-3)] opacity-50 font-medium hover:opacity-80'
                          : 'bg-transparent border-[var(--line)] text-[var(--text-2)] font-medium hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span className="text-[11px] tabular-nums opacity-80">{count}</span>
                    </button>
                  );
                })}

                {/* Weekend shortcut (selects Sat & Sun; user can untap either day individually) */}
                {(() => {
                  const weekendCount =
                    (apiCountsByDate[weekendDates[0]] ?? 0) +
                    (apiCountsByDate[weekendDates[1]] ?? 0);
                  const isZero = weekendCount === 0;
                  return (
                    <button
                      type="button"
                      aria-pressed={isWeekendActive}
                      onClick={handleToggleWeekend}
                      data-testid="date-chip-weekend"
                      className={`h-[36px] min-h-[36px] px-3.5 rounded-full text-[12.5px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)] border ${
                        isWeekendActive
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                          : isZero
                          ? 'bg-transparent border-[var(--line)] text-[var(--text-3)] opacity-50 font-medium hover:opacity-80'
                          : 'bg-transparent border-[var(--line)] text-[var(--text-2)] font-medium hover:text-[var(--text)]'
                      }`}
                    >
                      <span>Weekend</span>
                      <span className="text-[11px] tabular-nums opacity-80">{weekendCount}</span>
                    </button>
                  );
                })()}

                {/* Next 7 days as individual chips ("Sat 27", "Sun 28", ...) */}
                {dateChipOptions.slice(2).map((chip) => {
                  const isActive = selectedDatesSet.has(chip.isoDate);
                  const count = apiCountsByDate[chip.isoDate] ?? 0;
                  const isZero = count === 0;
                  return (
                    <button
                      key={chip.isoDate}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleToggleDateChip(chip.isoDate)}
                      data-testid={`date-chip-${chip.isoDate}`}
                      className={`h-[36px] min-h-[36px] px-3 rounded-full text-[12.5px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)] border ${
                        isActive
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                          : isZero
                          ? 'bg-transparent border-[var(--line)] text-[var(--text-3)] opacity-50 font-medium hover:opacity-80'
                          : 'bg-transparent border-[var(--line)] text-[var(--text-2)] font-medium hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span className="text-[11px] tabular-nums opacity-80">{count}</span>
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-0 bottom-0 w-8"
                style={{ background: 'linear-gradient(to left, var(--bg), transparent)' }}
              />
            </div>

            <button
              type="button"
              onClick={() => setCalendarSheetOpen(true)}
              aria-label="Open calendar"
              data-testid="fixtures-calendar-button"
              className={`h-[36px] min-h-[36px] w-[36px] min-w-[36px] rounded-full border flex items-center justify-center shrink-0 transition-colors touch-press outline-none focus-visible:border-[var(--accent-border)] ${
                selectedDates.length > 0 && !isWeekendActive && !isOnlyTodayActive
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)] hover:border-[var(--accent-border)]'
              }`}
            >
              <Calendar className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {selectedDates.length > 0 ? (
                <button
                  type="button"
                  onClick={() => applySelectedDates([], 'results')}
                  className="h-[32px] px-3 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>{activeDateSummary}</span>
                  <X className="w-3.5 h-3.5" strokeWidth={2.2} />
                </button>
              ) : (
                <span className="text-[12px] text-[var(--text-2)] truncate">
                  Matches older than 24 hours
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCalendarSheetOpen(true)}
              aria-label="Pick results date"
              data-testid="results-calendar-button"
              className="h-[34px] min-h-[34px] w-[34px] min-w-[34px] rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] hover:border-[var(--accent-border)] flex items-center justify-center shrink-0 touch-press"
            >
              <Calendar className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        )}
      </div>

      {/* Top Status & Large Title */}
      <div className="space-y-2 pt-0.5">
        <div className="flex items-center justify-between text-[11px] text-[var(--text-2)]">
          <div className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
            <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
            <span>Model live</span>
          </div>
          <LiveClock />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="space-y-0.5 min-w-0">
            <h1 className="font-display text-[26px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em]">
              {activeTab === 'results' ? 'Results' : 'Fixtures'}
            </h1>
            <p className="text-[12.5px] text-[var(--text-2)] leading-[1.5]">
              {activeTab === 'results'
                ? `${scheduledCount} · Matches older than 24 hours${lastUpdated ? ` · Updated ${lastUpdated}` : ''}`
                : storedHistoryMode
                ? `${displayedCount} stored history · Archive mode`
                : isBasketball
                ? `${scheduledCount} · Local tip off times${lastUpdated ? ` · Updated ${lastUpdated}` : ''}`
                : isMultiSport
                ? `${scheduledCount} · Football and basketball slate${lastUpdated ? ` · Updated ${lastUpdated}` : ''}`
                : `${scheduledCount} · Calibrated match schedule${lastUpdated ? ` · Updated ${lastUpdated}` : ''}`}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Link
              href={`/markets${sharedQueryParams}`}
              className="min-h-[44px] px-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[12px] font-semibold text-[var(--text)] hover:border-[var(--accent-border)] hover:text-[var(--accent)] flex items-center gap-1.5 transition-colors touch-press whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={2} />
              <span>Market finder</span>
            </Link>

            <Link
              href={`/slips${sportQuery}`}
              className="min-h-[44px] px-3 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[12px] font-semibold text-[var(--accent)] hover:opacity-90 flex items-center gap-1.5 transition-opacity touch-press whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" strokeWidth={2} />
              <span>Build a slip</span>
            </Link>

            <button
              onClick={handleRefresh}
              type="button"
              disabled={isRefreshing}
              className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center transition-colors touch-press shrink-0"
              title="Refresh fixtures"
              aria-label="Refresh fixtures"
            >
              <RotateCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[var(--accent)]' : ''}`}
                strokeWidth={2}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Filters Bottom Sheet */}
      <FilterBottomSheet
        open={filtersSheetOpen}
        title="Filters"
        subtitle={`${displayedCount} ${activeTab === 'results' ? 'results' : isBasketball ? 'matchups' : 'fixtures'} shown`}
        onClose={closeFiltersSheet}
        onReset={handleClearFilters}
        onApply={closeFiltersSheet}
        applyLabel={`Show ${displayedCount}`}
        testId="fixtures-filters-sheet"
      >
        {/* Search */}
        <div className="space-y-1.5">
          <label className="text-[11.5px] text-[var(--text-2)] font-medium block">
            Search
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <Search className="w-4 h-4 text-[var(--text-3)]" strokeWidth={2} />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isBasketball
                  ? 'Search basketball team or league'
                  : 'Search club or league'
              }
              data-testid="fixtures-top-search"
              className="w-full min-h-[44px] pl-10 pr-11 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] outline-none focus-visible:border-[var(--accent)] transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setDebouncedSearchQuery('');
                }}
                type="button"
                className="absolute inset-y-0 right-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)]"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        {/* Date Window */}
        {activeTab === 'main' && (
          <div className="space-y-1.5">
            <div className="text-[11.5px] text-[var(--text-2)] font-medium">Date</div>
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none flex-nowrap">
              <button
                type="button"
                onClick={() => applySelectedDates([], 'main')}
                className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 border transition-colors touch-press outline-none focus-visible:border-[var(--accent)] ${
                  selectedDates.length === 0
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                All days
              </button>
              <button
                type="button"
                onClick={() => applySelectedDates([todayIso], 'main')}
                className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 border transition-colors touch-press outline-none focus-visible:border-[var(--accent)] ${
                  isOnlyTodayActive
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => applySelectedDates([dateChipOptions[1]?.isoDate || todayIso], 'main')}
                className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 border transition-colors touch-press outline-none focus-visible:border-[var(--accent)] ${
                  selectedDates.length === 1 && selectedDates[0] === dateChipOptions[1]?.isoDate
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                Tomorrow
              </button>
              <button
                type="button"
                onClick={handleToggleWeekend}
                className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 border transition-colors touch-press outline-none focus-visible:border-[var(--accent)] ${
                  isWeekendActive
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                Weekend
              </button>
            </div>
          </div>
        )}

        {/* Competition Selector + Status */}
        <div className="space-y-3">
          <CompetitionFilter
            selectedCompetitionIds={selectedCompIds}
            onApplyCompetitionIds={applyCompetitionIds}
            groups={compGroups}
            totalFixturesCount={totalCompetitionsFixtures}
            showSportBadge={isMultiSport}
            triggerMode="chip"
          />

          <div>
            <label className="text-[11.5px] text-[var(--text-2)] font-medium mb-1 block">
              Status
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] outline-none focus-visible:border-[var(--accent)] appearance-none cursor-pointer"
            >
              <option value="ALL">All fixtures</option>
              <option value="TIMED">Upcoming</option>
              <option value="IN_PLAY">Live now</option>
              <option value="FINISHED">Completed</option>
            </select>
          </div>
        </div>

        {/* Quick League Filter Chips */}
        {quickLeagueChips.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11.5px] text-[var(--text-2)] font-medium">Quick leagues</div>
            <div className="flex items-center flex-wrap gap-2" role="group" aria-label="League quick filter">
              <button
                type="button"
                onClick={() => applyCompetitionIds([])}
                className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors touch-press shrink-0 border outline-none focus-visible:border-[var(--accent)] ${
                  selectedCompIds.length === 0
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                All leagues
              </button>
              {quickLeagueChips.map((chip) => {
                const isActive = selectedCompSet.has(chip.id.toLowerCase());
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => toggleQuickChip(chip.id)}
                    className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors touch-press shrink-0 border flex items-center gap-1.5 outline-none focus-visible:border-[var(--accent)] ${
                      isActive
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span className="text-[10.5px] opacity-75 tabular-nums">{chip.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Market Focus Chips */}
        {!isBasketball && !isMultiSport && (
          <div className="space-y-2">
            <div className="text-[11.5px] text-[var(--text-2)] font-medium">Market focus</div>
            <div className="flex items-center flex-wrap gap-2">
              {footballMarketFilters.map((tab) => {
                const isActive = selectedFootballGroup === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setSelectedFootballGroup(tab.id)}
                    type="button"
                    className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors touch-press shrink-0 border outline-none focus-visible:border-[var(--accent)] ${
                      isActive
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <div>
              <Link
                href={marketFinderHrefForGroup}
                onClick={() => setFiltersSheetOpen(false)}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--accent)] hover:underline min-h-[36px] py-1"
              >
                <span>See all games for this market</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              </Link>
            </div>
          </div>
        )}

        {isBasketball && (
          <div className="space-y-2">
            <div className="text-[11.5px] text-[var(--text-2)] font-medium">Market focus</div>
            <div className="flex items-center flex-wrap gap-2">
              {basketballMarketFilters.map((tab) => {
                const isActive = selectedBbGroup === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setSelectedBbGroup(tab.id)}
                    type="button"
                    className={`min-h-[38px] px-3.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors touch-press shrink-0 border outline-none focus-visible:border-[var(--accent)] ${
                      isActive
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2 text-[11.5px] text-[var(--text-2)] flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-[var(--text)]">9 market families active</strong> · Joint distribution, calibrated per family (no quarter markets).
              </span>
              <Link
                href="/markets?sport=basketball"
                onClick={() => setFiltersSheetOpen(false)}
                className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
              >
                Market finder
              </Link>
            </div>
          </div>
        )}
      </FilterBottomSheet>

      {/* Leagues Bottom Sheet */}
      <LeaguesBottomSheet
        open={leaguesSheetOpen}
        sport={sport}
        groups={compGroups}
        selectedIds={selectedCompIds}
        totalFixturesCount={totalCompetitionsFixtures}
        onClose={closeLeaguesSheet}
        onApply={applyCompetitionIds}
      />

      {/* Calendar Bottom Sheet */}
      <DateCalendarBottomSheet
        open={calendarSheetOpen}
        selectedDates={activeTab === 'results' ? [] : selectedDates}
        countsByDate={apiCountsByDate}
        timeZone={clientTz}
        onClose={closeCalendarSheet}
        onApplyDates={(dates) => applySelectedDates(dates, 'main')}
        onSelectPastDate={handleSelectPastDate}
      />

      {/* Selected Competition Removable Chips Above the List */}
      {selectedCompIds.length > 0 && (
        <div
          className="flex items-center flex-wrap gap-2 pt-0.5"
          data-testid="selected-competition-chips"
          aria-label="Active competition filters"
        >
          {selectedCompIds.map((id) => {
            const meta = compMetaById.get(id);
            const fallbackName = CANONICAL_COMPETITIONS_CATALOG[id]?.name || id;
            const label = cleanDisplayText(meta?.name || fallbackName);
            // Guarantee league chip count matches the displayed list/filters identically
            const count =
              !isLoading && (!hasMore || hasClientOnlyGroupFilter)
                ? displayedLeagueCounts.get(id) ?? 0
                : selectedCompIds.length === 1 && !hasClientOnlyGroupFilter && !debouncedSearchQuery.trim()
                ? totalAvailableFixtures
                : meta?.count;
            return (
              <button
                key={id}
                type="button"
                onClick={() => applyCompetitionIds(selectedCompIds.filter((x) => x !== id))}
                className="min-h-[44px] pl-3.5 pr-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] text-[12.5px] font-semibold inline-flex items-center gap-2 touch-press"
                aria-label={`Remove ${label} filter`}
              >
                <span>{label}</span>
                {typeof count === 'number' && (
                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] tabular-nums">
                    {count}
                  </span>
                )}
                <X className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} />
              </button>
            );
          })}
          {selectedCompIds.length > 1 && (
            <button
              type="button"
              onClick={() => applyCompetitionIds([])}
              className="min-h-[44px] px-3 rounded-full border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text-2)] hover:text-[var(--text)] touch-press"
            >
              Clear all
            </button>
          )}
        </div>
      )}

      {/* Notices */}
      {(storedHistoryMode || hasFreeFixturesSource === false) && !isBasketball && (
        <div className="p-3 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[12px] flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" />
          <span>Fixtures not available for this league. Showing stored match history and picks only.</span>
        </div>
      )}

      {unmappedFixtures.length > 0 && (
        <div className="p-3 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[12px] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {unmappedFixtures.length} fixture{unmappedFixtures.length === 1 ? '' : 's'} could not be mapped to a canonical league and {unmappedFixtures.length === 1 ? 'was' : 'were'} withheld.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowUnmappedDetails((v) => !v)}
              className="min-h-[36px] px-2.5 rounded-[8px] border border-[var(--medium)]/30 text-[11px] font-semibold shrink-0"
            >
              {showUnmappedDetails ? 'Hide' : 'List'}
            </button>
          </div>
          {showUnmappedDetails && (
            <ul className="space-y-1 text-[11px] text-[var(--text)] border-t border-[var(--medium)]/20 pt-2">
              {unmappedFixtures.slice(0, 20).map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {cleanDisplayText(u.homeTeamName)} vs {cleanDisplayText(u.awayTeamName)}
                  </span>
                  <span className="text-[var(--text-2)] shrink-0">
                    {cleanDisplayText(u.reason)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isSavedCopy && fixtures.length > 0 && (
        <div className="p-3 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[12px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {isOffline ? 'Offline' : error || (serverStatus ? `Server error (${serverStatus})` : 'Server unavailable')}: showing saved copy{lastUpdated ? ` (${lastUpdated})` : ''}.
            </span>
          </div>
          <span className="shrink-0 px-2 py-0.5 rounded-full bg-[var(--medium)]/20 text-[10.5px] font-semibold">
            Saved copy
          </span>
        </div>
      )}

      {showStaleBanner && !isSavedCopy && (
        <div className="p-3 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[12px] space-y-1">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {failedProvider
                ? `Feed ${failedProvider} refresh failed. Showing stored fixtures older than ${staleWindowLabel}.`
                : `Stored fixtures are older than ${staleWindowLabel} (last updated ${lastUpdated || 'never'}).`}
            </span>
          </div>
        </div>
      )}

      {(lockedCount ?? 0) > 0 && typeof freeVisibleLimit === 'number' && (
        <div
          data-testid="free-plan-banner"
          className="px-3.5 py-2.5 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[12px]"
        >
          <div className="flex items-center gap-2 text-[var(--text-2)]">
            <Lock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
            <span>
              Free plan: showing{' '}
              <strong className="text-[var(--text)] tabular-nums">{freeVisibleLimit}</strong> of{' '}
              <strong className="text-[var(--text)] tabular-nums">
                {freeTotalGames ?? totalAvailableFixtures}
              </strong>{' '}
              predictions today.
            </span>
          </div>
          <Link
            href="/pricing"
            className="min-h-[34px] px-3 rounded-[9px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold inline-flex items-center shrink-0 hover:opacity-95"
          >
            Upgrade to unlock
          </Link>
        </div>
      )}

      {/* Fixtures List / Skeleton Loaders */}
      {isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading fixtures">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-[var(--surface)] rounded-[18px] border border-[var(--line)] animate-pulse p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-36 bg-[var(--surface-2)] rounded" />
                <div className="h-3.5 w-14 bg-[var(--surface-2)] rounded" />
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-[var(--surface-2)]" />
                  <div className="h-4 w-44 bg-[var(--surface-2)] rounded" />
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-[var(--surface-2)]" />
                  <div className="h-4 w-40 bg-[var(--surface-2)] rounded" />
                </div>
              </div>
              <div className="h-24 bg-[var(--surface-2)] rounded-[12px]" />
              <div className="h-5 w-32 bg-[var(--surface-2)] rounded" />
            </div>
          ))}
        </div>
      ) : isMultiSport ? (
        filteredAllSports.length > 0 ? (
          (() => {
            const shouldGroup = selectedDates.length > 1;
            const renderCard = (f: Fixture) => {
              if (f.sport === 'basketball') {
                return (
                  <NBAGameCard
                    key={f.id}
                    fixture={f}
                    evaluation={evaluations?.[f.id]}
                  />
                );
              }
              const ev = footballEvalById.get(f.id);
              return (
                <FixtureCard
                  key={f.id}
                  fixture={f}
                  topPrediction={ev?.topPick}
                  noRecommendationReason={ev?.noRecommendationReason}
                  writtenExplanation={ev?.writtenExplanation}
                />
              );
            };
            if (!shouldGroup) {
              return <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{filteredAllSports.map(renderCard)}</div>;
            }
            const byDate = new Map<string, Fixture[]>();
            for (const f of filteredAllSports) {
              const dt = new Date(f.kickoffTime);
              const iso = Number.isNaN(dt.getTime()) ? 'TBD' : formatDateInTimeZone(dt, clientTz);
              const arr = byDate.get(iso) || [];
              arr.push(f);
              byDate.set(iso, arr);
            }
            return (
              <div className="space-y-4">
                {Array.from(byDate.entries()).map(([iso, items]) => (
                  <section key={iso} className="space-y-2.5">
                    <div
                      className="sticky z-10 -mx-4 px-4 py-2 bg-[var(--bg-sticky)] backdrop-blur-sm border-b border-[var(--line)] flex items-center justify-between"
                      style={{ top: 'calc(var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px))) + 150px)' }}
                    >
                      <span className="font-display text-[13px] font-semibold text-[var(--text)]">
                        {iso === 'TBD' ? 'Unscheduled' : formatStickyDateHeader(iso, nowMemo, clientTz)}
                      </span>
                      <span className="text-[11.5px] font-semibold text-[var(--text-2)] tabular-nums">
                        {items.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{items.map(renderCard)}</div>
                  </section>
                ))}
              </div>
            );
          })()
        ) : (
          <div className="border border-dashed border-[var(--border-strong)] bg-[var(--surface)] rounded-[18px] p-6 text-center space-y-3">
            <div className="w-[46px] h-[46px] rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-2)] mx-auto">
              <Calendar className="w-5 h-5" strokeWidth={2} />
            </div>
            <div className="font-display text-[15px] font-semibold text-[var(--text)]">
              No games scheduled
            </div>
            <p className="text-[12.5px] text-[var(--text-2)] max-w-xs mx-auto leading-[1.5]">
              {emptyStateMessage}
            </p>
            {hasActiveFilters && (
              <div>
                <button
                  onClick={handleClearFilters}
                  type="button"
                  className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--surface)] text-[12.5px] font-medium text-[var(--text)] transition-colors touch-press"
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
        )
      ) : isBasketball ? (
        filteredBasketball.length > 0 ? (
          (() => {
            const shouldGroup = selectedDates.length > 1;
            const renderCard = (f: Fixture) => (
              <NBAGameCard
                key={f.id}
                fixture={f}
                evaluation={evaluations?.[f.id]}
                marketGroupFilter={selectedBbGroup}
              />
            );
            if (!shouldGroup) {
              return <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{filteredBasketball.map(renderCard)}</div>;
            }
            const byDate = new Map<string, Fixture[]>();
            for (const f of filteredBasketball) {
              const dt = new Date(f.kickoffTime);
              const iso = Number.isNaN(dt.getTime()) ? 'TBD' : formatDateInTimeZone(dt, clientTz);
              const arr = byDate.get(iso) || [];
              arr.push(f);
              byDate.set(iso, arr);
            }
            return (
              <div className="space-y-4">
                {Array.from(byDate.entries()).map(([iso, items]) => (
                  <section key={iso} className="space-y-2.5">
                    <div
                      className="sticky z-10 -mx-4 px-4 py-2 bg-[var(--bg-sticky)] backdrop-blur-sm border-b border-[var(--line)] flex items-center justify-between"
                      style={{ top: 'calc(var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px))) + 150px)' }}
                    >
                      <span className="font-display text-[13px] font-semibold text-[var(--text)]">
                        {iso === 'TBD' ? 'Unscheduled' : formatStickyDateHeader(iso, nowMemo, clientTz)}
                      </span>
                      <span className="text-[11.5px] font-semibold text-[var(--text-2)] tabular-nums">
                        {items.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{items.map(renderCard)}</div>
                  </section>
                ))}
              </div>
            );
          })()
        ) : (
          <div className="space-y-4">
            <div
              data-testid="basketball-empty-state"
              className="border border-dashed border-[var(--border-strong)] bg-[var(--surface)] rounded-[18px] p-6 text-center space-y-3"
            >
              <div className="w-[46px] h-[46px] rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-2)] mx-auto">
                <Calendar className="w-5 h-5" strokeWidth={2} />
              </div>
              <div className="font-display text-[15px] font-semibold text-[var(--text)]">
                {isOnlyTodayActive
                  ? formattedNextBbDate
                    ? `No basketball games today. Next games on ${formattedNextBbDate}`
                    : 'No basketball games today.'
                  : 'No games matched these filters'}
              </div>
              <p className="text-[12.5px] text-[var(--text-2)] max-w-sm mx-auto leading-[1.5]">
                {emptyStateMessage}
              </p>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                {selectedDates.length > 0 && (
                  <button
                    onClick={() => applySelectedDates([], activeTab)}
                    type="button"
                    className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold transition-opacity touch-press"
                  >
                    Show all days
                  </button>
                )}
                {hasActiveFilters && (
                  <button
                    onClick={handleClearFilters}
                    type="button"
                    className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--surface)] text-[12.5px] font-medium text-[var(--text)] transition-colors touch-press"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            {isOnlyTodayActive && formattedNextBbDate && (
              <section
                aria-label={`Next games on ${formattedNextBbDate}`}
                data-testid="basketball-next-games"
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="font-display text-[15px] font-bold text-[var(--text)]">
                    Next games · {formattedNextBbDate}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedCompIds.length > 0) applyCompetitionIds([]);
                      applySelectedDates([], 'main');
                    }}
                    className="text-[12px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    View all
                  </button>
                </div>
                {isLoadingNextGames ? (
                  <div className="space-y-2.5 animate-pulse">
                    {[1, 2].map((i) => (
                      <div key={i} className="h-32 rounded-[18px] bg-[var(--surface)] border border-[var(--line)]" />
                    ))}
                  </div>
                ) : nextGames.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {nextGames.map((f) => (
                      <NBAGameCard
                        key={f.id}
                        fixture={f}
                        evaluation={nextGamesEvals[f.id]}
                        marketGroupFilter={selectedBbGroup}
                      />
                    ))}
                  </div>
                ) : null}
              </section>
            )}
          </div>
        )
      ) : filteredFootball.length > 0 ? (
        (() => {
          const shouldGroup = selectedDates.length > 1;
          const renderCard = ({
            fixture,
            context,
            topPick,
            predictions,
            noRecommendationReason,
            writtenExplanation,
          }: (typeof filteredFootball)[number]) => {
            const focusedPick =
              selectedFootballGroup === 'multi_goals' && topPick?.marketCategory !== 'multi_goals'
                ? predictions.find(
                    (p) =>
                      matchesFootballMarketGroup(p, 'multi_goals') &&
                      !p.isSpeculative &&
                      Boolean(p.isValidated) &&
                      (p.rankingScore ?? 0) > 0
                  ) || topPick
                : selectedFootballGroup === 'goal_runs' && topPick?.marketCategory !== 'goal_runs'
                ? predictions
                    .filter((p) => matchesFootballMarketGroup(p, 'goal_runs'))
                    .sort(
                      (a, b) =>
                        (b.calibratedProbability ?? b.modelProbability) -
                        (a.calibratedProbability ?? a.modelProbability)
                    )[0] || topPick
                : topPick;
            const syncedWrittenExplanation =
              !fixture.predictionLocked &&
              focusedPick &&
              topPick?.marketCode !== focusedPick.marketCode
                ? (() => {
                    const regenerated = generateFootballExplanation({
                      fixture,
                      evaluation: {
                        topPick: focusedPick,
                        predictions,
                        noRecommendationReason,
                      },
                      context,
                    });
                    if (writtenExplanation?.tierLocked) {
                      return {
                        ...regenerated,
                        fullSummary: '',
                        driverTiles: [],
                        reasoning: {},
                        alternates: [],
                        marketBoard: [],
                        tierLocked: true,
                        dailySummaryLimitReached: Boolean(writtenExplanation.dailySummaryLimitReached),
                      };
                    }
                    return writtenExplanation
                      ? {
                          ...regenerated,
                          tierLocked: writtenExplanation.tierLocked,
                          dailySummaryLimitReached: writtenExplanation.dailySummaryLimitReached,
                        }
                      : regenerated;
                  })()
                : writtenExplanation;
            return (
              <FixtureCard
                key={fixture.id}
                fixture={fixture}
                topPrediction={focusedPick}
                noRecommendationReason={noRecommendationReason}
                writtenExplanation={syncedWrittenExplanation}
              />
            );
          };

          if (!shouldGroup) {
            return <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{filteredFootball.map(renderCard)}</div>;
          }

          const byDate = new Map<string, (typeof filteredFootball)[number][]>();
          for (const item of filteredFootball) {
            const dt = new Date(item.fixture.kickoffTime);
            const iso = Number.isNaN(dt.getTime()) ? 'TBD' : formatDateInTimeZone(dt, clientTz);
            const arr = byDate.get(iso) || [];
            arr.push(item);
            byDate.set(iso, arr);
          }

          return (
            <div className="space-y-4">
              {Array.from(byDate.entries()).map(([iso, items]) => (
                <section key={iso} className="space-y-2.5">
                  <div
                    className="sticky z-10 -mx-4 px-4 py-2 bg-[var(--bg-sticky)] backdrop-blur-sm border-b border-[var(--line)] flex items-center justify-between"
                    style={{ top: 'calc(var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px))) + 150px)' }}
                  >
                    <span className="font-display text-[13px] font-semibold text-[var(--text)]">
                      {iso === 'TBD' ? 'Unscheduled' : formatStickyDateHeader(iso, nowMemo, clientTz)}
                    </span>
                    <span className="text-[11.5px] font-semibold text-[var(--text-2)] tabular-nums">
                      {items.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{items.map(renderCard)}</div>
                </section>
              ))}
            </div>
          );
        })()
      ) : !storedHistoryMode && (error || !liveDataAvailable) && fixtures.length === 0 ? (
        <div className="border border-[var(--line)] bg-[var(--danger-soft)] rounded-[18px] p-6 text-center space-y-3">
          <div className="w-[46px] h-[46px] rounded-full bg-[var(--danger-soft)] text-[var(--danger)] flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="font-display text-[16px] font-bold text-[var(--text)]">
            {isOffline
              ? 'Offline: browser is not connected'
              : error || `Fixtures unavailable${serverStatus ? ` (${serverStatus})` : ''}`}
          </div>
          <p className="text-[12.5px] text-[var(--text-2)] max-w-sm mx-auto leading-[1.5]">
            {isOffline
              ? 'Your browser appears offline and no saved copy exists for this filter.'
              : `Request could not load fresh fixtures${lastUpdated ? ` (last updated ${lastUpdated})` : ''}.`}
          </p>
          {failedProvider && (
            <div className="text-[12px] text-[var(--danger)]">
              Failed provider: <span className="font-semibold">{failedProvider}</span>
            </div>
          )}
          {quotaHeaders && Object.keys(quotaHeaders).length > 0 && (
            <div className="mt-2 p-2.5 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-left max-w-sm mx-auto text-[11px] text-[var(--text-2)] space-y-1">
              <div className="text-[var(--text)] font-semibold">Quota response headers</div>
              {Object.entries(quotaHeaders).map(([key, val]) => (
                <div key={key} className="flex justify-between tabular-nums">
                  <span className="text-[var(--text-3)]">{key}:</span>
                  <span className="text-[var(--text)]">{val}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="border border-dashed border-[var(--border-strong)] bg-[var(--surface)] rounded-[18px] p-6 text-center space-y-3">
          <div className="w-[46px] h-[46px] rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-2)] mx-auto">
            <Calendar className="w-5 h-5" strokeWidth={2} />
          </div>
          <div className="font-display text-[15px] font-semibold text-[var(--text)]">
            No games scheduled
          </div>
          <p className="text-[12.5px] text-[var(--text-2)] max-w-xs mx-auto leading-[1.5]">
            {emptyStateMessage}
          </p>
          {hasActiveFilters && (
            <div>
              <button
                onClick={handleClearFilters}
                type="button"
                className="min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] hover:bg-[var(--surface)] text-[12.5px] font-medium text-[var(--text)] transition-colors touch-press"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}

      {!isLoading && hasMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={isLoadingMore}
            className="min-h-[44px] px-5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[13px] font-semibold text-[var(--text)] transition-colors touch-press disabled:opacity-60 inline-flex items-center gap-2"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isLoadingMore ? 'animate-spin text-[var(--accent)]' : ''}`} />
            <span>
              {isLoadingMore
                ? 'Loading more fixtures...'
                : `Load more fixtures (${fixtures.length} of ${totalAvailableFixtures})`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function MatchesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 py-2 animate-pulse">
          <div className="h-8 w-40 bg-[var(--surface)] rounded-[8px]" />
          <div className="h-11 bg-[var(--surface)] rounded-[12px]" />
          <div className="h-48 bg-[var(--surface)] rounded-[18px]" />
        </div>
      }
    >
      <MatchesPageInner />
    </Suspense>
  );
}
