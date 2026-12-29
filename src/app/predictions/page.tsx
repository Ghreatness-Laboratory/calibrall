'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { getFixtureStatistics, buildFixtureContextFromStats } from '@/lib/data/fixtureStatisticsClient';
import { useLiveFixtures } from '@/lib/hooks/useLiveFixtures';
import { useScrollRestoration } from '@/lib/hooks/useScrollRestoration';
import { evaluateFixtureMarkets, compareFootballPicksByRank } from '@/lib/prediction/marketSelection';
import { applyCanonicalTopPick } from '@/lib/prediction/canonicalHeadlinePick';
import { MarketPrediction, Team } from '@/types';
import CompetitionFilter from '@/components/CompetitionFilter';
import {
  CountryCompetitionGroup,
  buildCompetitionGroupsFromFixtures,
  getFixtureCanonicalCompetitionId,
  normalizeSelectedCompetitionIds,
} from '@/lib/data/competitionSearch';
import { DayFilterType } from '@/lib/utils/dateWindow';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
import {
  AlertCircle,
  Info,
  ChevronRight,
  Layers,
  Camera,
  Lock,
  Search,
  X,
  ChevronDown,
} from 'lucide-react';
import {
  formatOdds,
  formatSelectionName,
  getOptionTypeLabel,
  getRiskTierBadge,
} from '@/lib/prediction/marketCatalog';
import { checkDerby } from '@/lib/prediction/contextFactors';
import { useSport } from '@/lib/context/SportContext';
import { useAuth } from '@/lib/context/AuthContext';
import { getSlipBuilderTierPolicy, getSlipScannerTierPolicy } from '@/lib/tiers';
import FilterBottomSheet from '@/components/FilterBottomSheet';
import {
  BASKETBALL_CATEGORY_LABELS,
  basketballCategoryMatchesFilter,
  type BasketballMarketCategory,
} from '@/lib/basketball/markets';
import type { BasketballGameEvaluation, BasketballPickCandidate } from '@/lib/basketball/picker';
import TeamCrest from '@/components/TeamCrest';
import {
  cleanDisplayText,
  displayName,
  getTeamAbbreviation,
  formatMatchTime,
} from '@/lib/utils/formatText';

type MarketGroupFilter =
  | 'ALL'
  | 'goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'results'
  | 'halves'
  | 'goal_bounds'
  | 'moneyline'
  | 'spread'
  | 'game_total'
  | 'team_total'
  | 'h1_total';

const BB_CATEGORY_LABELS: Record<BasketballMarketCategory, string> = BASKETBALL_CATEGORY_LABELS;

const ODDS_BANNER_DISMISSED_KEY = 'calibrall_predictions_odds_banner_dismissed_v1';

function formatLocalUpdatedLabel(lastUpdated?: string, lastSyncTimestamp?: string | null): string {
  const formatWithZone = (d: Date) =>
    d.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    });

  if (lastSyncTimestamp) {
    const d = new Date(lastSyncTimestamp);
    if (!Number.isNaN(d.getTime())) {
      return formatWithZone(d);
    }
  }

  if (lastUpdated) {
    const match = lastUpdated.trim().match(/^(\d{1,2}):(\d{2})(?:\s*UTC)?$/i);
    if (match) {
      const now = new Date();
      const d = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate(),
          Number(match[1]),
          Number(match[2]),
          0
        )
      );
      if (!Number.isNaN(d.getTime())) {
        return formatWithZone(d);
      }
    }
    const parsed = new Date(lastUpdated);
    if (!Number.isNaN(parsed.getTime())) {
      return formatWithZone(parsed);
    }
  }

  return lastUpdated || '';
}

export default function PredictionsPage() {
  const { sport, isSwitching } = useSport();
  const { user, isAdmin } = useAuth();
  const isBasketball = sport === 'basketball';
  const isMultiSport = sport === 'all';

  const slipScannerPolicy = getSlipScannerTierPolicy(user?.tier, isAdmin);
  const slipBuilderPolicy = getSlipBuilderTierPolicy(user?.tier, isAdmin);
  const isBuildLocked =
    !isAdmin && (user?.entitlementStatus === 'expired' || slipBuilderPolicy.dailyBuildLimit === 0);
  const isScanLocked =
    !isAdmin && (!slipScannerPolicy.enabled || user?.entitlementStatus === 'expired');

  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [selectedDay, setSelectedDay] = useState<DayFilterType>('ALL');
  const [selectedRiskTier, setSelectedRiskTier] = useState<string>('ALL');
  const [selectedMarketGroup, setSelectedMarketGroup] = useState<MarketGroupFilter>('ALL');
  const [onlyValuePicks, setOnlyValuePicks] = useState<boolean>(false);
  const [minProb, setMinProb] = useState<number>(0.5);
  const [searchText, setSearchText] = useState<string>('');
  const [oddsBannerDismissed, setOddsBannerDismissed] = useState<boolean>(false);
  const [confidenceSheetOpen, setConfidenceSheetOpen] = useState<boolean>(false);
  const [marketSheetOpen, setMarketSheetOpen] = useState<boolean>(false);
  const [draftRiskTier, setDraftRiskTier] = useState<string>('ALL');
  const [draftMinProb, setDraftMinProb] = useState<number>(0.5);
  const [draftOnlyValuePicks, setDraftOnlyValuePicks] = useState<boolean>(false);
  const [draftMarketGroup, setDraftMarketGroup] = useState<MarketGroupFilter>('ALL');
  const [draftDay, setDraftDay] = useState<DayFilterType>('ALL');
  const [localUpdatedLabel, setLocalUpdatedLabel] = useState<string>('');
  const [apiCompGroups, setApiCompGroups] = useState<CountryCompetitionGroup[] | null>(null);
  const [apiTotalCompFixtures, setApiTotalCompFixtures] = useState<number | null>(null);

  useEffect(() => {
    try {
      setOddsBannerDismissed(localStorage.getItem(ODDS_BANNER_DISMISSED_KEY) === 'true');
    } catch {
      setOddsBannerDismissed(false);
    }
  }, []);

  useEffect(() => {
    setSelectedCompIds((prev) => normalizeSelectedCompetitionIds(prev, sport));
  }, [sport]);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set('sport', sport);
    params.set('include_empty', 'true');
    if (selectedDay !== 'ALL') params.set('day', selectedDay);
    cachedFetchJson<any>(`/api/v1/competitions?${params.toString()}`, { ttlMs: 120_000 })
      .then((res) => {
        if (!res.ok || !res.data) throw new Error(`HTTP ${res.status}`);
        const json = res.data;
        if (Array.isArray(json.groupedByCountry)) {
          setApiCompGroups(json.groupedByCountry);
        }
        if (typeof json.totalFixtures === 'number') {
          setApiTotalCompFixtures(json.totalFixtures);
        }
      })
      .catch((err) => {
        console.error('[PredictionsPage] Error fetching active competitions:', err);
        setApiCompGroups(null);
        setApiTotalCompFixtures(null);
      });
  }, [sport, selectedDay]);

  const {
    fixtures,
    isLoading,
    lastUpdated,
    lastSyncTimestamp,
    isDelayed,
    hasFreeFixturesSource,
    storedHistoryMode,
    error,
    isOffline,
    isSavedCopy,
    evaluations,
    freeVisibleLimit,
    freeTotalGames,
    lockedCount,
  } = useLiveFixtures(
    selectedCompIds.length > 0 ? selectedCompIds : 'ALL',
    'ALL',
    sport,
    selectedDay
  );

  useScrollRestoration(
    `analysis|${sport}|${selectedDay}|${selectedCompIds.join(',')}|${selectedMarketGroup}|${selectedRiskTier}`,
    !isLoading && fixtures.length > 0
  );

  useEffect(() => {
    setLocalUpdatedLabel(formatLocalUpdatedLabel(lastUpdated, lastSyncTimestamp));
  }, [lastUpdated, lastSyncTimestamp]);

  const { compGroups, totalCompFixtures } = useMemo(() => {
    if (
      Array.isArray(apiCompGroups) &&
      apiCompGroups.length > 0 &&
      ((apiTotalCompFixtures ?? 0) > 0 || fixtures.length === 0 || selectedCompIds.length > 0)
    ) {
      return { compGroups: apiCompGroups, totalCompFixtures: apiTotalCompFixtures ?? 0 };
    }
    const derived = buildCompetitionGroupsFromFixtures({
      fixtures,
      sport,
      day: selectedDay,
      hideZeroFixtures: false,
    });
    return {
      compGroups: derived.groupedByCountry,
      totalCompFixtures: derived.totalFixtures,
    };
  }, [apiCompGroups, apiTotalCompFixtures, fixtures, sport, selectedDay, selectedCompIds.length]);

  const selectedCompSet = useMemo(() => new Set(selectedCompIds), [selectedCompIds]);

  const allPredictions = useMemo(() => {
    if (isBasketball) return [];
    const list: {
      fixtureId: string;
      fixtureName: string;
      homeTeam: Team;
      awayTeam: Team;
      compId: string;
      compCode: string;
      compName: string;
      kickoff: string;
      isDerby?: boolean;
      derbyName?: string;
      prediction: MarketPrediction;
    }[] = [];

    const now = Date.now();
    const footballEvaluations: {
      fixtureId: string;
      fixtureName: string;
      homeTeam: Team;
      awayTeam: Team;
      compId: string;
      compCode: string;
      compName: string;
      kickoff: string;
      isDerby?: boolean;
      derbyName?: string;
      topPick: MarketPrediction | null;
      predictions: MarketPrediction[];
      noRecommendationReason?: string;
    }[] = [];

    fixtures
      .filter((f) => f.sport !== 'basketball')
      .forEach((fixture) => {
      if (!storedHistoryMode) {
        if (fixture.status === 'FINISHED' || fixture.status === 'IN_PLAY' || fixture.status === 'PAUSED')
          return;
        const kickoffMs = new Date(fixture.kickoffTime).getTime();
        if (!isNaN(kickoffMs) && kickoffMs <= now) return;
      }

      if (fixture.predictionLocked) {
        return;
      }

      const stats = getFixtureStatistics(fixture);
      if (fixture.insufficientData || stats.insufficientData) {
        return;
      }

      const derbyInfo =
        fixture.isDerby && fixture.derbyName
          ? { name: fixture.derbyName }
          : checkDerby(displayName(fixture.homeTeam), displayName(fixture.awayTeam));

      const context = buildFixtureContextFromStats(fixture, stats);
      const evalResult = applyCanonicalTopPick(
        evaluateFixtureMarkets(context),
        fixture.writtenExplanation,
        fixture
      );

      footballEvaluations.push({
        fixtureId: fixture.id,
        fixtureName: `${displayName(fixture.homeTeam)} vs ${displayName(fixture.awayTeam)}`,
        homeTeam: fixture.homeTeam,
        awayTeam: fixture.awayTeam,
        compId: getFixtureCanonicalCompetitionId(fixture),
        compCode: fixture.competition.code,
        compName: fixture.competition.name,
        kickoff: fixture.kickoffTime,
        isDerby: !!derbyInfo,
        derbyName: derbyInfo?.name,
        topPick: evalResult.topPick,
        predictions: evalResult.predictions,
        noRecommendationReason: evalResult.noRecommendationReason,
      });
    });

    footballEvaluations.forEach((item) => {
      item.predictions.forEach((p) => {
        list.push({
          fixtureId: item.fixtureId,
          fixtureName: item.fixtureName,
          homeTeam: item.homeTeam,
          awayTeam: item.awayTeam,
          compId: item.compId,
          compCode: item.compCode,
          compName: item.compName,
          kickoff: item.kickoff,
          isDerby: item.isDerby,
          derbyName: item.derbyName,
          prediction: p,
        });
      });
    });

    return list;
  }, [fixtures, isBasketball, storedHistoryMode]);

  const basketballMatches = useMemo(() => {
    if (!isBasketball && !isMultiSport) return [];
    const now = Date.now();
    const out: Array<{
      fixture: (typeof fixtures)[number];
      evaluation?: BasketballGameEvaluation;
      needsHistory: boolean;
      abstentionReason: string | null;
      picks: BasketballPickCandidate[];
      hasRealOdds: boolean;
    }> = [];

    for (const fixture of fixtures) {
      if (fixture.sport !== 'basketball') continue;
      if (selectedCompSet.size > 0 && !selectedCompSet.has(getFixtureCanonicalCompetitionId(fixture))) {
        continue;
      }
      if (
        fixture.status === 'FINISHED' ||
        fixture.status === 'IN_PLAY' ||
        fixture.status === 'PAUSED' ||
        fixture.status === 'POSTPONED' ||
        fixture.status === 'CANCELED'
      ) {
        continue;
      }
      const kickoffMs = new Date(fixture.kickoffTime).getTime();
      if (!isNaN(kickoffMs) && kickoffMs <= now) continue;

      const ev = evaluations?.[fixture.id];
      if (fixture.predictionLocked || ev?.predictionLocked) {
        out.push({
          fixture,
          evaluation: ev,
          needsHistory: false,
          abstentionReason: null,
          picks: [],
          hasRealOdds: false,
        });
        continue;
      }
      const needsHistory = Boolean(
        ev?.needsHistory ?? fixture.basketballStats?.needsHistory ?? fixture.insufficientData
      );
      const abstentionReason =
        ev?.abstentionReason || fixture.basketballStats?.abstentionReason || 'Needs history';

      if (needsHistory) {
        if (selectedMarketGroup === 'ALL' && !onlyValuePicks && selectedRiskTier === 'ALL') {
          out.push({
            fixture,
            evaluation: ev,
            needsHistory: true,
            abstentionReason,
            picks: [],
            hasRealOdds: false,
          });
        }
        continue;
      }

      const rawPicks = ev?.picks || [];
      const filteredPicks = rawPicks.filter((p) => {
        if (selectedRiskTier !== 'ALL') {
          if (selectedRiskTier === 'HIGH' && p.tier !== 'HIGH') return false;
          if (selectedRiskTier === 'MEDIUM' && p.tier !== 'MEDIUM') return false;
          if (selectedRiskTier === 'LOW' && p.tier !== 'SPECULATIVE') return false;
        }
        if (
          selectedMarketGroup === 'moneyline' ||
          selectedMarketGroup === 'spread' ||
          selectedMarketGroup === 'game_total' ||
          selectedMarketGroup === 'team_total' ||
          selectedMarketGroup === 'h1_total'
        ) {
          if (!basketballCategoryMatchesFilter(p.marketCategory, selectedMarketGroup)) {
            return false;
          }
        }
        if (onlyValuePicks && (p.isModelLine || p.expectedValue === null || p.expectedValue <= 0)) {
          return false;
        }
        if (p.calibratedProbability < minProb) return false;
        return true;
      });

      if (filteredPicks.length > 0) {
        out.push({
          fixture,
          evaluation: ev,
          needsHistory: false,
          abstentionReason: null,
          picks: filteredPicks,
          hasRealOdds: filteredPicks.some((p) => !p.isModelLine),
        });
      }
    }

    return out.sort((a, b) => {
      if (a.needsHistory !== b.needsHistory) return a.needsHistory ? 1 : -1;
      const probA = a.picks[0]?.calibratedProbability ?? 0;
      const probB = b.picks[0]?.calibratedProbability ?? 0;
      return probB - probA;
    });
  }, [
    fixtures,
    evaluations,
    isBasketball,
    isMultiSport,
    selectedCompSet,
    selectedRiskTier,
    selectedMarketGroup,
    onlyValuePicks,
    minProb,
  ]);

  const matchesMarketGroup = (p: MarketPrediction, group: MarketGroupFilter): boolean => {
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
    if (group === 'results') {
      return (
        p.optionType === 'win' ||
        p.optionType === 'draw' ||
        p.optionType === 'double_chance' ||
        p.optionType === 'draw_no_bet' ||
        p.marketCategory === 'match_result' ||
        p.marketCategory === 'double_chance' ||
        p.marketCategory === 'draw_no_bet'
      );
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
    if (group === 'handicap') {
      return p.optionType === 'asian_handicap' || p.marketCategory === 'handicap';
    }
    if (group === 'halves') {
      return (
        p.optionType === 'first_half_goals' ||
        p.optionType === 'second_half_result' ||
        p.optionType === 'highest_scoring_half'
      );
    }
    if (group === 'goal_bounds') {
      return (
        p.optionType === 'goal_bounds' ||
        p.optionType === 'team_goal_bounds' ||
        p.marketCategory === 'goal_bounds'
      );
    }
    if (group === 'multi_goals') {
      return (
        p.marketCategory === 'multi_goals' ||
        p.optionType === 'multi_goals' ||
        p.optionType === 'team_multi_goals' ||
        p.optionType === 'first_half_multi_goals'
      );
    }
    if (group === 'goal_runs') {
      return p.marketCategory === 'goal_runs' || p.optionType === 'goal_runs';
    }
    return true;
  };

  const filtered = useMemo(() => {
    if (isBasketball) return [];
    return allPredictions
      .filter((item) => {
        const p = item.prediction;
        if (selectedCompSet.size > 0 && !selectedCompSet.has(item.compId)) {
          return false;
        }
        if (selectedRiskTier !== 'ALL') {
          const matchesTier =
            (selectedRiskTier === 'HIGH' && (p.riskTier === 'SAFE' || p.confidenceTier === 'HIGH')) ||
            (selectedRiskTier === 'MEDIUM' &&
              (p.riskTier === 'MODERATE' || p.confidenceTier === 'MEDIUM')) ||
            (selectedRiskTier === 'LOW' &&
              (p.riskTier === 'RISKY' || p.riskTier === 'LONGSHOT' || p.confidenceTier === 'LOW'));
          if (!matchesTier) return false;
        }
        if (selectedMarketGroup !== 'ALL' && !matchesMarketGroup(p, selectedMarketGroup)) {
          return false;
        }
        if (
          p.marketCategory === 'multi_goals' &&
          (p.isSpeculative || !p.isValidated || (p.rankingScore ?? 0) <= 0)
        ) {
          return false;
        }
        if (
          (p.marketCategory === 'goal_runs' || p.optionType === 'goal_runs') &&
          selectedMarketGroup !== 'goal_runs' &&
          p.isSpeculative
        ) {
          return false;
        }
        if (onlyValuePicks && (!p.expectedValue || p.expectedValue <= 0)) {
          return false;
        }
        const prob = p.calibratedProbability ?? p.modelProbability;
        if (prob < minProb) {
          return false;
        }
        return true;
      })
      .sort((a, b) => compareFootballPicksByRank(a.prediction, b.prediction));
  }, [
    allPredictions,
    isBasketball,
    selectedCompSet,
    selectedRiskTier,
    selectedMarketGroup,
    onlyValuePicks,
    minProb,
  ]);

  const groupedMatches = useMemo(() => {
    const map = new Map<
      string,
      {
        fixtureId: string;
        fixtureName: string;
        homeTeam: Team;
        awayTeam: Team;
        compCode: string;
        compName: string;
        kickoff: string;
        isDerby?: boolean;
        derbyName?: string;
        picks: MarketPrediction[];
      }
    >();

    filtered.forEach((item) => {
      const existing = map.get(item.fixtureId);
      if (existing) {
        if (!existing.picks.some((pk) => pk.marketCode === item.prediction.marketCode)) {
          existing.picks.push(item.prediction);
        }
      } else {
        map.set(item.fixtureId, {
          fixtureId: item.fixtureId,
          fixtureName: item.fixtureName,
          homeTeam: item.homeTeam,
          awayTeam: item.awayTeam,
          compCode: item.compCode,
          compName: item.compName,
          kickoff: item.kickoff,
          isDerby: item.isDerby,
          derbyName: item.derbyName,
          picks: [item.prediction],
        });
      }
    });

    return Array.from(map.values());
  }, [filtered]);

  const lockedFootballFixtures = useMemo(() => {
    if (isBasketball) return [];
    const now = Date.now();
    return fixtures.filter((fixture) => {
      if (fixture.sport === 'basketball' || !fixture.predictionLocked) return false;
      if (selectedCompSet.size > 0 && !selectedCompSet.has(getFixtureCanonicalCompetitionId(fixture))) {
        return false;
      }
      if (!storedHistoryMode) {
        if (fixture.status === 'FINISHED' || fixture.status === 'IN_PLAY' || fixture.status === 'PAUSED') {
          return false;
        }
        const kickoffMs = new Date(fixture.kickoffTime).getTime();
        if (!isNaN(kickoffMs) && kickoffMs <= now) return false;
      }
      return true;
    });
  }, [fixtures, isBasketball, selectedCompSet, storedHistoryMode]);

  const footballMarketFilters: { id: MarketGroupFilter; label: string }[] = [
    { id: 'ALL', label: 'All markets' },
    { id: 'goals', label: 'Goals' },
    { id: 'multi_goals', label: 'Multi goals' },
    { id: 'goal_runs', label: 'Goal runs' },
    { id: 'results', label: 'Results' },
    { id: 'corners', label: 'Corners' },
    { id: 'cards', label: 'Cards' },
    { id: 'handicap', label: 'Handicap' },
    { id: 'halves', label: 'Halves' },
    { id: 'goal_bounds', label: 'Bounds' },
  ];

  const basketballMarketFilters: { id: MarketGroupFilter; label: string }[] = [
    { id: 'ALL', label: 'All' },
    { id: 'moneyline', label: 'Moneyline' },
    { id: 'spread', label: 'Spread' },
    { id: 'game_total', label: 'Game total' },
    { id: 'team_total', label: 'Team total' },
    { id: 'h1_total', label: '1st half' },
  ];

  const activeMarketFilters = isBasketball
    ? basketballMarketFilters
    : isMultiSport
    ? [...footballMarketFilters, ...basketballMarketFilters.slice(1)]
    : footballMarketFilters;

  const compNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of compGroups) {
      for (const c of g.competitions) {
        map.set(c.id, cleanDisplayText(c.name));
      }
    }
    return map;
  }, [compGroups]);

  const removeCompId = (idToRemove: string) => {
    setSelectedCompIds((prev) => prev.filter((id) => id !== idToRemove));
  };

  const normalizedSearch = searchText.trim().toLowerCase();

  const visibleBasketballMatches = useMemo(() => {
    if (!normalizedSearch) return basketballMatches;
    return basketballMatches.filter(({ fixture }) => {
      const home = displayName(fixture.homeTeam).toLowerCase();
      const away = displayName(fixture.awayTeam).toLowerCase();
      const league = cleanDisplayText(
        fixture.basketballStats?.league || fixture.competition?.name || fixture.competition?.code || ''
      ).toLowerCase();
      return (
        home.includes(normalizedSearch) ||
        away.includes(normalizedSearch) ||
        league.includes(normalizedSearch)
      );
    });
  }, [basketballMatches, normalizedSearch]);

  const visibleGroupedMatches = useMemo(() => {
    if (!normalizedSearch) return groupedMatches;
    return groupedMatches.filter((group) => {
      const home = displayName(group.homeTeam).toLowerCase();
      const away = displayName(group.awayTeam).toLowerCase();
      const homeAbbr = getTeamAbbreviation(group.homeTeam).toLowerCase();
      const awayAbbr = getTeamAbbreviation(group.awayTeam).toLowerCase();
      const comp = cleanDisplayText(group.compName).toLowerCase();
      return (
        home.includes(normalizedSearch) ||
        away.includes(normalizedSearch) ||
        homeAbbr.includes(normalizedSearch) ||
        awayAbbr.includes(normalizedSearch) ||
        comp.includes(normalizedSearch)
      );
    });
  }, [groupedMatches, normalizedSearch]);

  const dismissOddsBanner = () => {
    setOddsBannerDismissed(true);
    try {
      localStorage.setItem(ODDS_BANNER_DISMISSED_KEY, 'true');
    } catch {}
  };

  const openConfidenceSheet = () => {
    setDraftRiskTier(selectedRiskTier);
    setDraftMinProb(minProb);
    setDraftOnlyValuePicks(onlyValuePicks);
    setConfidenceSheetOpen(true);
  };

  const applyConfidenceSheet = () => {
    setSelectedRiskTier(draftRiskTier);
    setMinProb(draftMinProb);
    setOnlyValuePicks(draftOnlyValuePicks);
    setConfidenceSheetOpen(false);
  };

  const resetConfidenceDraft = () => {
    setDraftRiskTier('ALL');
    setDraftMinProb(0.5);
    setDraftOnlyValuePicks(false);
  };

  const openMarketSheet = () => {
    setDraftMarketGroup(selectedMarketGroup);
    setDraftDay(selectedDay);
    setMarketSheetOpen(true);
  };

  const applyMarketSheet = () => {
    setSelectedMarketGroup(draftMarketGroup);
    setSelectedDay(draftDay);
    setMarketSheetOpen(false);
  };

  const resetMarketDraft = () => {
    setDraftMarketGroup('ALL');
    setDraftDay('ALL');
  };

  const clearAllFilters = () => {
    setSelectedCompIds([]);
    setSelectedRiskTier('ALL');
    setMinProb(0.5);
    setOnlyValuePicks(false);
    setSelectedMarketGroup('ALL');
    setSelectedDay('ALL');
    setSearchText('');
  };

  if (isSwitching || isLoading) {
    return (
      <div className="space-y-2.5 py-1 animate-pulse">
        <div className="grid grid-cols-2 gap-2">
          <div className="h-[44px] bg-[var(--surface)] rounded-[12px]" />
          <div className="h-[44px] bg-[var(--surface)] rounded-[12px]" />
        </div>
        <div className="h-7 w-44 bg-[var(--surface)] rounded-[8px]" />
        <div className="h-4 w-60 bg-[var(--surface)] rounded-[8px]" />
        <div className="h-[40px] bg-[var(--surface)] rounded-[12px]" />
        <div className="h-[36px] w-72 bg-[var(--surface)] rounded-full" />
        <div className="h-48 bg-[var(--surface)] rounded-[18px] border border-[var(--line)]" />
      </div>
    );
  }

  const visibleGameCount = isBasketball
    ? visibleBasketballMatches.length
    : isMultiSport
    ? visibleGroupedMatches.length + visibleBasketballMatches.length
    : visibleGroupedMatches.length;

  const isConfidenceActive =
    selectedRiskTier !== 'ALL' || Math.round(minProb * 100) !== 50 || onlyValuePicks;
  const isMarketActive = selectedMarketGroup !== 'ALL' || selectedDay !== 'ALL';
  const hasAnyActiveFilter =
    selectedCompIds.length > 0 || isConfidenceActive || isMarketActive || normalizedSearch.length > 0;

  const marketLabelMap = new Map(activeMarketFilters.map((f) => [f.id, f.label]));
  const riskLabelMap: Record<string, string> = {
    HIGH: 'High (≥70%)',
    MEDIUM: 'Medium',
    LOW: 'Low',
  };
  const dayLabelMap: Record<DayFilterType, string> = {
    ALL: 'All days',
    yesterday: 'Yesterday',
    today: 'Today',
    tomorrow: 'Tomorrow',
    weekend: 'Weekend',
    next7: 'Next 7 days',
    upcoming: 'Upcoming',
  };

  const oddsBannerAccent = isBasketball
    ? basketballMatches.some((m) => m.hasRealOdds)
    : fixtures.some((f) => Boolean(f.verifiedOdds));
  const oddsBannerText = isBasketball
    ? oddsBannerAccent
      ? 'Bookmaker totals active. Unquoted lines show —'
      : 'Awaiting lines. Unquoted lines show —'
    : oddsBannerAccent
    ? 'Real bookmaker odds active. Unquoted lines show —'
    : 'Odds not connected. Unquoted lines show —';

  return (
    <div className="space-y-2 py-0.5">
      {/* Actions row below sport switch */}
      <div className="grid grid-cols-2 gap-2" data-testid="predictions-actions-row">
        <Link
          href="/slips"
          className="h-[44px] min-h-[44px] px-3 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-opacity hover:opacity-95 touch-press whitespace-nowrap"
        >
          <Layers className="w-4 h-4 shrink-0" strokeWidth={2.1} />
          <span>Build a slip</span>
          {isBuildLocked && <Lock className="w-3.5 h-3.5 shrink-0 opacity-85" aria-hidden="true" />}
        </Link>
        <Link
          href="/slip-scan"
          className="h-[44px] min-h-[44px] px-3 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)] text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-colors touch-press whitespace-nowrap"
        >
          <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" strokeWidth={2} />
          <span>Scan a slip</span>
          {isScanLocked && (
            <Lock className="w-3.5 h-3.5 text-[var(--text-2)] shrink-0" aria-hidden="true" />
          )}
        </Link>
      </div>

      {/* Header */}
      <header className="space-y-0.5" data-testid="predictions-header">
        <h1 className="w-full font-display text-[22px] font-semibold leading-[1.2] text-[var(--text)] tracking-[-0.02em] whitespace-nowrap">
          Market intelligence
        </h1>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <p className="text-[12px] text-[var(--text-2)] leading-[1.35]">
            Pre-kickoff probabilities for upcoming games
          </p>
          {localUpdatedLabel && (
            <span
              className="text-[11px] text-[var(--text-3)] leading-[1.3] tabular-nums whitespace-nowrap"
              suppressHydrationWarning
            >
              Updated {localUpdatedLabel}
            </span>
          )}
        </div>
      </header>

      {/* Notices */}
      {(isSavedCopy || error) && (
        <div className="px-3 py-2 rounded-[10px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[11.5px] flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {isSavedCopy
              ? `Showing saved copy${localUpdatedLabel ? ` from ${localUpdatedLabel}` : ''}${error ? ` (${error})` : ''}.`
              : isOffline
              ? 'You appear to be offline and no saved copy is available.'
              : error || 'Unable to load fixtures.'}
          </span>
        </div>
      )}

      {(storedHistoryMode || hasFreeFixturesSource === false) && !isBasketball && (
        <div className="px-3 py-2 rounded-[10px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[11.5px] flex items-center gap-2">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>
            Fixtures not available for this league. Showing stored match history and picks only.
          </span>
        </div>
      )}

      {isDelayed && !storedHistoryMode && (
        <div className="px-3 py-2 rounded-[10px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[var(--medium)] text-[11.5px] flex items-center gap-2">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>Stored fixtures are older than 3 days (last updated {localUpdatedLabel || lastUpdated || 'never'}).</span>
        </div>
      )}

      {/* Compact single-line dismissible odds banner */}
      {!oddsBannerDismissed && (
        <div
          data-testid="predictions-odds-banner"
          className={`px-3 py-1 min-h-[32px] rounded-[10px] border text-[11px] leading-tight flex items-center justify-between gap-2 ${
            oddsBannerAccent
              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/25 text-[var(--accent)]'
              : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{oddsBannerText}</span>
          </div>
          <button
            type="button"
            onClick={dismissOddsBanner}
            aria-label="Dismiss odds notice"
            data-testid="predictions-odds-banner-close"
            className="w-6 h-6 -mr-1 rounded-[6px] flex items-center justify-center opacity-75 hover:opacity-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Filter Area (< 150px at rest) */}
      <div className="space-y-2" data-testid="predictions-filter-area">
        <div className="flex flex-col md:flex-row md:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search team or competition"
              aria-label="Search games"
              data-testid="predictions-search-input"
              className="w-full h-[40px] pl-9 pr-9 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                aria-label="Clear search"
                className="w-9 h-[40px] absolute right-0 top-0 flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 shrink-0"
            data-testid="predictions-filter-chips"
          >
            <CompetitionFilter
              triggerMode="chip"
              selectedCompetitionIds={selectedCompIds}
              onApplyCompetitionIds={setSelectedCompIds}
              groups={compGroups}
              totalFixturesCount={totalCompFixtures}
              showSportBadge={isMultiSport}
            />

            <button
              type="button"
              onClick={openConfidenceSheet}
              data-testid="confidence-filter-trigger"
              className={`h-[36px] min-h-[36px] px-3 rounded-full border flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors touch-press ${
                isConfidenceActive
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)] font-semibold'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span>
                {selectedRiskTier !== 'ALL'
                  ? riskLabelMap[selectedRiskTier] || 'Confidence'
                  : Math.round(minProb * 100) !== 50
                  ? `${Math.round(minProb * 100)}%+`
                  : onlyValuePicks
                  ? 'Calibrated'
                  : 'Confidence'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
            </button>

            <button
              type="button"
              onClick={openMarketSheet}
              data-testid="market-filter-trigger"
              className={`h-[36px] min-h-[36px] px-3 rounded-full border flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors touch-press ${
                isMarketActive
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)] font-semibold'
                  : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span>
                {selectedMarketGroup !== 'ALL'
                  ? marketLabelMap.get(selectedMarketGroup) || 'Market'
                  : selectedDay !== 'ALL'
                  ? dayLabelMap[selectedDay]
                  : 'Market'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
            </button>
          </div>
        </div>

        {/* Active removable filter chips */}
        {hasAnyActiveFilter && (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="active-filter-chips">
            {normalizedSearch.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>&ldquo;{searchText.trim()}&rdquo;</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {selectedCompIds.map((compId) => (
              <button
                key={compId}
                type="button"
                onClick={() => removeCompId(compId)}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>{compNameById.get(compId) || compId}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            ))}
            {selectedRiskTier !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedRiskTier('ALL')}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>{riskLabelMap[selectedRiskTier] || selectedRiskTier}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {Math.round(minProb * 100) !== 50 && (
              <button
                type="button"
                onClick={() => setMinProb(0.5)}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>Min {(minProb * 100).toFixed(0)}%</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {onlyValuePicks && (
              <button
                type="button"
                onClick={() => setOnlyValuePicks(false)}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>{isBasketball ? 'Priced value' : 'Calibrated'}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {selectedMarketGroup !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedMarketGroup('ALL')}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>{marketLabelMap.get(selectedMarketGroup) || selectedMarketGroup}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {selectedDay !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedDay('ALL')}
                className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11.5px] font-medium touch-press"
              >
                <span>{dayLabelMap[selectedDay]}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={clearAllFilters}
              className="h-[28px] px-2 text-[11.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)] underline-offset-2 hover:underline touch-press"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Result count */}
        <div className="flex items-center justify-between text-[12px] text-[var(--text-2)] px-0.5 tabular-nums">
          <span className="font-medium text-[var(--text)]" data-testid="results-count">
            {visibleGameCount} {visibleGameCount === 1 ? 'game' : 'games'}
          </span>
          <span className="text-[11.5px] text-[var(--text-3)]">
            {!isBasketball ? 'Ranked by lift and value' : 'Ranked by probability'}
          </span>
        </div>
      </div>

      {/* Results Grid */}
      {(isBasketball || isMultiSport) && visibleBasketballMatches.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="basketball-results-grid">
          {visibleBasketballMatches.map(({ fixture, needsHistory, abstentionReason, picks }) => {
              const homeName = displayName(fixture.homeTeam);
              const awayName = displayName(fixture.awayTeam);
              const leagueCode =
                fixture.basketballStats?.league || fixture.competition?.code || 'NBA';

              return (
                <div
                  key={fixture.id}
                  className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 flex flex-col justify-between space-y-3"
                >
                  <div className="border-b border-[var(--line)] pb-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-2)] gap-2">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-semibold text-[var(--text)]">{leagueCode}</span>
                        {fixture.basketballStats?.neutral && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--line)] text-[10.5px]">
                            Neutral
                          </span>
                        )}
                      </div>
                      <span className="tabular-nums shrink-0" suppressHydrationWarning>
                        {new Date(fixture.kickoffTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                      </span>
                    </div>

                    <Link
                      href={`/matches/${fixture.id}`}
                      className="min-h-[44px] flex items-center justify-between gap-2 min-w-0 hover:text-[var(--accent)] transition-colors touch-press"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <TeamCrest
                          canonicalTeamId={fixture.homeTeam.id}
                          crestUrl={fixture.homeTeam.crestUrl}
                          fallbackCrestUrl={fixture.homeTeam.fallbackCrestUrl}
                          teamName={homeName}
                          teamAbbr={fixture.homeTeam.tla}
                          size={28}
                        />
                        <span className="font-display text-[13.5px] font-semibold text-[var(--text)] leading-tight line-clamp-2">
                          {homeName}
                        </span>
                        <span className="text-[var(--text-3)] text-[11px] shrink-0">vs</span>
                        <TeamCrest
                          canonicalTeamId={fixture.awayTeam.id}
                          crestUrl={fixture.awayTeam.crestUrl}
                          fallbackCrestUrl={fixture.awayTeam.fallbackCrestUrl}
                          teamName={awayName}
                          teamAbbr={fixture.awayTeam.tla}
                          size={28}
                        />
                        <span className="font-display text-[13.5px] font-semibold text-[var(--text)] leading-tight line-clamp-2">
                          {awayName}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--text-2)] shrink-0" />
                    </Link>
                  </div>

                  {fixture.predictionLocked || (evaluations?.[fixture.id]?.predictionLocked) ? (
                    <div
                      data-testid="locked-prediction-card"
                      className="bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] rounded-[12px] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                        <span className="text-[12.5px] font-semibold text-[var(--text)] truncate">
                          {fixture.lockedLabel || evaluations?.[fixture.id]?.lockedLabel || 'Upgrade to see all'}
                        </span>
                      </div>
                      <Link
                        href="/pricing"
                        className="min-h-[34px] px-3 rounded-[9px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold inline-flex items-center shrink-0 hover:opacity-95 transition-opacity"
                      >
                        View plans
                      </Link>
                    </div>
                  ) : needsHistory ? (
                    <div className="bg-[var(--medium-soft)] border border-[var(--medium)]/30 rounded-[12px] p-3 space-y-1">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)]">
                        {/interval too wide/i.test(abstentionReason || '')
                          ? 'Interval too wide'
                          : /needs\s+\d+\s+more\s+game/i.test(abstentionReason || '')
                          ? 'Insufficient games'
                          : 'Needs more games'}
                      </span>
                      <p className="text-[12px] text-[var(--text)]">
                        {cleanDisplayText(abstentionReason || 'Needs more games')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(evaluations?.[fixture.id]?.isEarlySeason || fixture.basketballStats?.isEarlySeason) && (
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30">
                          Early season · wider interval
                        </span>
                      )}
                      {picks.map((p) => {
                        const badge = getRiskTierBadge(p.tier);
                        return (
                          <div
                            key={`${p.marketCode}_${p.line}`}
                            className="bg-[var(--surface-2)] rounded-[12px] p-3 space-y-2 border border-[var(--line)]"
                          >
                            <div className="flex items-center justify-between text-[11px] gap-1">
                              <span className="text-[var(--text-2)] text-[11px] truncate">
                                {cleanDisplayText(p.marketScope || BB_CATEGORY_LABELS[p.marketCategory])}
                              </span>
                              <span
                                className={`text-[10.5px] px-2.5 py-0.5 rounded-full border font-semibold shrink-0 ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display text-[14px] font-semibold text-[var(--text)] truncate">
                                {cleanDisplayText(p.selection)}
                              </span>
                              <span className="font-display text-[14px] font-bold text-[var(--accent)] tabular-nums shrink-0">
                                {(p.calibratedProbability * 100).toFixed(1)}%
                                {typeof p.probIntervalPct === 'number' ? (
                                  <span className="text-[10.5px] font-normal text-[var(--text-3)] ml-1">
                                    ±{p.probIntervalPct.toFixed(1)}%
                                  </span>
                                ) : null}
                              </span>
                            </div>

                            <div className="relative w-full h-1.5 bg-[var(--surface)] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[var(--accent-fill)] rounded-full transition-all duration-300"
                                style={{ width: `${Math.min(100, p.calibratedProbability * 100)}%` }}
                              />
                            </div>

                            <div className="flex items-center justify-between text-[11px] pt-0.5 gap-2 tabular-nums">
                              <span className="text-[var(--text-2)]">
                                Proj {p.projectedMean.toFixed(1)} (±{p.projectedStd.toFixed(1)})
                              </span>
                              {p.isModelLine ? (
                                <span className="text-[var(--text-2)] truncate">
                                  Fair {(p.fairOdds ?? 1 / Math.max(0.01, p.calibratedProbability)).toFixed(2)} (no live price)
                                </span>
                              ) : (
                                <span className="bg-[var(--surface)] px-2 py-0.5 rounded-full border border-[var(--line)] text-[var(--text)]">
                                  {p.priceSource} @{p.marketOdds?.toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
          })}
        </div>
      )}

      {isBasketball && visibleBasketballMatches.length === 0 && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-6 text-center space-y-1.5">
          <p className="font-display text-[14px] font-semibold text-[var(--text)]">
            {selectedDay === 'today' ? 'No games today' : 'No basketball totals match filters'}
          </p>
          <p className="text-[12px] text-[var(--text-2)]">
            Try lowering minimum probability, switching league, or unchecking priced only filter.
          </p>
        </div>
      )}

      {!isBasketball && visibleGroupedMatches.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="football-results-grid">
          {visibleGroupedMatches.map((group) => {
            const homeName = displayName(group.homeTeam);
            const awayName = displayName(group.awayTeam);
            const homeAbbr = getTeamAbbreviation(group.homeTeam);
            const awayAbbr = getTeamAbbreviation(group.awayTeam);
            const hasMultiplePicks = group.picks.length > 1;

            return (
              <div
                key={group.fixtureId}
                className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 flex flex-col justify-between space-y-3"
              >
                <div className="border-b border-[var(--line)] pb-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-2)]">
                    <span className="truncate font-medium">{cleanDisplayText(group.compName)}</span>
                    <span className="tabular-nums shrink-0" suppressHydrationWarning>
                      {formatMatchTime(group.kickoff)}
                    </span>
                  </div>

                  <Link
                    href={`/matches/${group.fixtureId}`}
                    className="min-h-[44px] flex items-center justify-between gap-2 min-w-0 hover:text-[var(--accent)] transition-colors touch-press"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <TeamCrest
                        canonicalTeamId={group.homeTeam.id}
                        crestUrl={group.homeTeam.crestUrl}
                        fallbackCrestUrl={group.homeTeam.fallbackCrestUrl}
                        teamName={homeName}
                        teamAbbr={homeAbbr}
                        size={28}
                      />
                      <span className="font-display text-[13.5px] font-semibold text-[var(--text)] leading-tight line-clamp-2">
                        {homeName}
                      </span>
                      <span className="text-[10.5px] text-[var(--text-3)] shrink-0">
                        {homeAbbr}
                      </span>
                      <span className="text-[var(--text-3)] text-[11px] shrink-0">vs</span>
                      <TeamCrest
                        canonicalTeamId={group.awayTeam.id}
                        crestUrl={group.awayTeam.crestUrl}
                        fallbackCrestUrl={group.awayTeam.fallbackCrestUrl}
                        teamName={awayName}
                        teamAbbr={awayAbbr}
                        size={28}
                      />
                      <span className="font-display text-[13.5px] font-semibold text-[var(--text)] leading-tight line-clamp-2">
                        {awayName}
                      </span>
                      <span className="text-[10.5px] text-[var(--text-3)] shrink-0">
                        {awayAbbr}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-2)] shrink-0" />
                  </Link>

                  {hasMultiplePicks && (
                    <div className="text-[10.5px] text-[var(--medium)]">
                      Options from one match overlap.
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {group.picks.map((p, pIdx) => {
                    const badge = getRiskTierBadge(p.confidenceTier || p.riskTier, {
                      isSpeculative: p.isSpeculative,
                      isExperimental: Boolean(p.experimentalLabel || p.optionType === 'goal_runs'),
                    });
                    const probVal = p.calibratedProbability ?? p.modelProbability;
                    const hasRealOdds = Boolean(
                      p.marketOdds && p.expectedValue !== null && p.expectedValue !== undefined
                    );

                    return (
                      <div
                        key={pIdx}
                        className="bg-[var(--surface-2)] rounded-[12px] p-3 space-y-2 border border-[var(--line)]"
                      >
                        <div className="flex items-center justify-between text-[11px] gap-1">
                          <span className="text-[var(--text-2)] text-[11px] truncate">
                            {cleanDisplayText(p.marketScope || getOptionTypeLabel(p.optionType))}
                          </span>
                          <span
                            className={`text-[10.5px] px-2.5 py-0.5 rounded-full border font-semibold shrink-0 ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                        </div>

                        <div className="flex items-start justify-between gap-2">
                          <span className="font-display text-[14px] font-semibold text-[var(--text)] break-words leading-snug min-w-0">
                            {cleanDisplayText(formatSelectionName(p.selection))}
                          </span>
                          <span className="font-display text-[14px] font-bold text-[var(--accent)] tabular-nums shrink-0">
                            {(probVal * 100).toFixed(1)}%
                            {p.uncertaintySpread !== undefined && p.uncertaintySpread !== null && (
                              <span className="text-[10.5px] text-[var(--text-2)] font-normal ml-1">
                                ±{(p.uncertaintySpread * 100).toFixed(1)}%
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="relative w-full h-1.5 bg-[var(--surface)] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent-fill)] rounded-full transition-all duration-300"
                            style={{ width: `${Math.min(100, probVal * 100)}%` }}
                          />
                          <span
                            className="absolute top-0 bottom-0 w-0.5 bg-[var(--text)]/40"
                            style={{ left: p.marketCategory === 'multi_goals' ? '60%' : '70%' }}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[11px] pt-0.5 tabular-nums">
                          <span className="text-[var(--text-2)]">
                            {hasRealOdds
                              ? 'Calibrated'
                              : p.priceSource
                              ? cleanDisplayText(p.priceSource)
                              : 'Data coverage: Standard'}
                          </span>
                          {hasRealOdds && (
                            <span className="bg-[var(--surface)] px-2 py-0.5 rounded-full border border-[var(--line)] text-[var(--text)]">
                              {p.bookmakerName ? `${p.bookmakerName} ` : ''}@{formatOdds(p.marketOdds)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!isBasketball && lockedFootballFixtures.length > 0 && (
        <div className="space-y-2" data-testid="locked-predictions-section">
          <div
            data-testid="free-plan-banner"
            className="px-3.5 py-2.5 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[12px]"
          >
            <div className="flex items-center gap-2 text-[var(--text-2)]">
              <Lock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <span>
                Free plan: showing{' '}
                <strong className="text-[var(--text)] tabular-nums">
                  {freeVisibleLimit ?? Math.max(0, (freeTotalGames ?? lockedFootballFixtures.length) - (lockedCount || lockedFootballFixtures.length))}
                </strong>{' '}
                of{' '}
                <strong className="text-[var(--text)] tabular-nums">
                  {freeTotalGames ?? (lockedCount || lockedFootballFixtures.length)}
                </strong>{' '}
                predictions today.
              </span>
            </div>
            <Link
              href="/pricing"
              className="text-[var(--accent)] font-semibold hover:underline shrink-0"
            >
              Upgrade to unlock
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {lockedFootballFixtures.map((fixture) => {
              const homeName = displayName(fixture.homeTeam);
              const awayName = displayName(fixture.awayTeam);
              return (
                <div
                  key={fixture.id}
                  data-testid="locked-prediction-card"
                  className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 flex flex-col justify-between space-y-3"
                >
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-2)]">
                    <span className="truncate font-medium">
                      {cleanDisplayText(fixture.competition.name)}
                    </span>
                    <span className="tabular-nums shrink-0" suppressHydrationWarning>
                      {formatMatchTime(fixture.kickoffTime)}
                    </span>
                  </div>
                  <div className="text-[14px] font-display font-semibold text-[var(--text)]">
                    {homeName} vs {awayName}
                  </div>
                  <div className="relative bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] rounded-[12px] p-3.5 space-y-2.5 overflow-hidden">
                    <div aria-hidden="true" className="space-y-2 blur-[5px] opacity-45 select-none pointer-events-none">
                      <div className="flex items-center justify-between gap-2">
                        <span className="h-3.5 w-28 rounded bg-[var(--text-3)]/40" />
                        <span className="h-3.5 w-10 rounded bg-[var(--accent)]/40" />
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
                        <div className="h-full w-3/5 rounded-full bg-[var(--accent-fill)]" />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--text)]">
                        <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                        <span>{fixture.lockedLabel || 'Upgrade to unlock'}</span>
                      </div>
                      <Link
                        href="/pricing"
                        className="min-h-[34px] px-3 rounded-[9px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold inline-flex items-center shrink-0 hover:opacity-95"
                      >
                        Upgrade to unlock
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!isBasketball &&
        visibleGroupedMatches.length === 0 &&
        lockedFootballFixtures.length === 0 &&
        (!isMultiSport || visibleBasketballMatches.length === 0) && (
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-6 text-center space-y-1.5">
            <p className="font-display text-[14px] font-semibold text-[var(--text)]">
              No models match current filters
            </p>
            <p className="text-[12px] text-[var(--text-2)]">
              Try lowering the minimum probability or selecting another competition.
            </p>
          </div>
        )}

      {/* Confidence Bottom Sheet */}
      <FilterBottomSheet
        open={confidenceSheetOpen}
        title="Confidence & probability"
        subtitle="Filter picks by model tier and probability floor"
        onClose={() => setConfidenceSheetOpen(false)}
        onReset={resetConfidenceDraft}
        onApply={applyConfidenceSheet}
        applyLabel="Apply"
        testId="confidence-bottom-sheet"
      >
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--text-2)]">Confidence tier</div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'ALL', label: 'All tiers' },
              { id: 'HIGH', label: 'High (≥70%)' },
              { id: 'MEDIUM', label: 'Medium' },
              { id: 'LOW', label: 'Low' },
            ].map((tier) => {
              const active = draftRiskTier === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setDraftRiskTier(tier.id)}
                  className={`min-h-[44px] px-3 rounded-[12px] border text-[13px] font-medium transition-colors touch-press ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {tier.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-[12.5px] tabular-nums">
            <span className="text-[var(--text-2)] font-medium">Minimum probability</span>
            <span className="text-[var(--accent)] font-bold">{(draftMinProb * 100).toFixed(0)}%</span>
          </div>
          <input
            type="range"
            min="0.30"
            max="0.85"
            step="0.05"
            value={draftMinProb}
            onChange={(e) => setDraftMinProb(parseFloat(e.target.value))}
            className="w-full h-2 accent-[var(--accent-fill)] cursor-pointer bg-[var(--surface-2)] rounded-full"
          />
          <div className="flex justify-between text-[11px] text-[var(--text-3)] tabular-nums">
            <span>30%</span>
            <span>50%</span>
            <span>70%</span>
            <span>85%</span>
          </div>
        </div>

        <label className="min-h-[44px] px-3 py-2 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] flex items-center gap-2.5 cursor-pointer text-[12.5px] text-[var(--text)] select-none">
          <input
            type="checkbox"
            checked={draftOnlyValuePicks}
            onChange={(e) => setDraftOnlyValuePicks(e.target.checked)}
            className="w-4 h-4 rounded bg-[var(--surface)] border border-[var(--line)] accent-[var(--accent-fill)] cursor-pointer"
          />
          <span>
            {isBasketball
              ? 'Only priced value lines (EV > 0)'
              : 'Only calibrated lines (Data coverage ≥ 80%)'}
          </span>
        </label>
      </FilterBottomSheet>

      {/* Market & Day Bottom Sheet */}
      <FilterBottomSheet
        open={marketSheetOpen}
        title="Market & schedule"
        subtitle="Select market family and match window"
        onClose={() => setMarketSheetOpen(false)}
        onReset={resetMarketDraft}
        onApply={applyMarketSheet}
        applyLabel="Apply"
        testId="market-bottom-sheet"
      >
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--text-2)]">Schedule</div>
          <div className="grid grid-cols-2 gap-2">
            {(['ALL', 'today', 'tomorrow', 'weekend'] as const).map((day) => {
              const isActive = draftDay === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setDraftDay(day)}
                  className={`min-h-[44px] px-3 rounded-[12px] border text-[12.5px] font-medium transition-colors touch-press ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {dayLabelMap[day]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[12px] font-medium text-[var(--text-2)]">Market family</div>
          <div className="flex flex-wrap gap-2">
            {activeMarketFilters.map((filter) => {
              const isActive = draftMarketGroup === filter.id;
              return (
                <button
                  key={filter.id}
                  onClick={() => setDraftMarketGroup(filter.id)}
                  type="button"
                  className={`min-h-[40px] px-3.5 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-colors touch-press border ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        </div>
      </FilterBottomSheet>

      {/* Responsible use disclaimer */}
      <div className="rounded-[18px] p-3.5 border border-[var(--medium)]/30 bg-[var(--medium-soft)] flex items-start gap-2.5 mt-2">
        <AlertCircle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" strokeWidth={2} />
        <div className="text-[11.5px] leading-[1.5] text-[var(--text)]">
          <strong className="font-semibold text-[var(--medium)]">Responsible use: </strong>
          Probabilistic models and mathematical projections only. Sports outcomes contain intrinsic randomness; high modeled probability is never a guarantee. 18+ only.
        </div>
      </div>
    </div>
  );
}
