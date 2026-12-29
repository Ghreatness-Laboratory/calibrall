'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Grid3X3,
  Info,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import ChangePlanSheet from '@/components/ChangePlanSheet';
import BasketballMarketsView from '@/components/markets/BasketballMarketsView';
import { useSport } from '@/lib/context/SportContext';
import CardsEvidenceRow from '@/components/CardsEvidenceRow';
import CorrectScoreDetailModal from '@/components/CorrectScoreDetailModal';
import LogoLoader, { InlineUpdatingLoader } from '@/components/LogoLoader';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { useScrollRestoration } from '@/lib/hooks/useScrollRestoration';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
import {
  DEFAULT_DISPLAY_TIME_ZONE,
  formatDateInTimeZone,
  formatDateSelectionParam,
  formatMatchDateTime,
  getClientTimeZone,
  matchesAnyDate,
  parseSelectedDatesParam,
  addDaysToIsoDate,
} from '@/lib/utils/dateWindow';
import {
  getMarketFinderCatalog,
  type MarketFinderFamily,
} from '@/lib/markets/marketFinderCatalog';
import type {
  MarketFinderDay,
  MarketFinderMinTier,
  MarketFinderResponse,
  MarketFinderRow,
  MarketFinderSort,
  MarketFinderViewMode,
} from '@/lib/markets/marketFinderService';
import type {
  CorrectScoreMatchRow,
  CorrectScoreResponse,
  CorrectScoreSort,
} from '@/lib/markets/correctScoreService';
import {
  addManualSlipLeg,
  getStoredManualSlipLegs,
  getStoredSavedFixtures,
  toggleStoredSavedFixture,
} from '@/lib/storage/userStorage';

type MarketsPageMode = MarketFinderViewMode | 'correct_score';

const CLIENT_CACHE_TTL_MS = 120_000;
// An expired result is still shown straight away on return, then refreshed quietly.
const CLIENT_STALE_SHOW_MS = 30 * 60_000;
const marketFinderClientCache = new Map<string, { data: MarketFinderResponse; expiresAt: number }>();
const correctScoreClientCache = new Map<string, { data: CorrectScoreResponse; expiresAt: number }>();
const PAGE_SIZE = 20;

function formatKickoffDisplay(iso: string): string {
  const formatted = formatMatchDateTime(iso);
  return formatted === 'TBD' ? 'Scheduled' : cleanDisplayText(formatted);
}

function formatLocalKickoffDisplay(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Scheduled';
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();
  const timeStr = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (isToday) return cleanDisplayText(`Today ${timeStr}`);
  if (isTomorrow) return cleanDisplayText(`Tomorrow ${timeStr}`);
  const dayStr = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return cleanDisplayText(`${dayStr}, ${timeStr}`);
}

function tierBadgeStyle(tier: string): {
  label: string;
  classes: string;
} {
  if (tier === 'VERY_HIGH' || tier === 'HIGH') {
    return {
      label: tier === 'VERY_HIGH' ? 'Very High' : 'High',
      classes: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40',
    };
  }
  if (tier === 'MEDIUM') {
    return {
      label: 'Medium',
      classes: 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/40',
    };
  }
  return {
    label: 'Low',
    classes: 'bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--line)]',
  };
}

export default function MarketFinderPage() {
  const router = useRouter();
  const { sport, setSport, isSwitching } = useSport();
  const isBasketball = sport === 'basketball';
  const fallbackCatalog = useMemo(() => getMarketFinderCatalog(), []);

  const [viewMode, setViewMode] = useState<MarketsPageMode>('top_picks');
  const [familyId, setFamilyId] = useState<string>('goals');
  const [marketCode, setMarketCode] = useState<string>('TOTAL_GOALS_O15');
  const [day, setDay] = useState<MarketFinderDay>('today');
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [league, setLeague] = useState<string>('ALL');
  const [clientTz, setClientTz] = useState<string>(DEFAULT_DISPLAY_TIME_ZONE);
  const [minTier, setMinTier] = useState<MarketFinderMinTier>('MEDIUM');
  const [sort, setSort] = useState<MarketFinderSort>('lift');
  const [csSort, setCsSort] = useState<CorrectScoreSort>('kickoff');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [urlHydrated, setUrlHydrated] = useState<boolean>(false);
  // 'pick' = choose a market. 'results' = its own screen with that market's games.
  const [screen, setScreen] = useState<'pick' | 'results'>('pick');
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const pushedResultsRef = useRef<boolean>(false);

  const [data, setData] = useState<MarketFinderResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [planLocked, setPlanLocked] = useState<boolean>(false);
  const [upgradeSheetOpen, setUpgradeSheetOpen] = useState<boolean>(false);

  const [csData, setCsData] = useState<CorrectScoreResponse | null>(null);
  const [csLoading, setCsLoading] = useState<boolean>(false);
  const [csError, setCsError] = useState<string | null>(null);
  const [selectedCsMatch, setSelectedCsMatch] = useState<CorrectScoreMatchRow | null>(null);

  const [showExcluded, setShowExcluded] = useState<boolean>(false);
  const [expandedScorecards, setExpandedScorecards] = useState<Record<string, boolean>>({});
  const [savedFixtureIds, setSavedFixtureIds] = useState<Set<string>>(new Set());
  const [addedSlipKeys, setAddedSlipKeys] = useState<Set<string>>(new Set());

  // Module-level maps (not per-mount) so results survive opening a match and coming back.
  const clientCacheRef = useRef(marketFinderClientCache);
  const csClientCacheRef = useRef(correctScoreClientCache);

  useScrollRestoration(
    `markets|${screen}|${viewMode}|${familyId}|${marketCode}|${day}|${league}|${page}`,
    !isLoading && !csLoading && (Boolean(data) || Boolean(csData))
  );

  useEffect(() => {
    setSavedFixtureIds(new Set(getStoredSavedFixtures()));
    const legs = getStoredManualSlipLegs();
    setAddedSlipKeys(new Set(legs.map((l) => `${l.matchId}::${l.marketCode}`)));

    const tz = getClientTimeZone();
    setClientTz(tz);

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const requestedView = (params.get('view') || '').toLowerCase();
      const requestedFamily = params.get('family');
      const requestedMarket = params.get('market');
      if (
        params.get('screen') === 'results' ||
        requestedView === 'correct_score' ||
        Boolean(requestedFamily) ||
        Boolean(requestedMarket)
      ) {
        setScreen('results');
      }
      if (
        requestedView === 'correct_score' ||
        requestedFamily?.toLowerCase() === 'correct_score' ||
        requestedMarket?.toUpperCase() === 'CORRECT_SCORE'
      ) {
        setViewMode('correct_score');
        setCsSort('kickoff');
      } else if (requestedFamily) {
        const matched = fallbackCatalog.find((f) => f.id === requestedFamily);
        if (matched) {
          setViewMode('by_market');
          setSort('confidence');
          setFamilyId(matched.id);
          setMarketCode(
            requestedMarket ||
              matched.defaultMarketCode ||
              matched.variants[0]?.marketCode ||
              'TOTAL_GOALS_O15'
          );
        }
      } else if (requestedMarket) {
        setViewMode('by_market');
        setSort('confidence');
        setMarketCode(requestedMarket);
      }

      const rawLeague = params.get('league') || params.get('competition') || params.get('competition_id');
      if (rawLeague) {
        const firstLeague = rawLeague.split(',').map((s) => s.trim()).filter(Boolean)[0];
        if (firstLeague && firstLeague.toUpperCase() !== 'ALL') {
          setLeague(firstLeague);
        }
      }

      const rawDate = params.get('date') || params.get('day');
      if (rawDate) {
        const now = new Date();
        const todayIso = formatDateInTimeZone(now, tz);
        const tomorrowIso = addDaysToIsoDate(todayIso, 1);
        const lower = rawDate.trim().toLowerCase();
        if (lower === 'today') {
          setDay('today');
          setSelectedDates([]);
        } else if (lower === 'tomorrow') {
          setDay('tomorrow');
          setSelectedDates([]);
        } else if (lower === 'next7') {
          setDay('next7');
          setSelectedDates([]);
        } else {
          const parsed = parseSelectedDatesParam(rawDate, tz, now);
          if (parsed.length === 1 && parsed[0] === todayIso) {
            setDay('today');
            setSelectedDates([]);
          } else if (parsed.length === 1 && parsed[0] === tomorrowIso) {
            setDay('tomorrow');
            setSelectedDates([]);
          } else if (parsed.length > 0) {
            setDay('next7');
            setSelectedDates(parsed);
          }
        }
      }
      setUrlHydrated(true);
    }
  }, [fallbackCatalog]);

  // Browser back/forward moves between the market list and a market's results screen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      const isResults = new URLSearchParams(window.location.search).get('screen') === 'results';
      if (!isResults) pushedResultsRef.current = false;
      setScreen(isResults ? 'results' : 'pick');
      setShowFilters(false);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Keep ?date= and ?league= in sync with the URL for refresh & sharing
  useEffect(() => {
    if (!urlHydrated || isBasketball || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const todayIso = formatDateInTimeZone(new Date(), clientTz);
    const dateToken =
      selectedDates.length > 0
        ? formatDateSelectionParam(selectedDates)
        : day === 'tomorrow'
        ? addDaysToIsoDate(todayIso, 1)
        : day === 'next7'
        ? 'next7'
        : todayIso;
    params.delete('day');
    params.delete('competition');
    params.delete('competition_id');
    params.set('date', dateToken);
    if (league && league !== 'ALL') {
      params.set('league', league);
    } else {
      params.delete('league');
    }
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [urlHydrated, isBasketball, day, selectedDates, league, clientTz]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 150);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const catalog: MarketFinderFamily[] = useMemo(() => {
    const raw = data?.catalog || fallbackCatalog;
    return [
      ...raw.filter((f) => f.isValidated !== false),
      ...raw.filter((f) => f.isValidated === false),
    ];
  }, [data?.catalog, fallbackCatalog]);

  const activeFamily = useMemo(() => {
    return (
      catalog.find((f) => f.id === familyId) ||
      catalog[0] ||
      fallbackCatalog[0]
    );
  }, [catalog, fallbackCatalog, familyId]);

  const activeVariants = useMemo(() => {
    const raw = activeFamily?.variants || [];
    return [
      ...raw.filter((v) => v.isValidated !== false),
      ...raw.filter((v) => v.isValidated === false),
    ];
  }, [activeFamily]);

  const activeVariant = useMemo(() => {
    return (
      activeVariants.find((v) => v.marketCode === marketCode) ||
      activeVariants[0]
    );
  }, [activeVariants, marketCode]);

  const isSelectedMarketUnvalidated = useMemo(() => {
    if (viewMode !== 'by_market') return false;
    if (data && data.query.marketCode === marketCode && data.selectedMarketValidated === false) {
      return true;
    }
    return activeVariant?.isValidated === false;
  }, [viewMode, data, marketCode, activeVariant]);

  const jumpSuggestions = useMemo(() => {
    if (
      data &&
      data.query.marketCode === marketCode &&
      Array.isArray(data.suggestedValidatedMarkets) &&
      data.suggestedValidatedMarkets.length > 0
    ) {
      return data.suggestedValidatedMarkets.slice(0, 3);
    }
    return catalog
      .filter((f) => f.isValidated !== false && f.id !== 'draw_no_bet')
      .slice(0, 3)
      .map((f) => {
        const defVar =
          f.variants.find((v) => v.marketCode === f.defaultMarketCode) || f.variants[0];
        return {
          familyId: f.id,
          marketCode: defVar.marketCode,
          label: defVar.label,
          shortLabel: f.label,
          qualifyingCount: 0,
          bss: defVar.validationBss ?? 0,
        };
      });
  }, [data, marketCode, catalog]);

  const buildResultsUrl = (
    nextView: 'by_market' | 'correct_score',
    nextFamily?: string,
    nextMarket?: string
  ) => {
    const params = new URLSearchParams(window.location.search);
    params.set('screen', 'results');
    params.delete('view');
    params.delete('family');
    params.delete('market');
    if (nextView === 'correct_score') {
      params.set('view', 'correct_score');
    } else {
      if (nextFamily) params.set('family', nextFamily);
      if (nextMarket) params.set('market', nextMarket);
    }
    return `${window.location.pathname}?${params.toString()}`;
  };

  // Opens the market's games as their own screen (a real history entry, so Back returns to the list).
  const openResults = (
    nextView: 'by_market' | 'correct_score',
    nextFamily?: string,
    nextMarket?: string
  ) => {
    setScreen('results');
    setShowFilters(false);
    if (typeof window === 'undefined') return;
    window.history.pushState(
      { marketsScreen: 'results' },
      '',
      buildResultsUrl(nextView, nextFamily, nextMarket)
    );
    pushedResultsRef.current = true;
    window.scrollTo({ top: 0 });
  };

  const closeResults = () => {
    if (typeof window !== 'undefined' && pushedResultsRef.current) {
      window.history.back();
      return;
    }
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.delete('screen');
      params.delete('view');
      params.delete('family');
      params.delete('market');
      const qs = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }
    setScreen('pick');
    setShowFilters(false);
  };

  // Switching variant while already on the results screen keeps the same screen.
  const selectVariantOnResults = (nextMarket: string) => {
    setMarketCode(nextMarket);
    if (sort === 'lift') setSort('confidence');
    setPage(1);
    setShowExcluded(false);
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        window.history.state,
        '',
        buildResultsUrl('by_market', familyId, nextMarket)
      );
    }
  };

  const handleViewModeChange = (nextMode: MarketsPageMode) => {
    setViewMode(nextMode);
    setPage(1);
    setShowExcluded(false);
    setSelectedCsMatch(null);
    if (nextMode === 'top_picks' && sort === 'confidence') {
      setSort('lift');
    } else if (nextMode === 'by_market' && sort === 'lift') {
      setSort('confidence');
    }
  };

  const handleFamilyChange = (nextFamilyId: string) => {
    if (nextFamilyId === '__correct_score__') {
      handleViewModeChange('correct_score');
      openResults('correct_score');
      return;
    }
    const nextFamily =
      catalog.find((f) => f.id === nextFamilyId) || fallbackCatalog[0];
    const nextMarketCode =
      nextFamily.defaultMarketCode || nextFamily.variants[0]?.marketCode || 'TOTAL_GOALS_O15';
    setViewMode('by_market');
    setFamilyId(nextFamily.id);
    setMarketCode(nextMarketCode);
    if (sort === 'lift') setSort('confidence');
    setPage(1);
    setShowExcluded(false);
    setSelectedCsMatch(null);
    openResults('by_market', nextFamily.id, nextMarketCode);
  };

  const handleJumpToValidatedMarket = (nextFamilyId: string, nextMarketCode: string) => {
    setViewMode('by_market');
    setFamilyId(nextFamilyId);
    setMarketCode(nextMarketCode);
    if (sort === 'lift') setSort('confidence');
    setPage(1);
    setShowExcluded(false);
    openResults('by_market', nextFamilyId, nextMarketCode);
  };

  const fetchMarketFinder = useCallback(async () => {
    if (viewMode === 'correct_score') return;
    const qs = new URLSearchParams({
      view: viewMode,
      day,
      league,
      minTier,
      sort,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (viewMode === 'by_market') {
      qs.set('family', familyId);
      qs.set('market', marketCode);
    }
    if (debouncedSearch) {
      qs.set('q', debouncedSearch);
    }

    const cacheKey = qs.toString();
    const cached = clientCacheRef.current.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      setData(cached.data);
      setIsLoading(false);
      setErrorMessage(null);
      return;
    }

    if (cached && cached.expiresAt + CLIENT_STALE_SHOW_MS > now) {
      setData(cached.data);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    setErrorMessage(null);
    try {
      const res = await cachedFetchJson<MarketFinderResponse | { error?: string }>(
        `/api/v1/markets?${cacheKey}`,
        { ttlMs: CLIENT_CACHE_TTL_MS }
      );
      if (res.status === 403) {
        setPlanLocked(true);
        setData(null);
        setErrorMessage(null);
        setIsLoading(false);
        return;
      }
      if (!res.ok || !res.data || 'error' in res.data) {
        setPlanLocked(false);
        setErrorMessage(
          cleanDisplayText((res.data as any)?.error || 'Could not load market finder results.')
        );
        setIsLoading(false);
        return;
      }
      setPlanLocked(false);
      clientCacheRef.current.set(cacheKey, {
        data: res.data as MarketFinderResponse,
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
      });
      setData(res.data as MarketFinderResponse);
    } catch {
      setErrorMessage('Network error while loading market finder results.');
    } finally {
      setIsLoading(false);
    }
  }, [viewMode, familyId, marketCode, day, league, minTier, sort, debouncedSearch, page]);

  const fetchCorrectScore = useCallback(async () => {
    if (viewMode !== 'correct_score') return;
    const qs = new URLSearchParams({
      day,
      league,
      sort: csSort,
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (debouncedSearch) {
      qs.set('q', debouncedSearch);
    }

    const cacheKey = qs.toString();
    const cached = csClientCacheRef.current.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      setCsData(cached.data);
      setCsLoading(false);
      setCsError(null);
      return;
    }

    if (cached && cached.expiresAt + CLIENT_STALE_SHOW_MS > now) {
      setCsData(cached.data);
      setCsLoading(false);
    } else {
      setCsLoading(true);
    }
    setCsError(null);
    try {
      const res = await cachedFetchJson<CorrectScoreResponse | { error?: string }>(
        `/api/v1/markets/correct-score?${cacheKey}`,
        { ttlMs: CLIENT_CACHE_TTL_MS }
      );
      if (!res.ok || !res.data || 'error' in res.data) {
        setCsError(
          cleanDisplayText((res.data as any)?.error || 'Could not load correct score results.')
        );
        setCsLoading(false);
        return;
      }
      csClientCacheRef.current.set(cacheKey, {
        data: res.data as CorrectScoreResponse,
        expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
      });
      setCsData(res.data as CorrectScoreResponse);
    } catch {
      setCsError('Network error while loading correct score results.');
    } finally {
      setCsLoading(false);
    }
  }, [viewMode, day, league, csSort, debouncedSearch, page]);

  useEffect(() => {
    if (isBasketball) return;
    if (viewMode === 'correct_score') {
      void fetchCorrectScore();
    } else {
      void fetchMarketFinder();
    }
  }, [viewMode, fetchMarketFinder, fetchCorrectScore, isBasketball]);

  const handleToggleSave = (
    e: React.MouseEvent<HTMLButtonElement>,
    fixtureId: string
  ) => {
    e.stopPropagation();
    const isNowSaved = toggleStoredSavedFixture(fixtureId);
    setSavedFixtureIds((prev) => {
      const next = new Set(prev);
      if (isNowSaved) next.add(fixtureId);
      else next.delete(fixtureId);
      return next;
    });
  };

  const handleAddToSlip = (
    e: React.MouseEvent<HTMLButtonElement>,
    row: MarketFinderRow
  ) => {
    e.stopPropagation();
    addManualSlipLeg({
      matchId: row.fixtureId,
      sport: 'football',
      homeTeamName: row.homeTeamName,
      awayTeamName: row.awayTeamName,
      matchLabel: `${row.homeTeamName} vs ${row.awayTeamName}`,
      competitionName: row.competitionName,
      kickoffTime: row.kickoffTime,
      marketCode: row.marketCode,
      marketName: row.marketName,
      selection: row.selectionPlain,
      calibratedProbability: row.calibratedProbability,
      confidenceTier: row.tier,
      decimalOdds: row.primaryPrice ? row.primaryPrice.decimalOdds : null,
      bookmakerName: row.primaryPrice ? row.primaryPrice.bookmaker : null,
      priceAgeLabel: row.primaryPrice ? row.primaryPrice.ageLabel : null,
      oneLineWhy: row.oneLineWhy,
      addedAt: new Date().toISOString(),
    });
    setAddedSlipKeys((prev) => {
      const next = new Set(prev);
      next.add(`${row.fixtureId}::${row.marketCode}`);
      return next;
    });
  };

  const handleToggleScorecard = (
    e: React.MouseEvent<HTMLButtonElement>,
    fixtureId: string
  ) => {
    e.stopPropagation();
    setExpandedScorecards((prev) => ({
      ...prev,
      [fixtureId]: !prev[fixtureId],
    }));
  };

  const handleRelaxFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setLeague('ALL');
    setMinTier('LOW');
    if (day === 'today' || day === 'tomorrow') {
      setDay('next7');
    }
    setPage(1);
    setShowExcluded(false);
  };

  const isCorrectScore = viewMode === 'correct_score';
  const manualLegCount = addedSlipKeys.size;
  // Instant client-side filter as user types, backed by debounced server query across all pages
  const qLower = searchInput.trim().toLowerCase();
  const rows = useMemo(() => {
    const serverRows = data?.rows || [];
    const dateFiltered =
      selectedDates.length > 0
        ? serverRows.filter((row) => matchesAnyDate(row.kickoffTime, selectedDates, clientTz))
        : serverRows;
    if (!qLower) return dateFiltered;
    return dateFiltered.filter((row) =>
      [
        row.homeTeamName,
        row.awayTeamName,
        row.homeTeamAbbr || '',
        row.awayTeamAbbr || '',
        row.competitionName,
        row.competitionCode,
      ].some((v) => v.toLowerCase().includes(qLower))
    );
  }, [data?.rows, qLower, selectedDates, clientTz]);
  const csRows = useMemo(() => {
    const serverRows = csData?.rows || [];
    if (!qLower) return serverRows;
    return serverRows.filter((row) =>
      [
        row.homeTeamName,
        row.awayTeamName,
        row.homeTeamAbbr || '',
        row.awayTeamAbbr || '',
        row.competitionName,
        row.competitionCode,
      ].some((v) => v.toLowerCase().includes(qLower))
    );
  }, [csData?.rows, qLower]);
  const excluded = data?.excluded || [];
  const excludedReasonGroups = useMemo(() => {
    const map = new Map<string, { reason: string; count: number; examples: string[] }>();
    for (const item of excluded) {
      const key = String(item.reason || 'Did not clear the evidence checks');
      const g = map.get(key) || { reason: key, count: 0, examples: [] };
      g.count += 1;
      if (g.examples.length < 3) g.examples.push(`${item.homeTeamName} vs ${item.awayTeamName}`);
      map.set(key, g);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }, [excluded]);
  const pagination = data?.pagination || {
    page,
    pageSize: PAGE_SIZE,
    totalRows: rows.length,
    totalPages: 1,
  };
  const csPagination = csData?.pagination || {
    page,
    pageSize: PAGE_SIZE,
    totalRows: csRows.length,
    totalPages: 1,
  };
  const agreementStats = data?.marketAgreementStats;
  const activeLeagues = isCorrectScore
    ? csData?.availableLeagues || []
    : data?.availableLeagues || [];
  const activeError = isCorrectScore ? csError : errorMessage;
  // Top picks lists inline. A chosen market (or Correct score) gets its own results screen.
  const onResults = screen === 'results' && viewMode !== 'top_picks';
  const hideResults = !onResults && viewMode !== 'top_picks';

  const sportQuery = sport && sport !== 'football' ? `?sport=${encodeURIComponent(sport)}` : '';

  if (isSwitching) {
    return (
      <div className="py-2 max-w-4xl mx-auto">
        <LogoLoader size={56} noun="Markets" subtitle="Switching sport." />
      </div>
    );
  }

  return (
    <div className="space-y-4 py-1 max-w-4xl mx-auto">
      {/* Sticky 44px Segmented Switch: Fixtures | By market */}
      <div
        className="sticky z-20 -mx-1 px-1 py-1 bg-[var(--bg)]/95 backdrop-blur-sm"
        style={{
          top: 'calc(var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px))) + var(--sport-bar-offset, 0px))',
        }}
      >
        <nav
          aria-label="Fixtures or market view switch"
          data-testid="markets-fixtures-switch"
          className="grid grid-cols-2 h-[44px] min-h-[44px] p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] gap-1"
        >
          <Link
            href={`/fixtures${sportQuery}`}
            className="h-full rounded-[9px] text-[12.5px] font-semibold flex items-center justify-center whitespace-nowrap text-[var(--text-2)] hover:text-[var(--text)] transition-colors touch-press"
          >
            Fixtures
          </Link>
          <Link
            href={`/markets${sportQuery}`}
            aria-current="page"
            className="h-full rounded-[9px] text-[12.5px] font-semibold flex items-center justify-center whitespace-nowrap bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35 transition-colors touch-press"
          >
            By market
          </Link>
        </nav>
      </div>

      {isBasketball ? (
        <BasketballMarketsView />
      ) : (
        <>
          {sport === 'all' && (
            <div className="rounded-[14px] bg-[var(--surface)] border border-[var(--line)] p-3 flex items-center justify-between gap-2.5">
              <div className="min-w-0 space-y-0.5">
                <div className="text-[12.5px] font-bold text-[var(--text)]">
                  Basketball markets
                </div>
                <p className="text-[11.5px] text-[var(--text-2)] leading-[1.4]">
                  View Moneyline, Spread, Game total, Team total, and 1st half availability.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSport('basketball')}
                className="min-h-[38px] px-3 rounded-[10px] bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[12px] font-semibold text-[var(--accent)] whitespace-nowrap shrink-0"
              >
                Open Basketball
              </button>
            </div>
          )}

      {/* Results screen bar: back, market name, filters, variants */}
      {onResults && (
        <div
          data-testid="markets-results-bar"
          className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-3 space-y-2.5"
        >
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={closeResults}
              aria-label="Back to markets"
              className="w-11 h-11 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] flex items-center justify-center shrink-0 touch-press"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-[18px] font-bold leading-[1.2] text-[var(--text)] truncate">
                {cleanDisplayText(isCorrectScore ? 'Correct score' : activeVariant?.label || 'Market')}
              </h1>
              <p className="text-[11.5px] text-[var(--text-2)] truncate">
                {cleanDisplayText(
                  isCorrectScore
                    ? 'Likeliest scorelines for each game'
                    : `${activeFamily?.label || 'Market'} · ${
                        day === 'today' ? 'Today' : day === 'tomorrow' ? 'Tomorrow' : 'Next 7 days'
                      }`
                )}
              </p>
            </div>
            <button
              type="button"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((v) => !v)}
              className={`min-h-[44px] px-3 rounded-[12px] border text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 touch-press ${
                showFilters
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                  : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span>Filters</span>
            </button>
          </div>
          {!isCorrectScore && activeVariants.length > 1 && (
            <div
              aria-label="Lines and variants"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5"
            >
              {activeVariants.map((variant) => {
                const selected = marketCode === variant.marketCode;
                return (
                  <button
                    key={variant.marketCode}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selectVariantOnResults(variant.marketCode)}
                    className={`min-h-[34px] px-2.5 rounded-[9px] border text-[11.5px] font-semibold whitespace-nowrap shrink-0 touch-press ${
                      selected
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)]'
                    }`}
                  >
                    {cleanDisplayText(variant.shortLabel)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Header */}
      <header className={`space-y-2 pt-1 ${onResults ? 'hidden' : ''}`}>
        <div className="flex items-start justify-between gap-2.5 flex-wrap">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-[24px] sm:text-[26px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em] flex items-center gap-2">
                {isCorrectScore ? (
                  <Grid3X3 className="w-5 h-5 text-[var(--accent)] shrink-0" />
                ) : (
                  <Search className="w-5 h-5 text-[var(--accent)] shrink-0" />
                )}
                <span>{isCorrectScore ? 'Correct score' : 'Market finder'}</span>
              </h1>
              {isCorrectScore ? (
                <span className="px-2.5 py-1 rounded-[9px] border text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35">
                  Most likely scores
                </span>
              ) : viewMode === 'top_picks' ? (
                <span className="px-2.5 py-1 rounded-[9px] border text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35">
                  Top picks today
                </span>
              ) : isSelectedMarketUnvalidated ? (
                <span className="px-2.5 py-1 rounded-[9px] border text-[11px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35">
                  Not validated yet
                </span>
              ) : (
                data?.evidence && (
                  <span
                    className={`px-2.5 py-1 rounded-[9px] border text-[11px] font-semibold ${
                      data.evidence.hasMarketPriceBenchmark
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35'
                        : 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35'
                    }`}
                  >
                    {cleanDisplayText(data.evidence.badge)}
                  </span>
                )
              )}
            </div>
            <p className="text-[12.5px] text-[var(--text-2)] leading-[1.45]">
              {isCorrectScore
                ? 'Model score probability matrix for every upcoming match with expected goals. Regular time 90m scores only.'
                : viewMode === 'top_picks'
                ? 'Best qualifying pick per fixture ranked by lift over league base rate, capped at 30% from one market and 2 per league.'
                : data?.evidence
                ? cleanDisplayText(data.evidence.detail)
                : 'Pick one market and see every upcoming game where stored model evidence qualifies, ranked best first.'}
            </p>
          </div>

          {!isCorrectScore && (
            <Link
              href="/slips"
              className="min-h-[44px] px-3 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]/80 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>
                Slip builder{manualLegCount > 0 ? ` (${manualLegCount})` : ''}
              </span>
            </Link>
          )}
        </div>
      </header>

      {/* View Switch & Search + Filters */}
      <section
        aria-label="Market finder filters"
        className={`bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 space-y-3 ${
          onResults && !showFilters ? 'hidden' : ''
        }`}
      >
        {/* Top Picks Today | By Market | Correct score Mode + Search Box */}
        <div className="flex flex-col md:flex-row gap-2.5">
          <div
            role="tablist"
            aria-label="Market finder mode"
            className="grid grid-cols-3 p-1 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] gap-1 md:w-[370px] shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'top_picks'}
              onClick={() => handleViewModeChange('top_picks')}
              className={`min-h-[38px] px-1.5 sm:px-2 min-w-0 rounded-[9px] text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                viewMode === 'top_picks'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>Top picks</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'by_market'}
              onClick={() => handleViewModeChange('by_market')}
              className={`min-h-[38px] px-1.5 sm:px-2 min-w-0 rounded-[9px] text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                viewMode === 'by_market'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <span>By market</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isCorrectScore}
              onClick={() => {
                handleViewModeChange('correct_score');
                openResults('correct_score');
              }}
              className={`min-h-[38px] px-1.5 sm:px-2 min-w-0 rounded-[9px] text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                isCorrectScore
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <span>Correct score</span>
            </button>
          </div>

          <div className="relative flex-1 min-w-0">
            <label htmlFor="mf-search" className="sr-only">
              Search team or league
            </label>
            <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="mf-search"
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              placeholder="Search team or league..."
              className="w-full min-h-[46px] pl-9 pr-9 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-medium text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setPage(1);
                }}
                className="w-7 h-7 rounded-[7px] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Always-Visible Draw Market Options (Markets only) */}
        <div
          aria-label="Draw market options"
          className="flex items-center gap-1.5 flex-wrap pt-0.5"
        >
          <span className="text-[11px] font-semibold text-[var(--text-2)] mr-1">
            Draw markets:
          </span>
          {(['draw', 'draw_no_bet', 'double_chance'] as const).map((id) => {
            const fam = catalog.find((f) => f.id === id);
            if (!fam) return null;
            const isSelected = viewMode === 'by_market' && familyId === fam.id;
            return (
              <button
                key={fam.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleFamilyChange(fam.id)}
                className={`min-h-[34px] px-2.5 rounded-[9px] border text-[11.5px] font-semibold transition-colors whitespace-nowrap touch-press ${
                  isSelected
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {cleanDisplayText(fam.label)}
              </button>
            );
          })}
          {viewMode === 'by_market' &&
            (familyId === 'draw' || familyId === 'draw_no_bet' || familyId === 'double_chance') &&
            activeVariants.map((variant) => {
              const isVarSelected = marketCode === variant.marketCode;
              return (
                <button
                  key={variant.marketCode}
                  type="button"
                  aria-pressed={isVarSelected}
                  onClick={() => {
                    setMarketCode(variant.marketCode);
                    if (sort === 'lift') setSort('confidence');
                    setPage(1);
                    setShowExcluded(false);
                    openResults('by_market', familyId, variant.marketCode);
                  }}
                  className={`min-h-[30px] px-2 rounded-[8px] border text-[11px] font-medium transition-colors whitespace-nowrap touch-press ${
                    isVarSelected
                      ? 'bg-[var(--medium-soft)] border-[var(--medium)]/50 text-[var(--medium)] font-semibold'
                      : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {cleanDisplayText(variant.shortLabel)}
                </button>
              );
            })}
        </div>

        {/* All Filters Stay Available Below */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            isCorrectScore ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
          } gap-2.5`}
        >
          {/* 1. Market Family (includes Correct score) */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-family"
              className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--text-2)]"
            >
              <span>{isCorrectScore ? 'Market' : 'Market family'}</span>
              {!isCorrectScore && activeFamily?.isValidated === false && (
                <span className="px-1.5 py-0.5 rounded-[6px] bg-[var(--medium-soft)] text-[var(--medium)] text-[10px] font-semibold">
                  Not validated yet
                </span>
              )}
            </label>
            <select
              id="mf-family"
              value={isCorrectScore ? '__correct_score__' : familyId}
              onChange={(e) => handleFamilyChange(e.target.value)}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              {catalog.map((fam) => (
                <option key={fam.id} value={fam.id}>
                  {cleanDisplayText(
                    fam.isValidated === false
                      ? `${fam.label} (Not validated yet)`
                      : fam.label
                  )}
                </option>
              ))}
              <option value="__correct_score__">Correct score</option>
            </select>
          </div>

          {/* 2. Line or Variant (not shown for Correct score) */}
          {!isCorrectScore && (
            <div className="space-y-1 min-w-0">
              <label
                htmlFor="mf-variant"
                className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--text-2)]"
              >
                <span>Line or variant</span>
                {activeVariant?.isValidated === false && (
                  <span className="px-1.5 py-0.5 rounded-[6px] bg-[var(--medium-soft)] text-[var(--medium)] text-[10px] font-semibold">
                    Not validated yet
                  </span>
                )}
              </label>
              <select
                id="mf-variant"
                value={marketCode}
                onChange={(e) => {
                  setViewMode('by_market');
                  setMarketCode(e.target.value);
                  if (sort === 'lift') setSort('confidence');
                  setPage(1);
                  setShowExcluded(false);
                  openResults('by_market', familyId, e.target.value);
                }}
                className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                {activeVariants.map((variant) => (
                  <option key={variant.marketCode} value={variant.marketCode}>
                    {cleanDisplayText(
                      variant.isValidated === false
                        ? `${variant.label} (Not validated yet)`
                        : variant.label
                    )}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 3. Day */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-day"
              className="block text-[11px] font-semibold text-[var(--text-2)]"
            >
              Day
            </label>
            <select
              id="mf-day"
              value={day}
              onChange={(e) => {
                setDay(e.target.value as MarketFinderDay);
                setSelectedDates([]);
                setLeague('ALL');
                setPage(1);
                setShowExcluded(false);
              }}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="today">Today</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="next7">Next 7 days</option>
            </select>
          </div>

          {/* 4. League */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-league"
              className="block text-[11px] font-semibold text-[var(--text-2)]"
            >
              League
            </label>
            <select
              id="mf-league"
              value={league}
              onChange={(e) => {
                setLeague(e.target.value);
                setPage(1);
              }}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="ALL">All leagues</option>
              {activeLeagues.map((lg) => (
                <option key={lg.id} value={lg.id}>
                  {cleanDisplayText(`${lg.name} (${lg.fixtureCount})`)}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Minimum Tier (not shown for Correct score) */}
          {!isCorrectScore && (
            <div className="space-y-1 min-w-0">
              <label
                htmlFor="mf-min-tier"
                className="block text-[11px] font-semibold text-[var(--text-2)]"
              >
                Minimum tier
              </label>
              <select
                id="mf-min-tier"
                value={minTier}
                onChange={(e) => {
                  setMinTier(e.target.value as MarketFinderMinTier);
                  setPage(1);
                }}
                className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="HIGH">High only</option>
                <option value="MEDIUM">Medium and above</option>
                <option value="LOW">Low and above</option>
              </select>
            </div>
          )}

          {/* 6. Sort */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-sort"
              className="block text-[11px] font-semibold text-[var(--text-2)]"
            >
              Sort
            </label>
            {isCorrectScore ? (
              <select
                id="mf-sort"
                value={csSort}
                onChange={(e) => {
                  setCsSort(e.target.value as CorrectScoreSort);
                  setPage(1);
                }}
                className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="kickoff">Earliest kickoff</option>
                <option value="top_score">Most likely top score</option>
              </select>
            ) : (
              <select
                id="mf-sort"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as MarketFinderSort);
                  setPage(1);
                }}
                className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="lift">Lift over base rate</option>
                <option value="confidence">Confidence and checks</option>
                <option value="probability">Highest probability</option>
                <option value="kickoff">Earliest kickoff</option>
              </select>
            )}
          </div>
        </div>
      </section>

      {hideResults && (
        <div
          data-testid="markets-pick-hint"
          className="rounded-[18px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-5 text-center space-y-3"
        >
          <p className="text-[12.5px] text-[var(--text-2)] max-w-md mx-auto leading-[1.5]">
            Pick a market above and its games open on their own screen.
          </p>
          <button
            type="button"
            onClick={() =>
              isCorrectScore
                ? openResults('correct_score')
                : openResults('by_market', familyId, marketCode)
            }
            className="min-h-[46px] px-5 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold touch-press"
          >
            {cleanDisplayText(
              isCorrectScore
                ? 'Show Correct score games'
                : `Show games for ${activeVariant?.shortLabel || 'this market'}`
            )}
          </button>
        </div>
      )}

      {/* Pro Plan Required Lock */}
      {planLocked && (
        <div
          data-testid="markets-pro-lock"
          className="rounded-[18px] p-4 sm:p-5 bg-[var(--surface)] border border-[var(--accent)]/40 space-y-3"
        >
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
                Pro plan required
              </h2>
              <p className="text-[12.5px] text-[var(--text-2)] leading-[1.5]">
                Market Finder (including draw, correct score, and any team 2+ markets) is available on Pro and Premium plans.
              </p>
              <button
                type="button"
                onClick={() => setUpgradeSheetOpen(true)}
                className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center gap-2 touch-press"
              >
                <span>Upgrade to Pro</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {!hideResults && (
        <>
      {/* Error State */}
      {activeError && !planLocked && (
        <div className="rounded-[16px] p-3.5 bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[12.5px] text-[var(--text)] flex items-center justify-between gap-2">
          <span>{activeError}</span>
          <button
            type="button"
            onClick={isCorrectScore ? fetchCorrectScore : fetchMarketFinder}
            className="min-h-[38px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] font-semibold text-[var(--accent)] shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Correct Score View */}
      {isCorrectScore ? (
        <>
          {/* Correct score Scorecard (Information only; does not gate anything) */}
          {csData && (
            <section
              aria-label="Correct score scorecard"
              className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="space-y-0.5">
                  <h2 className="text-[13px] font-bold text-[var(--text)]">
                    Correct score scorecard
                  </h2>
                  <div className="text-[11.5px] text-[var(--text-2)]">
                    {cleanDisplayText(csData.scorecard.settlementBasis)}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-[8px] bg-[var(--surface-2)] border border-[var(--line)] text-[11.5px] font-semibold text-[var(--text-2)] tabular-nums">
                  Settled matches: {csData.scorecard.settledCount}
                </span>
              </div>

              {!csData.scorecard.hasSufficientSample ? (
                <div className="rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[12.5px] font-semibold text-[var(--text)]">
                    Collecting results
                  </span>
                  <span className="text-[12px] text-[var(--text-2)] tabular-nums">
                    {csData.scorecard.settledCount} of {csData.scorecard.minSampleRequired} settled matches
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] p-2.5 space-y-0.5">
                    <div className="text-[11px] text-[var(--text-3)]">
                      Top 1 exact score hit rate
                    </div>
                    <div className="text-[15px] font-bold text-[var(--accent)] tabular-nums">
                      {((csData.scorecard.top1Rate ?? 0) * 100).toFixed(1)}%
                    </div>
                    {csData.scorecard.top1Ci95 && (
                      <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                        95% CI {(csData.scorecard.top1Ci95[0] * 100).toFixed(1)}% to{' '}
                        {(csData.scorecard.top1Ci95[1] * 100).toFixed(1)}% ({csData.scorecard.top1Hits} of{' '}
                        {csData.scorecard.settledCount})
                      </div>
                    )}
                  </div>

                  <div className="rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] p-2.5 space-y-0.5">
                    <div className="text-[11px] text-[var(--text-3)]">
                      Top 3 scores hit rate
                    </div>
                    <div className="text-[15px] font-bold text-[var(--text)] tabular-nums">
                      {((csData.scorecard.top3Rate ?? 0) * 100).toFixed(1)}%
                    </div>
                    {csData.scorecard.top3Ci95 && (
                      <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                        95% CI {(csData.scorecard.top3Ci95[0] * 100).toFixed(1)}% to{' '}
                        {(csData.scorecard.top3Ci95[1] * 100).toFixed(1)}% ({csData.scorecard.top3Hits} of{' '}
                        {csData.scorecard.settledCount})
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {csData && (
            <div className="rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[12.5px] font-semibold text-[var(--text)] tabular-nums">
                {cleanDisplayText(csData.summaryLine)}
              </span>
              <span className="text-[11.5px] text-[var(--text-2)]">
                Most likely scores · Local kickoff time
              </span>
            </div>
          )}

          <section aria-label="Correct score matches" className="space-y-3 pb-6">
            {csLoading && !csData ? (
              <LogoLoader
                size={56}
                noun="Correct score"
                subtitle="Computing joint score matrices for upcoming matches."
                onRetry={fetchCorrectScore}
              />
            ) : (
              <div className="space-y-3">
                {csLoading && <InlineUpdatingLoader label="Updating score matrices..." />}
                <div
                  className={`space-y-3 ${
                    csLoading
                      ? 'opacity-50 pointer-events-none transition-opacity duration-150'
                      : 'transition-opacity duration-150'
                  }`}
                  aria-busy={csLoading || undefined}
                >
                  {csRows.length === 0 ? (
                    <div className="rounded-[18px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center space-y-3">
                      <div className="w-10 h-10 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] mx-auto flex items-center justify-center text-[var(--text-2)]">
                        <Grid3X3 className="w-5 h-5" />
                      </div>
                      <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
                        No matches with score matrices
                      </h2>
                      <p className="text-[12.5px] text-[var(--text-2)] max-w-md mx-auto leading-[1.5]">
                        {cleanDisplayText(
                          qLower
                            ? `No matches match "${searchInput.trim()}". Try clearing your search or switching day.`
                            : csData?.emptyMessage ||
                                'No upcoming matches with a score matrix in this window.'
                        )}
                      </p>
                      <div className="pt-1 flex items-center justify-center">
                        <button
                          type="button"
                          onClick={handleRelaxFilters}
                          className="min-h-[44px] px-4 rounded-[11px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold inline-flex items-center gap-1.5 touch-press"
                        >
                          <RotateCcw className="w-4 h-4 shrink-0" />
                          <span>Reset filters</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    csRows.map((row) => {
                      const kickoffLabel = formatLocalKickoffDisplay(row.kickoffTime);
                      const homeClean = cleanDisplayText(row.homeTeamName);
                      const awayClean = cleanDisplayText(row.awayTeamName);

                      return (
                        <button
                          key={row.fixtureId}
                          type="button"
                          onClick={() => setSelectedCsMatch(row)}
                          className="w-full text-left rounded-[18px] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)]/50 p-3.5 sm:p-4 space-y-3 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0 text-[11.5px] text-[var(--text-2)]">
                              <span className="font-semibold text-[var(--text)] truncate">
                                {cleanDisplayText(row.competitionName)}
                              </span>
                              <span aria-hidden="true">&middot;</span>
                              <span className="tabular-nums whitespace-nowrap">
                                {kickoffLabel}
                              </span>
                            </div>

                            <span className="text-[11px] font-medium text-[var(--text-3)] inline-flex items-center gap-1 shrink-0">
                              <span>Score breakdown</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </span>
                          </div>

                          <div className="space-y-1.5 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <TeamCrest
                                crestUrl={row.homeCrestUrl}
                                teamName={homeClean}
                                teamAbbr={row.homeTeamAbbr}
                                canonicalTeamId={row.homeTeamId}
                                size={24}
                              />
                              <span className="text-[14px] font-bold text-[var(--text)] truncate">
                                {homeClean}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 min-w-0">
                              <TeamCrest
                                crestUrl={row.awayCrestUrl}
                                teamName={awayClean}
                                teamAbbr={row.awayTeamAbbr}
                                canonicalTeamId={row.awayTeamId}
                                size={24}
                              />
                              <span className="text-[14px] font-bold text-[var(--text)] truncate">
                                {awayClean}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-[var(--text-3)]">
                              Most likely scores
                            </div>
                            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                              {row.top3.map((score, idx) => {
                                const isTop = idx === 0;
                                return (
                                  <div
                                    key={score.key}
                                    className={`px-2 sm:px-3 py-2 rounded-[11px] border flex items-baseline justify-between gap-1 min-w-0 ${
                                      isTop
                                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/45 text-[var(--accent)]'
                                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)]'
                                    }`}
                                  >
                                    <span className="text-[13px] sm:text-[13.5px] font-bold tabular-nums truncate">
                                      {score.label}
                                    </span>
                                    <span
                                      className={`text-[11.5px] sm:text-[12px] font-semibold tabular-nums shrink-0 ${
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
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {!csLoading && csData && csPagination.totalPages > 1 && (
              <nav
                aria-label="Correct score pagination"
                className="rounded-[14px] bg-[var(--surface)] border border-[var(--line)] p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <button
                  type="button"
                  disabled={csPagination.page <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span>Previous</span>
                </button>

                <span className="text-[12px] font-semibold text-[var(--text-2)] tabular-nums">
                  Page {csPagination.page} of {csPagination.totalPages} ({csPagination.totalRows} matches)
                </span>

                <button
                  type="button"
                  disabled={csPagination.page >= csPagination.totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(csPagination.totalPages, p + 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              </nav>
            )}
          </section>

          <CorrectScoreDetailModal
            row={selectedCsMatch}
            kickoffLabel={
              selectedCsMatch ? formatLocalKickoffDisplay(selectedCsMatch.kickoffTime) : ''
            }
            onClose={() => setSelectedCsMatch(null)}
          />
        </>
      ) : (
        <>
          {/* Summary & Excluded Toggle */}
          {data && (
        <div className={`space-y-2.5 ${isLoading ? 'opacity-50 pointer-events-none transition-opacity' : ''}`}>
          <div className="rounded-[14px] bg-[var(--surface)] border border-[var(--line)] px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[12.5px] font-semibold text-[var(--text)] tabular-nums">
              {cleanDisplayText(data.summaryLine)}
            </span>

            {excluded.length > 0 && (
              <button
                type="button"
                aria-expanded={showExcluded}
                onClick={() => setShowExcluded((prev) => !prev)}
                className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--bg)] inline-flex items-center gap-1.5 shrink-0"
              >
                <span>Show excluded ({excluded.length})</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${
                    showExcluded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </div>

          {data.dataFreshness?.isBehind && data.dataFreshness.staleMessage && (
            <div className="rounded-[14px] p-3 bg-[var(--medium-soft)] border border-[var(--line)] flex items-start gap-2 text-[12px] text-[var(--text)]">
              <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
              <span className="leading-[1.45]">
                {cleanDisplayText(data.dataFreshness.staleMessage)}
              </span>
            </div>
          )}

          {showExcluded && excluded.length > 0 && (
            <div
              aria-label="Excluded fixtures"
              className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-3 space-y-2.5 max-h-96 overflow-y-auto"
            >
              <div className="text-[11.5px] font-bold text-[var(--text-2)]">
                Why fixtures were left out
              </div>
              {data.exclusionCounts && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] tabular-nums">
                  {([
                    ['no_prediction_row', 'No prediction row'],
                    ['no_team_history', 'No team history'],
                    ['stale_data', 'Stale data'],
                    ['no_price', 'No price'],
                    ['below_tier', 'Below tier'],
                    ['evidence_gate', 'Evidence gate'],
                    ['model_error', 'Model error'],
                  ] as const).map(([code, label]) => {
                    const count = data.exclusionCounts?.[code] ?? 0;
                    return (
                      <div
                        key={code}
                        className={`rounded-[8px] border px-2 py-1 flex items-center justify-between gap-1 ${
                          count > 0
                            ? 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)]'
                            : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text-3)]'
                        }`}
                      >
                        <span className="truncate">{label}</span>
                        <span className="font-bold shrink-0">{count}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="space-y-1.5">
                {excluded.map((item) => (
                  <div
                    key={item.fixtureId}
                    className="rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--text)]">
                      <span className="truncate">
                        {cleanDisplayText(`${item.homeTeamName} vs ${item.awayTeamName}`)}
                      </span>
                      <span className="text-[10.5px] text-[var(--text-3)] shrink-0">
                        {cleanDisplayText(item.competitionName)}
                      </span>
                    </div>
                    <div className="flex items-start gap-2 text-[11.5px] text-[var(--text-2)] leading-[1.4]">
                      {item.reasonCode && (
                        <span className="px-1.5 py-0.5 rounded-[6px] bg-[var(--bg)] border border-[var(--line)] font-mono text-[10px] text-[var(--text-2)] shrink-0">
                          {item.reasonCode}
                        </span>
                      )}
                      <span>{cleanDisplayText(item.reason)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {agreementStats?.showStats &&
            agreementStats.agree.hitRatePct !== null &&
            agreementStats.disagree.hitRatePct !== null && (
              <div
                aria-label="Bookmaker agreement historical reliability"
                className="rounded-[14px] p-3 bg-[var(--surface)] border border-[var(--line)] space-y-1 text-[12px]"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-[var(--text)]">
                    Bookmaker agreement settled history
                  </span>
                  <span className="text-[var(--text-2)] tabular-nums">
                    Market agrees: {agreementStats.agree.hitRatePct.toFixed(1)}% ({agreementStats.agree.sampleSize} picks)
                    {' · '}
                    Market disagrees: {agreementStats.disagree.hitRatePct.toFixed(1)}% ({agreementStats.disagree.sampleSize} picks)
                  </span>
                </div>
                {agreementStats.explainerSupported && agreementStats.explainerText && (
                  <p className="text-[11.5px] text-[var(--text-2)]">
                    {cleanDisplayText(agreementStats.explainerText)}
                  </p>
                )}
              </div>
            )}

          {data.sameMarketRepetitionNote && (
            <div className="rounded-[14px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/35 flex items-start gap-2 text-[12px] text-[var(--text)]">
              <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
              <span className="leading-[1.45]">
                {cleanDisplayText(data.sameMarketRepetitionNote)}
              </span>
            </div>
          )}

          {data.counts.hiddenByTierCap > 0 && (
            <div
              data-testid="free-plan-banner"
              className="rounded-[14px] p-3 bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 flex-wrap text-[12px]"
            >
              <span className="text-[var(--text-2)] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <span>
                  Free plan: showing{' '}
                  <strong className="text-[var(--text)] tabular-nums">
                    {data.counts.freeVisibleLimit ?? Math.max(0, (data.counts.freeTotalGames ?? data.counts.qualifyingTotal) - data.counts.hiddenByTierCap)}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-[var(--text)] tabular-nums">
                    {data.counts.freeTotalGames ?? data.counts.qualifyingTotal}
                  </strong>{' '}
                  predictions today.
                </span>
              </span>
              <Link
                href="/pricing"
                className="min-h-[38px] px-3 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold inline-flex items-center shrink-0"
              >
                Upgrade to unlock
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Results List */}
      <section aria-label="Qualifying games" className="space-y-3 pb-6">
        {isLoading ? (
          <LogoLoader
            size={56}
            noun="Markets"
            subtitle="Finding qualifying games for each market."
            onRetry={fetchMarketFinder}
          />
        ) : planLocked ? null : rows.length === 0 && isSelectedMarketUnvalidated ? (
          <div
            data-testid="market-not-validated-card"
            className="rounded-[18px] border border-[var(--medium)]/40 bg-[var(--surface)] p-6 text-center space-y-3"
          >
            <div className="w-10 h-10 rounded-[12px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 mx-auto flex items-center justify-center text-[var(--medium)]">
              <Info className="w-5 h-5" />
            </div>
            <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
              Not validated yet
            </h2>
            <p className="text-[12.5px] text-[var(--text-2)] max-w-md mx-auto leading-[1.5]">
              This market hasn&apos;t passed our accuracy test yet, so we don&apos;t publish picks for it.
            </p>
            {jumpSuggestions.length > 0 && (
              <div className="pt-1 space-y-2">
                <div className="text-[11px] font-semibold text-[var(--text-2)]">
                  Best validated markets for these fixtures
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {jumpSuggestions.map((s) => (
                    <button
                      key={`${s.familyId}:${s.marketCode}`}
                      type="button"
                      onClick={() => handleJumpToValidatedMarket(s.familyId, s.marketCode)}
                      className="min-h-[44px] px-3.5 rounded-[11px] bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[12.5px] font-semibold hover:opacity-90 inline-flex items-center gap-1.5 touch-press"
                    >
                      <span>{cleanDisplayText(s.label)}</span>
                      {s.qualifyingCount > 0 && (
                        <span className="text-[11px] opacity-80 tabular-nums">
                          ({s.qualifyingCount})
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] mx-auto flex items-center justify-center text-[var(--text-2)]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
              No qualifying games
            </h2>
            <p className="text-[12.5px] text-[var(--text-2)] max-w-md mx-auto leading-[1.5]">
              {cleanDisplayText(
                qLower
                  ? `No qualifying picks match "${searchInput.trim()}". Try clearing your search or relaxing filters.`
                  : data?.emptyMessage ||
                      'No game qualifies right now. The model abstains when evidence is weak.'
              )}
            </p>
            {excludedReasonGroups.length > 0 && (
              <div
                data-testid="empty-why-panel"
                className="text-left rounded-[14px] bg-[var(--surface-2)] border border-[var(--line)] p-3 space-y-2 max-w-md mx-auto"
              >
                <div className="text-[11.5px] font-bold text-[var(--text)]">
                  Why these games did not qualify
                </div>
                <ul className="space-y-2">
                  {excludedReasonGroups.map((g) => (
                    <li key={g.reason} className="space-y-0.5">
                      <div className="flex items-start justify-between gap-2 text-[12px] text-[var(--text)] leading-[1.4]">
                        <span>{cleanDisplayText(g.reason)}</span>
                        <span className="font-bold tabular-nums shrink-0">
                          {g.count} {g.count === 1 ? 'game' : 'games'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-2)] leading-[1.4]">
                        {cleanDisplayText(g.examples.join(', '))}
                        {g.count > g.examples.length ? ` and ${g.count - g.examples.length} more` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="pt-1 flex items-center justify-center gap-2 flex-wrap">
              {minTier !== 'LOW' && (
                <button
                  type="button"
                  onClick={() => {
                    setMinTier('LOW');
                    setPage(1);
                  }}
                  className="min-h-[44px] px-4 rounded-[11px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold touch-press"
                >
                  Show Low tier games too
                </button>
              )}
              <button
                type="button"
                onClick={handleRelaxFilters}
                className="min-h-[44px] px-4 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] text-[12.5px] font-bold inline-flex items-center gap-1.5 touch-press"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Relax filters</span>
              </button>
            </div>
          </div>
        ) : (
          rows.map((row) => {
            if (row.predictionLocked) {
              return (
                <article
                  key={`${row.fixtureId}_locked`}
                  data-testid="locked-market-row"
                  className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-2)]">
                    <span className="font-semibold text-[var(--text)] truncate">
                      {cleanDisplayText(row.competitionName)}
                    </span>
                    <span className="tabular-nums whitespace-nowrap">
                      {formatKickoffDisplay(row.kickoffTime)}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        crestUrl={row.homeCrestUrl}
                        teamName={row.homeTeamName}
                        teamAbbr={row.homeTeamAbbr}
                        canonicalTeamId={row.homeTeamId}
                        size={24}
                      />
                      <span className="text-[14px] font-bold text-[var(--text)] truncate">
                        {cleanDisplayText(row.homeTeamName)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        crestUrl={row.awayCrestUrl}
                        teamName={row.awayTeamName}
                        teamAbbr={row.awayTeamAbbr}
                        canonicalTeamId={row.awayTeamId}
                        size={24}
                      />
                      <span className="text-[14px] font-bold text-[var(--text)] truncate">
                        {cleanDisplayText(row.awayTeamName)}
                      </span>
                    </div>
                  </div>
                  <div className="relative rounded-[12px] bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] p-3.5 space-y-2.5 overflow-hidden">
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
                        <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                        <span className="text-[12.5px] font-semibold text-[var(--text)]">
                          {row.lockedLabel || 'Upgrade to unlock'}
                        </span>
                      </div>
                      <Link
                        href="/pricing"
                        className="min-h-[38px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold inline-flex items-center shrink-0 hover:opacity-95"
                      >
                        Upgrade to unlock
                      </Link>
                    </div>
                  </div>
                </article>
              );
            }

            const marketCode = row.marketCode || '';
            const tierMeta = tierBadgeStyle(row.tier || 'MEDIUM');
            const isSaved = savedFixtureIds.has(row.fixtureId);
            const slipKey = `${row.fixtureId}::${marketCode}`;
            const isAdded = addedSlipKeys.has(slipKey);
            const scorecardOpen = Boolean(expandedScorecards[row.fixtureId]);

            return (
              <article
                key={`${row.fixtureId}_${marketCode}`}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.closest('button, a')) return;
                  router.push(`/matches/${row.fixtureId}`);
                }}
                className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)]/50 p-3.5 sm:p-4 space-y-3 transition-colors cursor-pointer"
              >
                {/* Top Meta Bar */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0 text-[11.5px] text-[var(--text-2)]">
                    <span className="font-semibold text-[var(--text)] truncate">
                      {cleanDisplayText(row.competitionName)}
                    </span>
                    <span aria-hidden="true">&middot;</span>
                    <span className="tabular-nums whitespace-nowrap">
                      {formatKickoffDisplay(row.kickoffTime)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    {row.marketAgreementLabel && (
                      <span
                        className={`px-2 py-0.5 rounded-[8px] border text-[11px] font-semibold ${
                          row.marketAgreement === 'agrees'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35'
                            : 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35'
                        }`}
                      >
                        {cleanDisplayText(row.marketAgreementLabel)}
                      </span>
                    )}
                    {row.checksPassed !== null && (
                      <span className="px-2 py-0.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--line)] text-[11px] font-semibold text-[var(--text-2)] tabular-nums">
                        {row.checksPassed} of {row.totalChecks} checks
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-[8px] border text-[11px] font-bold ${tierMeta.classes}`}
                    >
                      {tierMeta.label}
                    </span>
                  </div>
                </div>

                {/* Teams + Crests */}
                <Link
                  href={`/matches/${row.fixtureId}`}
                  className="flex items-center justify-between gap-2 group"
                >
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        crestUrl={row.homeCrestUrl}
                        teamName={row.homeTeamName}
                        teamAbbr={row.homeTeamAbbr}
                        canonicalTeamId={row.homeTeamId}
                        size={24}
                      />
                      <span className="text-[14px] font-bold text-[var(--text)] group-hover:text-[var(--accent)] truncate">
                        {cleanDisplayText(row.homeTeamName)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <TeamCrest
                        crestUrl={row.awayCrestUrl}
                        teamName={row.awayTeamName}
                        teamAbbr={row.awayTeamAbbr}
                        canonicalTeamId={row.awayTeamId}
                        size={24}
                      />
                      <span className="text-[14px] font-bold text-[var(--text)] group-hover:text-[var(--accent)] truncate">
                        {cleanDisplayText(row.awayTeamName)}
                      </span>
                    </div>
                  </div>

                  <ChevronRight className="w-4 h-4 text-[var(--text-3)] group-hover:text-[var(--accent)] shrink-0" />
                </Link>

                {/* Plain Pick, Probability + Interval, Price */}
                <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="text-[13.5px] font-bold text-[var(--text)]">
                        {cleanDisplayText(row.selectionPlain || '')}
                      </span>
                      {row.isExperimental && (
                        <span className="px-2 py-0.5 rounded-[7px] bg-[var(--medium-soft)] border border-[var(--medium)]/35 text-[10.5px] font-semibold text-[var(--medium)]">
                          {cleanDisplayText(row.experimentalLabel || 'Experimental')}
                        </span>
                      )}
                      {viewMode === 'top_picks' && (
                        <span className="px-2 py-0.5 rounded-[7px] bg-[var(--surface)] border border-[var(--line)] text-[10.5px] font-semibold text-[var(--text-2)]">
                          {cleanDisplayText(row.marketName || '')}
                        </span>
                      )}
                    </div>
                    <span className="text-[13px] font-bold text-[var(--accent)] tabular-nums">
                      {((row.calibratedProbability ?? 0) * 100).toFixed(1)}%{' '}
                      <span className="text-[11px] font-medium text-[var(--text-2)]">
                        ({Math.round((row.uncertaintyLow ?? 0) * 100)}% to{' '}
                        {Math.round((row.uncertaintyHigh ?? 0) * 100)}%)
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px]">
                    {row.priceStatus === 'priced' && row.primaryPrice ? (
                      <span className="font-semibold text-[var(--text)] tabular-nums">
                        @{row.primaryPrice.decimalOdds.toFixed(2)} &middot;{' '}
                        {cleanDisplayText(row.primaryPrice.bookmaker)} &middot;{' '}
                        {cleanDisplayText(row.primaryPrice.ageLabel)}
                      </span>
                    ) : row.priceStatus === 'tier_locked' ? (
                      <span className="text-[var(--medium)] font-medium inline-flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Premium plan shows live bookmaker prices</span>
                      </span>
                    ) : (
                      <span className="text-[var(--text-2)] font-medium">
                        probability only, no market price
                      </span>
                    )}

                    {row.bestOdds && row.bestOdds.length > 1 && (
                      <span className="text-[11px] text-[var(--text-2)] tabular-nums">
                        Best across {row.bestOdds.length} books:{' '}
                        {row.bestOdds[0].decimalOdds.toFixed(2)}
                      </span>
                    )}
                  </div>

                  {/* Best odds breakdown for Premium/Admin */}
                  {row.bestOdds && row.bestOdds.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {row.bestOdds.slice(0, 3).map((q) => (
                        <span
                          key={`${row.fixtureId}_${q.bookmaker}`}
                          className="px-2 py-0.5 rounded-[7px] bg-[var(--surface)] border border-[var(--line)] text-[10.5px] font-medium text-[var(--text-2)] tabular-nums"
                        >
                          {cleanDisplayText(q.bookmaker)} {q.decimalOdds.toFixed(2)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {row.supportingStats && (
                  <CardsEvidenceRow stats={row.supportingStats} surfaceTone="base" />
                )}

                {/* Short why line (Basic and above) */}
                {row.oneLineWhy ? (
                  <p className="text-[12px] text-[var(--text-2)] leading-[1.45]">
                    {cleanDisplayText(row.oneLineWhy)}
                  </p>
                ) : (
                  <p className="text-[11.5px] text-[var(--text-3)]">
                    Upgrade to Basic for the model reasoning summary and Pro for scorecard checks.
                  </p>
                )}

                {/* Pro+ Scorecard and Alternatives */}
                {row.scorecardChecks && row.scorecardChecks.length > 0 && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={(e) => handleToggleScorecard(e, row.fixtureId)}
                      aria-expanded={scorecardOpen}
                      className="min-h-[38px] px-2.5 rounded-[9px] bg-[var(--surface-2)] border border-[var(--line)] text-[11.5px] font-semibold text-[var(--text)] inline-flex items-center gap-1.5"
                    >
                      <span>
                        Scorecard details ({row.checksPassed} of {row.totalChecks})
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          scorecardOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {scorecardOpen && (
                      <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-2.5 space-y-1.5">
                        {row.scorecardChecks.map((chk) => (
                          <div
                            key={chk.id}
                            className="flex items-start justify-between gap-2 text-[11.5px]"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--text)]">
                                {cleanDisplayText(chk.label)}
                              </div>
                              <div className="text-[var(--text-2)] text-[11px]">
                                {cleanDisplayText(chk.reason)}
                              </div>
                            </div>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                chk.passed
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'bg-[var(--surface)] text-[var(--text-3)]'
                              }`}
                            >
                              {chk.passed ? 'Pass' : 'Skip'}
                            </span>
                          </div>
                        ))}

                        {row.alternatives && row.alternatives.length > 0 && (
                          <div className="pt-1.5 border-t border-[var(--line)] space-y-1">
                            <div className="text-[11px] font-bold text-[var(--text-2)]">
                              Other recommended markets on this game
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {row.alternatives.map((alt) => (
                                <span
                                  key={alt.marketCode}
                                  className="px-2 py-0.5 rounded-[7px] bg-[var(--surface)] border border-[var(--line)] text-[11px] text-[var(--text)] tabular-nums"
                                >
                                  {cleanDisplayText(alt.selection)} ·{' '}
                                  {(alt.probability * 100).toFixed(0)}%
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                  <button
                    type="button"
                    onClick={(e) => handleToggleSave(e, row.fixtureId)}
                    className={`min-h-[44px] px-3.5 rounded-[11px] border text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 touch-press ${
                      isSaved
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
                    }`}
                  >
                    <Bookmark
                      className="w-4 h-4 shrink-0"
                      fill={isSaved ? 'currentColor' : 'none'}
                    />
                    <span>{isSaved ? 'Saved' : 'Save'}</span>
                  </button>

                  {row.isExperimental &&
                  (marketCode.startsWith('SHOTS_') ||
                    marketCode.startsWith('SOT_') ||
                    marketCode.startsWith('TEAM_SOT_')) ? (
                    <button
                      type="button"
                      disabled
                      className="flex-1 min-h-[44px] px-3.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text-2)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-not-allowed opacity-80"
                    >
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>Market finder only (awaiting 40 picks)</span>
                    </button>
                  ) : marketCode === '1X2_DRAW' ||
                    marketCode === '2H_RESULT_DRAW' ||
                    marketCode === 'CORNERS_1X2_DRAW' ||
                    marketCode.startsWith('DNB_') ||
                    marketCode.startsWith('CORRECT_SCORE') ? (
                    <button
                      type="button"
                      disabled
                      className="flex-1 min-h-[44px] px-3.5 rounded-[11px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text-2)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-not-allowed opacity-80"
                    >
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>Markets only</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => handleAddToSlip(e, row)}
                      className={`flex-1 min-h-[44px] px-3.5 rounded-[11px] border text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 touch-press whitespace-nowrap ${
                        isAdded
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                          : 'bg-[var(--accent-fill)] border-transparent text-[var(--accent-ink)] hover:opacity-95'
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
                  )}

                  {isAdded && (
                    <Link
                      href="/slips"
                      onClick={(e) => e.stopPropagation()}
                      className="min-h-[44px] px-3 rounded-[11px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text)] inline-flex items-center justify-center whitespace-nowrap"
                    >
                      Open slip
                    </Link>
                  )}
                </div>
              </article>
            );
          })
        )}

        {/* Pagination Controls (20 rows per page) */}
        {!isLoading && data && pagination.totalPages > 1 && (
          <nav
            aria-label="Market finder pagination"
            className="rounded-[14px] bg-[var(--surface)] border border-[var(--line)] p-3 flex items-center justify-between gap-2"
          >
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => {
                setPage((p) => Math.max(1, p - 1));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
              <span>Previous</span>
            </button>

            <span className="text-[12px] font-semibold text-[var(--text-2)] tabular-nums">
              Page {pagination.page} of {pagination.totalPages} ({pagination.totalRows} picks)
            </span>

            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => {
                setPage((p) => Math.min(pagination.totalPages, p + 1));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12.5px] font-semibold text-[var(--text)] disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </nav>
        )}
      </section>
        </>
      )}
        </>
      )}

      <ChangePlanSheet
        open={upgradeSheetOpen}
        onClose={() => setUpgradeSheetOpen(false)}
        initialFocusPlan="pro"
        onPlanUpdated={() => {
          clientCacheRef.current.clear();
          void fetchMarketFinder();
        }}
      />
        </>
      )}
    </div>
  );
}
