'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Info,
  Layers,
  Lock,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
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
} from '@/lib/markets/marketFinderService';
import {
  addManualSlipLeg,
  getStoredManualSlipLegs,
  getStoredSavedFixtures,
  toggleStoredSavedFixture,
} from '@/lib/storage/userStorage';

const CLIENT_CACHE_TTL_MS = 120_000;

function formatKickoffDisplay(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Scheduled';
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const isTomorrow =
    d.getUTCFullYear() === tomorrow.getUTCFullYear() &&
    d.getUTCMonth() === tomorrow.getUTCMonth() &&
    d.getUTCDate() === tomorrow.getUTCDate();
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

function tierBadgeStyle(tier: 'HIGH' | 'MEDIUM' | 'LOW'): {
  label: string;
  classes: string;
} {
  if (tier === 'HIGH') {
    return {
      label: 'High',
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
  const fallbackCatalog = useMemo(() => getMarketFinderCatalog(), []);

  const [familyId, setFamilyId] = useState<string>('goals');
  const [marketCode, setMarketCode] = useState<string>('TOTAL_GOALS_O15');
  const [day, setDay] = useState<MarketFinderDay>('today');
  const [league, setLeague] = useState<string>('ALL');
  const [minTier, setMinTier] = useState<MarketFinderMinTier>('MEDIUM');
  const [sort, setSort] = useState<MarketFinderSort>('confidence');

  const [data, setData] = useState<MarketFinderResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState<boolean>(false);
  const [expandedScorecards, setExpandedScorecards] = useState<Record<string, boolean>>({});
  const [savedFixtureIds, setSavedFixtureIds] = useState<Set<string>>(new Set());
  const [addedSlipKeys, setAddedSlipKeys] = useState<Set<string>>(new Set());

  const clientCacheRef = useRef<
    Map<string, { data: MarketFinderResponse; expiresAt: number }>
  >(new Map());

  useEffect(() => {
    setSavedFixtureIds(new Set(getStoredSavedFixtures()));
    const legs = getStoredManualSlipLegs();
    setAddedSlipKeys(new Set(legs.map((l) => `${l.matchId}::${l.marketCode}`)));

    if (typeof window !== 'undefined') {
      const requestedFamily = new URLSearchParams(window.location.search).get('family');
      if (requestedFamily) {
        const matched = fallbackCatalog.find((f) => f.id === requestedFamily);
        if (matched) {
          setFamilyId(matched.id);
          setMarketCode(
            matched.defaultMarketCode || matched.variants[0]?.marketCode || 'TOTAL_GOALS_O15'
          );
        }
      }
    }
  }, [fallbackCatalog]);

  const catalog: MarketFinderFamily[] = data?.catalog || fallbackCatalog;

  const activeFamily = useMemo(() => {
    return (
      catalog.find((f) => f.id === familyId) ||
      catalog[0] ||
      fallbackCatalog[0]
    );
  }, [catalog, fallbackCatalog, familyId]);

  const activeVariants = activeFamily?.variants || [];

  const handleFamilyChange = (nextFamilyId: string) => {
    const nextFamily =
      catalog.find((f) => f.id === nextFamilyId) || fallbackCatalog[0];
    setFamilyId(nextFamily.id);
    setMarketCode(nextFamily.defaultMarketCode || nextFamily.variants[0]?.marketCode || 'TOTAL_GOALS_O15');
    setShowExcluded(false);
  };

  const fetchMarketFinder = useCallback(async () => {
    const qs = new URLSearchParams({
      family: familyId,
      market: marketCode,
      day,
      league,
      minTier,
      sort,
    });
    const cacheKey = qs.toString();
    const cached = clientCacheRef.current.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      setData(cached.data);
      setIsLoading(false);
      setErrorMessage(null);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await cachedFetchJson<MarketFinderResponse | { error?: string }>(
        `/api/v1/markets?${cacheKey}`,
        { ttlMs: CLIENT_CACHE_TTL_MS }
      );
      if (!res.ok || !res.data || 'error' in res.data) {
        setErrorMessage(
          cleanDisplayText((res.data as any)?.error || 'Could not load market finder results.')
        );
        setIsLoading(false);
        return;
      }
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
  }, [familyId, marketCode, day, league, minTier, sort]);

  useEffect(() => {
    fetchMarketFinder();
  }, [fetchMarketFinder]);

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

  const manualLegCount = addedSlipKeys.size;
  const rows = data?.rows || [];
  const excluded = data?.excluded || [];

  return (
    <div className="space-y-4 py-1 max-w-4xl mx-auto">
      {/* Sticky 44px Segmented Switch: Fixtures | By market */}
      <div
        className="sticky z-30 -mx-1 px-1 py-1 bg-[var(--bg)]/95 backdrop-blur-sm"
        style={{ top: 'var(--app-header-offset, calc(56px + env(safe-area-inset-top, 0px)))' }}
      >
        <nav
          aria-label="Fixtures or market view switch"
          data-testid="markets-fixtures-switch"
          className="grid grid-cols-2 h-[44px] min-h-[44px] p-1 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] gap-1"
        >
          <Link
            href="/fixtures"
            className="h-full rounded-[9px] text-[12.5px] font-semibold flex items-center justify-center whitespace-nowrap text-[var(--text-2)] hover:text-[var(--text)] transition-colors touch-press"
          >
            Fixtures
          </Link>
          <Link
            href="/markets"
            aria-current="page"
            className="h-full rounded-[9px] text-[12.5px] font-semibold flex items-center justify-center whitespace-nowrap bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35 transition-colors touch-press"
          >
            By market
          </Link>
        </nav>
      </div>

      {/* Header */}
      <header className="space-y-2 pt-1">
        <div className="flex items-start justify-between gap-2.5 flex-wrap">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-[24px] sm:text-[26px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em] flex items-center gap-2">
                <Search className="w-5 h-5 text-[var(--accent)] shrink-0" />
                <span>Market finder</span>
              </h1>
              {data?.evidence && (
                <span
                  className={`px-2.5 py-1 rounded-[9px] border text-[11px] font-semibold ${
                    data.evidence.hasMarketPriceBenchmark
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/35'
                      : 'bg-[var(--medium-soft)] text-[var(--medium)] border-[var(--medium)]/35'
                  }`}
                >
                  {cleanDisplayText(data.evidence.badge)}
                </span>
              )}
            </div>
            <p className="text-[12.5px] text-[var(--text-2)] leading-[1.45]">
              {data?.evidence
                ? cleanDisplayText(data.evidence.detail)
                : 'Pick one market and see every upcoming game where stored model evidence qualifies, ranked best first.'}
            </p>
          </div>

          <Link
            href="/slips"
            className="min-h-[44px] px-3 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]/80 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>
              Slip builder{manualLegCount > 0 ? ` (${manualLegCount})` : ''}
            </span>
          </Link>
        </div>
      </header>

      {/* Filter Controls */}
      <section
        aria-label="Market finder filters"
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {/* 1. Market Family */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-family"
              className="block text-[11px] font-semibold text-[var(--text-2)]"
            >
              Market family
            </label>
            <select
              id="mf-family"
              value={familyId}
              onChange={(e) => handleFamilyChange(e.target.value)}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              {catalog.map((fam) => (
                <option key={fam.id} value={fam.id}>
                  {cleanDisplayText(fam.label)}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Line or Variant */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-variant"
              className="block text-[11px] font-semibold text-[var(--text-2)]"
            >
              Line or variant
            </label>
            <select
              id="mf-variant"
              value={marketCode}
              onChange={(e) => {
                setMarketCode(e.target.value);
                setShowExcluded(false);
              }}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              {activeVariants.map((variant) => (
                <option key={variant.marketCode} value={variant.marketCode}>
                  {cleanDisplayText(variant.label)}
                </option>
              ))}
            </select>
          </div>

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
                setLeague('ALL');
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
              onChange={(e) => setLeague(e.target.value)}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="ALL">All leagues</option>
              {(data?.availableLeagues || []).map((lg) => (
                <option key={lg.id} value={lg.id}>
                  {cleanDisplayText(`${lg.name} (${lg.fixtureCount})`)}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Minimum Tier */}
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
              onChange={(e) => setMinTier(e.target.value as MarketFinderMinTier)}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="HIGH">High only</option>
              <option value="MEDIUM">Medium and above</option>
              <option value="LOW">Low and above</option>
            </select>
          </div>

          {/* 6. Sort */}
          <div className="space-y-1 min-w-0">
            <label
              htmlFor="mf-sort"
              className="block text-[11px] font-semibold text-[var(--text-2)]"
            >
              Sort
            </label>
            <select
              id="mf-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as MarketFinderSort)}
              className="w-full max-w-full min-w-0 min-h-[44px] px-3 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-semibold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="confidence">Confidence and checks</option>
              <option value="probability">Highest probability</option>
              <option value="kickoff">Earliest kickoff</option>
            </select>
          </div>
        </div>
      </section>

      {/* Error State */}
      {errorMessage && (
        <div className="rounded-[16px] p-3.5 bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[12.5px] text-[var(--text)] flex items-center justify-between gap-2">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={fetchMarketFinder}
            className="min-h-[38px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] font-semibold text-[var(--accent)] shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Summary & Excluded Toggle */}
      {!isLoading && data && (
        <div className="space-y-2.5">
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

          {showExcluded && excluded.length > 0 && (
            <div
              aria-label="Excluded fixtures"
              className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-3 space-y-2 max-h-80 overflow-y-auto"
            >
              <div className="text-[11.5px] font-bold text-[var(--text-2)]">
                Why fixtures were left out
              </div>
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
                    <div className="text-[11.5px] text-[var(--text-2)] leading-[1.4]">
                      {cleanDisplayText(item.reason)}
                    </div>
                  </div>
                ))}
              </div>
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
            <div className="rounded-[14px] p-3 bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-3 flex-wrap text-[12px]">
              <span className="text-[var(--text-2)] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[var(--medium)] shrink-0" />
                <span>
                  Free plan shows up to {data.tierPolicy.maxPerLeague} qualifying games per league.{' '}
                  {data.counts.hiddenByTierCap} additional qualifying{' '}
                  {data.counts.hiddenByTierCap === 1 ? 'game is' : 'games are'} hidden.
                </span>
              </span>
              <Link
                href="/pricing"
                className="min-h-[38px] px-3 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold inline-flex items-center shrink-0"
              >
                Upgrade plan
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Results List */}
      <section aria-label="Qualifying games" className="space-y-3 pb-6">
        {isLoading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading market finder results">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-[18px] bg-[var(--surface)] border border-[var(--line)] p-4 space-y-3 animate-pulse"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3.5 w-36 rounded bg-[var(--surface-2)]" />
                  <div className="h-5 w-16 rounded-full bg-[var(--surface-2)]" />
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 rounded-full bg-[var(--surface-2)]" />
                  <div className="h-4 w-48 rounded bg-[var(--surface-2)]" />
                </div>
                <div className="h-10 rounded-[10px] bg-[var(--surface-2)]" />
                <div className="flex gap-2">
                  <div className="h-11 flex-1 rounded-[11px] bg-[var(--surface-2)]" />
                  <div className="h-11 flex-1 rounded-[11px] bg-[var(--surface-2)]" />
                </div>
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center space-y-2.5">
            <div className="w-10 h-10 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] mx-auto flex items-center justify-center text-[var(--text-2)]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
              No qualifying games
            </h2>
            <p className="text-[12.5px] text-[var(--text-2)] max-w-md mx-auto leading-[1.5]">
              {cleanDisplayText(
                data?.emptyMessage ||
                  'No game qualifies for this market today. The model abstains when evidence is weak.'
              )}
            </p>
          </div>
        ) : (
          rows.map((row) => {
            const tierMeta = tierBadgeStyle(row.tier);
            const isSaved = savedFixtureIds.has(row.fixtureId);
            const slipKey = `${row.fixtureId}::${row.marketCode}`;
            const isAdded = addedSlipKeys.has(slipKey);
            const scorecardOpen = Boolean(expandedScorecards[row.fixtureId]);

            return (
              <article
                key={`${row.fixtureId}_${row.marketCode}`}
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

                  <div className="flex items-center gap-1.5 shrink-0">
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
                    <span className="text-[13.5px] font-bold text-[var(--text)]">
                      {cleanDisplayText(row.selectionPlain)}
                    </span>
                    <span className="text-[13px] font-bold text-[var(--accent)] tabular-nums">
                      {(row.calibratedProbability * 100).toFixed(1)}%{' '}
                      <span className="text-[11px] font-medium text-[var(--text-2)]">
                        ({Math.round(row.uncertaintyLow * 100)}% to{' '}
                        {Math.round(row.uncertaintyHigh * 100)}%)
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
      </section>
    </div>
  );
}
