import {
  ConfidenceTier,
  Fixture,
  FixtureContext,
  MarketBoardEntry,
  MarketCategory,
  MarketPrediction,
  SupportedOptionType,
} from '@/types';
import { mapDbRowToFixture } from '@/lib/data/fixturesDatabase';
import { getFixtureStatistics, buildFixtureContextFromStats } from '@/lib/data/fixtureStatistics';
import { matchesStore, StoredOddsSnapshot } from '@/lib/data/matchesStore';
import { EvaluatedFixtureResult, getMarketFamily } from '@/lib/prediction/marketSelection';
import { getMarketBaseline } from '@/lib/prediction/baselines';
import { getWalkForwardMarketValidation } from '@/lib/prediction/calibratedParams';
import type { ContextEvaluationResult } from '@/lib/prediction/contextFactors';
import { applyCanonicalTopPick } from '@/lib/prediction/canonicalHeadlinePick';
import {
  loadStoredFootballPicksBatch,
  type StoredFootballPickBundle,
} from '@/lib/prediction/footballPickPersistence';
import {
  generateFootballExplanation,
  generateBasketballExplanation,
} from '@/lib/prediction/explanationGenerator';
import {
  resolveBasketballMarketLabelAndScope,
  resolveFootballMarketLabelAndScope,
} from '@/lib/prediction/marketCatalog';
import { getBasketballFixturesAndEvaluations } from '@/lib/basketball/readService';
import type {
  BasketballGameEvaluation,
  BasketballPickCandidate,
  BbOddsQuote,
} from '@/lib/basketball/picker';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import { chunkArray } from '@/lib/supabase/pagination';
import { matchesDayFilter } from '@/lib/utils/dateWindow';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import {
  canonicalizeCompetitionId,
  getFixtureCanonicalCompetitionId,
} from '@/lib/data/competitionSearch';
import { SLIP_BUILDER_GLOBAL_BOUNDS } from '@/lib/tiers';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import {
  isBothTeamsCardsMarketCode,
  isBothTeamsCardsPromoted,
} from '@/lib/prediction/bothTeamsCards';
import { serverCache } from '@/lib/cache/serverCache';
import {
  getFlaggedExplanationFixtureIds,
  readDailySlipCandidates,
  upsertDailySlipCandidates,
} from './storage';
import type {
  SlipBookmakerQuote,
  SlipBuildDiagnostics,
  SlipCandidateLeg,
  SlipDayFilter,
  SlipMarketGroupKey,
  SlipOddsBasis,
  SlipProbabilitySourceType,
  SlipSportFilter,
} from './types';

export interface CandidateBuilderInput {
  day: SlipDayFilter;
  sport: SlipSportFilter;
  competitionIds: string[];
  markets: SlipMarketGroupKey[];
  oddsBasis: SlipOddsBasis;
  bestPriceComparison: boolean;
  maxPriceAgeMinutes?: number;
  nowMs?: number;
  candidateDeadlineMs?: number;
}

export interface EvaluatedFootballSlateEntry {
  fixture: Fixture;
  context: FixtureContext;
  evalResult: EvaluatedFixtureResult;
  snapshots: StoredOddsSnapshot[];
  isModeratedOut?: boolean;
}

export interface EvaluatedBasketballSlateEntry {
  fixture: Fixture;
  evaluation: BasketballGameEvaluation;
  quotes: BbOddsQuote[];
}

export interface CandidateBuildOutput {
  candidates: SlipCandidateLeg[];
  diagnostics: SlipBuildDiagnostics;
}

const NON_UPCOMING_STATUSES = new Set([
  'FINISHED',
  'IN_PLAY',
  'PAUSED',
  'POSTPONED',
  'CANCELED',
  'CANCELLED',
  'SUSPENDED',
  'AWARDED',
]);

export function mapFootballMarketGroup(pred: MarketPrediction): SlipMarketGroupKey {
  const codeUpper = String(pred.marketCode || '').toUpperCase();
  if (pred.optionType === 'goal_runs' || pred.marketCategory === 'goal_runs') {
    return 'goal_runs';
  }
  if (
    pred.optionType === 'first_half_goals' ||
    pred.optionType === 'second_half_result' ||
    pred.optionType === 'highest_scoring_half' ||
    codeUpper.startsWith('FH_') ||
    codeUpper.startsWith('2H_') ||
    codeUpper.startsWith('HSH_') ||
    codeUpper.startsWith('GIBH_')
  ) {
    return 'halves';
  }
  if (
    pred.optionType === 'multi_goals' ||
    pred.optionType === 'team_multi_goals' ||
    pred.optionType === 'first_half_multi_goals' ||
    pred.optionType === 'goal_bounds' ||
    pred.optionType === 'team_goal_bounds' ||
    pred.marketCategory === 'multi_goals' ||
    codeUpper.startsWith('GB_') ||
    codeUpper.startsWith('TGB_')
  ) {
    return 'multi_goals';
  }
  if (
    pred.optionType === 'asian_handicap' ||
    pred.optionType === 'european_handicap' ||
    pred.marketCategory === 'handicap' ||
    codeUpper.startsWith('AH_')
  ) {
    return 'handicap';
  }
  if (pred.optionType === 'double_chance' || pred.marketCategory === 'double_chance') {
    return 'double_chance';
  }
  if (
    pred.optionType === 'both_teams_to_score' ||
    pred.marketCategory === 'btts' ||
    codeUpper.startsWith('COMBO_BTTS_')
  ) {
    return 'btts';
  }
  if (
    pred.optionType === 'corners' ||
    pred.optionType === 'corner_handicap' ||
    pred.marketCategory === 'total_corners' ||
    pred.marketCategory === 'team_corners' ||
    codeUpper.startsWith('CORNERS_')
  ) {
    return 'corners';
  }
  if (
    pred.optionType === 'bookings' ||
    pred.optionType === 'team_bookings' ||
    pred.optionType === 'booking_points' ||
    pred.marketCategory === 'bookings' ||
    codeUpper.startsWith('CARDS_')
  ) {
    return 'cards';
  }
  if (
    pred.optionType === 'win' ||
    pred.optionType === 'draw' ||
    pred.optionType === 'draw_no_bet' ||
    pred.optionType === 'win_draw_combo' ||
    pred.marketCategory === 'match_result'
  ) {
    return 'match_result';
  }
  return 'total_goals';
}

export function formatPriceAgeLabel(observedAt: string | null, nowMs: number): {
  ageMinutes: number | null;
  label: string;
} {
  if (!observedAt) {
    return { ageMinutes: null, label: 'Price timestamp unavailable' };
  }
  const obsMs = Date.parse(observedAt);
  if (!Number.isFinite(obsMs)) {
    return { ageMinutes: null, label: 'Price timestamp unavailable' };
  }
  const diffMs = Math.max(0, nowMs - obsMs);
  const mins = Math.round(diffMs / 60_000);
  if (mins <= 0) {
    return { ageMinutes: 0, label: 'Price from Just now' };
  }
  if (mins < 60) {
    return { ageMinutes: mins, label: `Price from ${mins} m ago` };
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (remMins === 0) {
    return {
      ageMinutes: mins,
      label: `Price from ${hrs} h ago`,
    };
  }
  return {
    ageMinutes: mins,
    label: `Price from ${hrs} h ${remMins} m ago`,
  };
}

export function isPriceFresh(
  observedAt: string | null | undefined,
  kickoffMs: number,
  nowMs: number,
  maxPriceAgeMinutes: number
): boolean {
  if (!observedAt) return false;
  const obsMs = Date.parse(observedAt);
  if (!Number.isFinite(obsMs)) return false;
  if (obsMs > kickoffMs) return false;
  if (obsMs > nowMs + 120_000) return false; // reject absurd future timestamps
  const ageMs = nowMs - obsMs;
  if (ageMs > maxPriceAgeMinutes * 60_000) return false;
  return true;
}

function isValidStoredQuoteTimestamp(
  observedAt: string | null | undefined,
  kickoffMs: number,
  nowMs: number
): boolean {
  if (!observedAt) return false;
  const obsMs = Date.parse(observedAt);
  if (!Number.isFinite(obsMs)) return false;
  if (obsMs > kickoffMs) return false;
  if (obsMs > nowMs + 120_000) return false;
  return true;
}

function getFallbackVerifiedOddsPrice(
  fixture: Fixture,
  marketCode: string
): { price: number; bookmaker: string; observedAt: string | null } | null {
  const vo = fixture.verifiedOdds;
  if (!vo) return null;
  let price: number | undefined;
  switch (marketCode) {
    case '1X2_HOME':
      price = vo.homeWin;
      break;
    case '1X2_DRAW':
      price = vo.draw;
      break;
    case '1X2_AWAY':
      price = vo.awayWin;
      break;
    case 'TOTAL_GOALS_O15':
      price = vo.over15Goals;
      break;
    case 'TOTAL_GOALS_U15':
      price = vo.under15Goals;
      break;
    case 'TOTAL_GOALS_O25':
      price = vo.over25Goals;
      break;
    case 'TOTAL_GOALS_U25':
      price = vo.under25Goals;
      break;
    case 'TOTAL_GOALS_O35':
      price = vo.over35Goals;
      break;
    case 'TOTAL_GOALS_U35':
      price = vo.under35Goals;
      break;
    case 'BTTS_YES':
      price = vo.bttsYes;
      break;
    case 'BTTS_NO':
      price = vo.bttsNo;
      break;
    default:
      price = undefined;
  }
  if (!price || !Number.isFinite(price) || price <= 1.01) return null;
  return {
    price: Math.round(price * 1000) / 1000,
    bookmaker: cleanDisplayText(vo.bookmakerName || 'EU Bookmaker Consensus'),
    observedAt: vo.observedAt || null,
  };
}

function normalizeSnapshotMarketCode(rawCode: string): string {
  const u = rawCode.trim().toUpperCase();
  if (u === 'HOME_WIN' || u === 'MATCH_RESULT_HOME') return '1X2_HOME';
  if (u === 'DRAW' || u === 'MATCH_RESULT_DRAW') return '1X2_DRAW';
  if (u === 'AWAY_WIN' || u === 'MATCH_RESULT_AWAY') return '1X2_AWAY';
  if (u === 'OVER_15') return 'TOTAL_GOALS_O15';
  if (u === 'UNDER_15') return 'TOTAL_GOALS_U15';
  if (u === 'OVER_25') return 'TOTAL_GOALS_O25';
  if (u === 'UNDER_25') return 'TOTAL_GOALS_U25';
  if (u === 'OVER_35') return 'TOTAL_GOALS_O35';
  if (u === 'UNDER_35') return 'TOTAL_GOALS_U35';
  return u;
}

function isConsensusBookmakerName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('consensus') || lower.includes('average');
}

function deriveDoubleChanceQuotesFrom1X2(params: {
  fixture: Fixture;
  targetCode: 'DC_1X' | 'DC_X2' | 'DC_12';
  snapshots: StoredOddsSnapshot[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
}): {
  freshQuotes: SlipBookmakerQuote[];
  staleQuotes: SlipBookmakerQuote[];
} {
  const { fixture, targetCode, snapshots, kickoffMs, nowMs, maxPriceAgeMinutes } = params;
  type Bk1X2 = {
    bookmaker: string;
    isConsensus: boolean;
    home?: { price: number; observedAt: string; ms: number };
    draw?: { price: number; observedAt: string; ms: number };
    away?: { price: number; observedAt: string; ms: number };
  };
  const byBk = new Map<string, Bk1X2>();

  for (const snap of snapshots) {
    const norm = normalizeSnapshotMarketCode(snap.market_code);
    if (norm !== '1X2_HOME' && norm !== '1X2_DRAW' && norm !== '1X2_AWAY') continue;
    const price = Number(snap.decimal_odds);
    if (!Number.isFinite(price) || price <= 1.01) continue;
    if (!isValidStoredQuoteTimestamp(snap.observed_at, kickoffMs, nowMs)) continue;
    const obsAt = String(snap.observed_at);
    const ms = Date.parse(obsAt);
    const cleanBk = cleanDisplayText(snap.bookmaker || 'Bookmaker');
    const key = cleanBk.toLowerCase();
    const entry: Bk1X2 = byBk.get(key) || {
      bookmaker: cleanBk,
      isConsensus: isConsensusBookmakerName(cleanBk),
    };
    const slot = { price, observedAt: obsAt, ms };
    if (norm === '1X2_HOME' && (!entry.home || ms > entry.home.ms)) entry.home = slot;
    if (norm === '1X2_DRAW' && (!entry.draw || ms > entry.draw.ms)) entry.draw = slot;
    if (norm === '1X2_AWAY' && (!entry.away || ms > entry.away.ms)) entry.away = slot;
    byBk.set(key, entry);
  }

  const vo = fixture.verifiedOdds;
  if (
    vo &&
    vo.homeWin &&
    vo.draw &&
    vo.awayWin &&
    vo.homeWin > 1.01 &&
    vo.draw > 1.01 &&
    vo.awayWin > 1.01 &&
    isValidStoredQuoteTimestamp(vo.observedAt, kickoffMs, nowMs)
  ) {
    const cleanBk = cleanDisplayText(vo.bookmakerName || 'EU Bookmaker Consensus');
    const key = cleanBk.toLowerCase();
    if (!byBk.has(key)) {
      const obsAt = String(vo.observedAt);
      const ms = Date.parse(obsAt);
      byBk.set(key, {
        bookmaker: cleanBk,
        isConsensus: true,
        home: { price: Number(vo.homeWin), observedAt: obsAt, ms },
        draw: { price: Number(vo.draw), observedAt: obsAt, ms },
        away: { price: Number(vo.awayWin), observedAt: obsAt, ms },
      });
    }
  }

  const freshQuotes: SlipBookmakerQuote[] = [];
  const staleQuotes: SlipBookmakerQuote[] = [];

  for (const entry of byBk.values()) {
    if (!entry.home || !entry.draw || !entry.away) continue;
    const invH = 1 / entry.home.price;
    const invD = 1 / entry.draw.price;
    const invA = 1 / entry.away.price;
    const overroundSum = invH + invD + invA;
    if (!Number.isFinite(overroundSum) || overroundSum <= 0.9) continue;

    const pH = invH / overroundSum;
    const pD = invD / overroundSum;
    const pA = invA / overroundSum;
    const pDC = targetCode === 'DC_1X' ? pH + pD : targetCode === 'DC_X2' ? pD + pA : pH + pA;
    if (!Number.isFinite(pDC) || pDC <= 0.02 || pDC >= 0.995) continue;

    const dcMargin = Math.min(1.08, Math.max(1.03, overroundSum));
    const derivedOdds = Math.max(1.03, Math.round((1 / (pDC * dcMargin)) * 1000) / 1000);
    const earliest = [entry.home, entry.draw, entry.away].sort((a, b) => a.ms - b.ms)[0];
    const isFresh = isPriceFresh(earliest.observedAt, kickoffMs, nowMs, maxPriceAgeMinutes);
    const ageInfo = formatPriceAgeLabel(earliest.observedAt, nowMs);

    const quote: SlipBookmakerQuote = {
      bookmaker: entry.bookmaker,
      decimalOdds: derivedOdds,
      observedAt: earliest.observedAt,
      ageMinutes: ageInfo.ageMinutes,
      ageLabel: ageInfo.label,
      isConsensus: entry.isConsensus,
      derivedFrom1X2: true,
      isStalePrice: !isFresh,
      isStale: !isFresh,
    };

    if (isFresh) freshQuotes.push(quote);
    else staleQuotes.push(quote);
  }

  return { freshQuotes, staleQuotes };
}

function resolveFootballRealQuotes(params: {
  fixture: Fixture;
  marketCode: string;
  snapshots: StoredOddsSnapshot[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
}): {
  freshQuotes: SlipBookmakerQuote[];
  hadStaleOnly: boolean;
} {
  const { fixture, marketCode, snapshots, kickoffMs, nowMs, maxPriceAgeMinutes } = params;
  const freshMap = new Map<string, SlipBookmakerQuote>();
  const staleMap = new Map<string, SlipBookmakerQuote>();

  const targetCode = normalizeSnapshotMarketCode(marketCode);

  for (const snap of snapshots) {
    if (normalizeSnapshotMarketCode(snap.market_code) !== targetCode) continue;
    const oddsVal = Number(snap.decimal_odds);
    if (!Number.isFinite(oddsVal) || oddsVal <= 1.01) continue;
    if (!isValidStoredQuoteTimestamp(snap.observed_at, kickoffMs, nowMs)) continue;

    const isFresh = isPriceFresh(snap.observed_at, kickoffMs, nowMs, maxPriceAgeMinutes);
    const cleanBk = cleanDisplayText(snap.bookmaker || 'Bookmaker');
    const ageInfo = formatPriceAgeLabel(snap.observed_at || null, nowMs);
    const quote: SlipBookmakerQuote = {
      bookmaker: cleanBk,
      decimalOdds: Math.round(oddsVal * 1000) / 1000,
      observedAt: snap.observed_at || null,
      ageMinutes: ageInfo.ageMinutes,
      ageLabel: ageInfo.label,
      isConsensus: isConsensusBookmakerName(cleanBk),
      derivedFrom1X2: false,
      isStalePrice: !isFresh,
      isStale: !isFresh,
    };

    const targetMap = isFresh ? freshMap : staleMap;
    const existing = targetMap.get(cleanBk.toLowerCase());
    if (
      !existing ||
      Date.parse(quote.observedAt || '') > Date.parse(existing.observedAt || '')
    ) {
      targetMap.set(cleanBk.toLowerCase(), quote);
    }
  }

  // Fallback to fixture.verifiedOdds consensus quote if valid timestamp and not already represented
  const fallback = getFallbackVerifiedOddsPrice(fixture, targetCode);
  if (fallback && isValidStoredQuoteTimestamp(fallback.observedAt, kickoffMs, nowMs)) {
    const isFresh = isPriceFresh(fallback.observedAt, kickoffMs, nowMs, maxPriceAgeMinutes);
    const targetMap = isFresh ? freshMap : staleMap;
    const hasConsensus = Array.from(targetMap.values()).some((q) => q.isConsensus);
    if (!hasConsensus && !targetMap.has(fallback.bookmaker.toLowerCase())) {
      const ageInfo = formatPriceAgeLabel(fallback.observedAt, nowMs);
      targetMap.set(fallback.bookmaker.toLowerCase(), {
        bookmaker: fallback.bookmaker,
        decimalOdds: fallback.price,
        observedAt: fallback.observedAt,
        ageMinutes: ageInfo.ageMinutes,
        ageLabel: ageInfo.label,
        isConsensus: true,
        derivedFrom1X2: false,
        isStalePrice: !isFresh,
        isStale: !isFresh,
      });
    }
  }

  const directFresh = Array.from(freshMap.values());
  const directStale = Array.from(staleMap.values());

  // Derive Double Chance (DC_1X / DC_X2 / DC_12) prices from 1X2 when direct fresh DC prices are missing
  let selectedQuotes: SlipBookmakerQuote[];
  let usedFresh = false;
  if (directFresh.length > 0) {
    selectedQuotes = directFresh;
    usedFresh = true;
  } else if (targetCode === 'DC_1X' || targetCode === 'DC_X2' || targetCode === 'DC_12') {
    const derived = deriveDoubleChanceQuotesFrom1X2({
      fixture,
      targetCode,
      snapshots,
      kickoffMs,
      nowMs,
      maxPriceAgeMinutes,
    });
    if (derived.freshQuotes.length > 0) {
      selectedQuotes = derived.freshQuotes;
      usedFresh = true;
    } else if (directStale.length > 0) {
      selectedQuotes = directStale;
      usedFresh = false;
    } else {
      selectedQuotes = derived.staleQuotes;
      usedFresh = false;
    }
  } else {
    selectedQuotes = directStale;
    usedFresh = false;
  }

  selectedQuotes.sort((a, b) => b.decimalOdds - a.decimalOdds);
  return {
    freshQuotes: selectedQuotes,
    hadStaleOnly: selectedQuotes.length > 0 && !usedFresh,
  };
}

function resolveBasketballRealQuotes(params: {
  pick: BasketballPickCandidate;
  quotes: BbOddsQuote[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
}): {
  freshQuotes: SlipBookmakerQuote[];
  hadStaleOnly: boolean;
} {
  const { pick, quotes, kickoffMs, nowMs, maxPriceAgeMinutes } = params;
  const isOver =
    pick.marketCode.toUpperCase().endsWith('_OVER') || /\bover\b/i.test(pick.selection);

  const freshMap = new Map<string, SlipBookmakerQuote>();
  const staleMap = new Map<string, SlipBookmakerQuote>();

  for (const q of quotes) {
    if (q.market_category !== pick.marketCategory || q.side !== pick.side) continue;
    if (Math.abs(Number(q.line) - Number(pick.line)) > 0.01) continue;
    const rawOdds = isOver ? q.over_odds : q.under_odds;
    if (!rawOdds || !Number.isFinite(rawOdds) || rawOdds <= 1.01) continue;
    if (!isValidStoredQuoteTimestamp(q.observed_at, kickoffMs, nowMs)) continue;

    const isFresh = isPriceFresh(q.observed_at, kickoffMs, nowMs, maxPriceAgeMinutes);
    const cleanBk = cleanDisplayText(q.bookmaker || 'Bookmaker');
    const ageInfo = formatPriceAgeLabel(q.observed_at, nowMs);
    const quote: SlipBookmakerQuote = {
      bookmaker: cleanBk,
      decimalOdds: Math.round(rawOdds * 1000) / 1000,
      observedAt: q.observed_at,
      ageMinutes: ageInfo.ageMinutes,
      ageLabel: ageInfo.label,
      isConsensus: isConsensusBookmakerName(cleanBk),
      derivedFrom1X2: false,
      isStalePrice: !isFresh,
      isStale: !isFresh,
    };

    const targetMap = isFresh ? freshMap : staleMap;
    const existing = targetMap.get(cleanBk.toLowerCase());
    if (
      !existing ||
      Date.parse(quote.observedAt || '') > Date.parse(existing.observedAt || '')
    ) {
      targetMap.set(cleanBk.toLowerCase(), quote);
    }
  }

  const freshQuotes = Array.from(freshMap.values());
  const staleQuotes = Array.from(staleMap.values());
  const selected = freshQuotes.length > 0 ? freshQuotes : staleQuotes;
  selected.sort((a, b) => b.decimalOdds - a.decimalOdds);

  return {
    freshQuotes: selected,
    hadStaleOnly: freshQuotes.length === 0 && staleQuotes.length > 0,
  };
}

function inferFallbackMarketOverround(marketCode: string): number {
  const c = normalizeSnapshotMarketCode(marketCode);
  if (c.startsWith('1X2_') || c.startsWith('TOTAL_GOALS_') || c.startsWith('AH_') || c.startsWith('ASIAN_HANDICAP_') || c.startsWith('DNB_') || c.startsWith('BTTS_')) {
    return 1.045;
  }
  if (c.startsWith('DC_')) {
    return 1.05;
  }
  return 1.055;
}

function getSiblingMarketCodesForFootball(normCode: string): { codes: string[]; outcomeSumMultiplier: number } | null {
  if (normCode === '1X2_HOME' || normCode === '1X2_DRAW' || normCode === '1X2_AWAY') {
    return { codes: ['1X2_HOME', '1X2_DRAW', '1X2_AWAY'], outcomeSumMultiplier: 1 };
  }
  if (normCode === 'BTTS_YES' || normCode === 'BTTS_NO') {
    return { codes: ['BTTS_YES', 'BTTS_NO'], outcomeSumMultiplier: 1 };
  }
  if (normCode === 'DNB_HOME' || normCode === 'DNB_AWAY') {
    return { codes: ['DNB_HOME', 'DNB_AWAY'], outcomeSumMultiplier: 1 };
  }
  if (normCode === 'DC_1X' || normCode === 'DC_X2' || normCode === 'DC_12') {
    return { codes: ['DC_1X', 'DC_X2', 'DC_12'], outcomeSumMultiplier: 2 };
  }
  if (normCode.startsWith('TOTAL_GOALS_O') || normCode.startsWith('TOTAL_GOALS_U')) {
    const suffix = normCode.replace(/^TOTAL_GOALS_[OU]/, '');
    return {
      codes: [`TOTAL_GOALS_O${suffix}`, `TOTAL_GOALS_U${suffix}`],
      outcomeSumMultiplier: 1,
    };
  }
  if (normCode === 'ASIAN_HANDICAP_HOME' || normCode === 'ASIAN_HANDICAP_AWAY') {
    return { codes: ['ASIAN_HANDICAP_HOME', 'ASIAN_HANDICAP_AWAY'], outcomeSumMultiplier: 1 };
  }
  if (normCode.startsWith('AH_HOME_') || normCode.startsWith('AH_AWAY_')) {
    const suffix = normCode.replace(/^AH_(HOME|AWAY)_/, '');
    return { codes: [`AH_HOME_${suffix}`, `AH_AWAY_${suffix}`], outcomeSumMultiplier: 1 };
  }
  return null;
}

function computeFootballMarketDemarginedStats(params: {
  marketCode: string;
  snapshots: StoredOddsSnapshot[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
  chosenQuote: SlipBookmakerQuote;
}): { fairProbability: number; overround: number } {
  const { marketCode, snapshots, kickoffMs, nowMs, maxPriceAgeMinutes, chosenQuote } = params;
  const targetCode = normalizeSnapshotMarketCode(marketCode);
  const siblings = getSiblingMarketCodesForFootball(targetCode);

  if (siblings && snapshots.length > 0) {
    const byBk = new Map<string, Map<string, number>>();
    for (const snap of snapshots) {
      if (!isPriceFresh(snap.observed_at, kickoffMs, nowMs, maxPriceAgeMinutes)) continue;
      const o = Number(snap.decimal_odds);
      if (!Number.isFinite(o) || o <= 1.01) continue;
      const bkKey = cleanDisplayText(snap.bookmaker || 'Bookmaker').toLowerCase();
      let bm = byBk.get(bkKey);
      if (!bm) {
        bm = new Map();
        byBk.set(bkKey, bm);
      }
      bm.set(normalizeSnapshotMarketCode(snap.market_code), o);
    }

    const completeFairs: number[] = [];
    const completeOverrounds: number[] = [];
    let bestBkOverround: number | null = null;
    const chosenBkKey = chosenQuote.bookmaker.toLowerCase();

    for (const [bkKey, bm] of byBk.entries()) {
      const targetOdd = bm.get(targetCode);
      if (!targetOdd) continue;
      const vals = siblings.codes
        .map((c) => bm.get(c))
        .filter((v): v is number => typeof v === 'number' && v > 1.01);
      if (vals.length === siblings.codes.length) {
        const rawSum = vals.reduce((s, v) => s + 1 / v, 0);
        const ov = rawSum / siblings.outcomeSumMultiplier;
        if (ov > 1.0) {
          const fair = (1 / targetOdd) / ov;
          completeFairs.push(fair);
          completeOverrounds.push(ov);
          if (bkKey === chosenBkKey) {
            bestBkOverround = ov;
          }
        }
      }
    }

    // Special handling for DC if 1X2 sibling prices exist without explicit DC siblings
    if (
      completeFairs.length === 0 &&
      (targetCode === 'DC_1X' || targetCode === 'DC_X2' || targetCode === 'DC_12')
    ) {
      for (const [bkKey, bm] of byBk.entries()) {
        const oH = bm.get('1X2_HOME');
        const oD = bm.get('1X2_DRAW');
        const oA = bm.get('1X2_AWAY');
        if (oH && oD && oA) {
          const ov1x2 = 1 / oH + 1 / oD + 1 / oA;
          if (ov1x2 > 1.0) {
            const pH = 1 / oH / ov1x2;
            const pD = 1 / oD / ov1x2;
            const pA = 1 / oA / ov1x2;
            const dcFair =
              targetCode === 'DC_1X' ? pH + pD : targetCode === 'DC_X2' ? pD + pA : pH + pA;
            const impliedDc = 1 / chosenQuote.decimalOdds;
            const ovDc = Math.max(1.0, impliedDc / Math.max(0.05, dcFair));
            completeFairs.push(dcFair);
            completeOverrounds.push(ovDc);
            if (bkKey === chosenBkKey) bestBkOverround = ovDc;
          }
        }
      }
    }

    if (completeFairs.length > 0) {
      const avgFair = completeFairs.reduce((s, x) => s + x, 0) / completeFairs.length;
      const minOv = Math.min(...completeOverrounds);
      const ov = bestBkOverround ?? minOv;
      return {
        fairProbability: Math.max(0.02, Math.min(0.98, Math.round(avgFair * 10000) / 10000)),
        overround: Math.round(ov * 10000) / 10000,
      };
    }
  }

  const fallbackOv = inferFallbackMarketOverround(targetCode);
  const fair = Math.max(0.02, Math.min(0.98, (1 / chosenQuote.decimalOdds) / fallbackOv));
  return {
    fairProbability: Math.round(fair * 10000) / 10000,
    overround: fallbackOv,
  };
}

function computeBasketballDemarginedStats(params: {
  pick: BasketballPickCandidate;
  quotes: BbOddsQuote[];
  kickoffMs: number;
  nowMs: number;
  maxPriceAgeMinutes: number;
  chosenQuote: SlipBookmakerQuote;
}): { fairProbability: number; overround: number } {
  const { pick, quotes, kickoffMs, nowMs, maxPriceAgeMinutes, chosenQuote } = params;
  const isOver =
    pick.marketCode.toUpperCase().endsWith('_OVER') || /\bover\b/i.test(pick.selection);
  const fairs: number[] = [];
  const overrounds: number[] = [];
  let chosenBkOverround: number | null = null;
  const chosenBkKey = chosenQuote.bookmaker.toLowerCase();

  for (const q of quotes) {
    if (q.market_category !== pick.marketCategory || q.side !== pick.side) continue;
    if (Math.abs(Number(q.line) - Number(pick.line)) > 0.01) continue;
    if (!isPriceFresh(q.observed_at, kickoffMs, nowMs, maxPriceAgeMinutes)) continue;
    if (q.over_odds && q.under_odds && q.over_odds > 1.01 && q.under_odds > 1.01) {
      const ov = 1 / q.over_odds + 1 / q.under_odds;
      if (ov > 1.0) {
        const targetOdd = isOver ? q.over_odds : q.under_odds;
        fairs.push((1 / targetOdd) / ov);
        overrounds.push(ov);
        if (cleanDisplayText(q.bookmaker || 'Bookmaker').toLowerCase() === chosenBkKey) {
          chosenBkOverround = ov;
        }
      }
    }
  }

  if (fairs.length > 0) {
    const avgFair = fairs.reduce((s, x) => s + x, 0) / fairs.length;
    const ov = chosenBkOverround ?? Math.min(...overrounds);
    return {
      fairProbability: Math.max(0.02, Math.min(0.98, Math.round(avgFair * 10000) / 10000)),
      overround: Math.round(ov * 10000) / 10000,
    };
  }

  const fallbackOv = 1.048;
  const fair = Math.max(0.02, Math.min(0.98, (1 / chosenQuote.decimalOdds) / fallbackOv));
  return {
    fairProbability: Math.round(fair * 10000) / 10000,
    overround: fallbackOv,
  };
}

function selectQuoteForSlip(
  freshQuotes: SlipBookmakerQuote[],
  _bestPriceComparison: boolean
): { chosen: SlipBookmakerQuote; exposedQuotes: SlipBookmakerQuote[]; bestApplied: boolean } {
  // Rule 3: whenever multiple bookmakers quote the same leg, always use the best available price and show the bookmaker.
  const nonConsensus = freshQuotes.filter((q) => !q.isConsensus);
  const best = nonConsensus[0] || freshQuotes[0];
  const minOdds = freshQuotes[freshQuotes.length - 1]?.decimalOdds ?? best.decimalOdds;
  return {
    chosen: best,
    exposedQuotes: freshQuotes,
    bestApplied: freshQuotes.length > 1 && best.decimalOdds > minOdds,
  };
}

function normalizeCompetitionFilterSet(ids: string[]): Set<string> | null {
  const cleaned = ids
    .map((id) => canonicalizeCompetitionId(id) || id.trim().toLowerCase())
    .filter((id) => id && id !== 'all');
  if (cleaned.length === 0) return null;
  return new Set(cleaned);
}

/**
 * Pure deterministic candidate builder operating on evaluated slates.
 * Exported directly so unit tests and benchmarks can test multi-bookmaker/stale-price/team-news
 * logic without mutating the persistent SQLite database.
 */
export function buildSlipCandidatesFromEvaluatedSlates(params: {
  input: CandidateBuilderInput;
  footballEntries: EvaluatedFootballSlateEntry[];
  basketballEntries: EvaluatedBasketballSlateEntry[];
  flaggedFixtureIds: Set<string>;
  skipDayFilter?: boolean;
}): CandidateBuildOutput {
  const { input, footballEntries, basketballEntries, flaggedFixtureIds, skipDayFilter } = params;
  const nowMs = input.nowMs ?? Date.now();
  const maxPriceAgeMinutes =
    input.maxPriceAgeMinutes ?? SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes;
  const compSet = normalizeCompetitionFilterSet(input.competitionIds || []);
  const marketSet =
    input.markets && input.markets.length > 0 ? new Set<SlipMarketGroupKey>(input.markets) : null;

  const candidates: SlipCandidateLeg[] = [];
  const realPricedMatchIds = new Set<string>();
  const modelFairMatchIds = new Set<string>();
  let latestObservedMs = -Infinity;
  const trackObservedIso = (iso: string | null | undefined) => {
    if (!iso) return;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms <= nowMs + 120_000 && ms > latestObservedMs) {
      latestObservedMs = ms;
    }
  };
  const diagnostics: SlipBuildDiagnostics = {
    fixturesScanned: 0,
    upcomingFixtures: 0,
    qualifiedMatches: 0,
    candidateLegs: 0,
    realPricedLegs: 0,
    modelFairLegs: 0,
    rejectedStalePrices: 0,
    rejectedFlaggedExplanations: 0,
    rejectedAbstainedOrThin: 0,
    rejectedLowOddsOrProb: 0,
    searchDurationMs: 0,
    realPricedMatches: 0,
    modelFairAvailableMatches: 0,
    latestOddsObservedAt: null,
  };

  // 1. Evaluate Football entries
  if (input.sport === 'football' || input.sport === 'all') {
    for (const entry of footballEntries) {
      const { fixture, context, snapshots, isModeratedOut } = entry;
      if (fixture.verifiedOdds?.observedAt) {
        trackObservedIso(fixture.verifiedOdds.observedAt);
      }
      for (const s of snapshots) {
        trackObservedIso(s.observed_at);
      }
      const evalResult = applyCanonicalTopPick(
        entry.evalResult,
        fixture.writtenExplanation,
        fixture
      );
      if (isModeratedOut) continue;

      const compId = getFixtureCanonicalCompetitionId(fixture).toLowerCase();
      if (compSet && !compSet.has(compId)) continue;
      if (!skipDayFilter && !matchesDayFilter(fixture.kickoffTime, input.day)) continue;

      diagnostics.fixturesScanned++;

      const kickoffMs = Date.parse(fixture.kickoffTime);
      if (
        NON_UPCOMING_STATUSES.has(String(fixture.status || '').toUpperCase()) ||
        !Number.isFinite(kickoffMs) ||
        kickoffMs <= nowMs
      ) {
        continue;
      }
      diagnostics.upcomingFixtures++;

      const homeSamples = context.homeSampleMatches ?? context.sampleSizeMatches ?? 0;
      const awaySamples = context.awaySampleMatches ?? context.sampleSizeMatches ?? 0;
      if (
        fixture.insufficientData ||
        context.insufficientData ||
        homeSamples < 10 ||
        awaySamples < 10 ||
        evalResult.topPick === null ||
        Boolean(evalResult.noRecommendationReason)
      ) {
        diagnostics.rejectedAbstainedOrThin++;
        continue;
      }

      if (flaggedFixtureIds.has(fixture.id)) {
        diagnostics.rejectedFlaggedExplanations++;
        continue;
      }

      const poolPicks: MarketPrediction[] = [];
      const seenCodes = new Set<string>();
      for (const p of [evalResult.topPick, ...(evalResult.rankedOptions || []), ...(evalResult.predictions || [])]) {
        if (!p || !p.marketCode || seenCodes.has(p.marketCode)) continue;
        seenCodes.add(p.marketCode);
        poolPicks.push(p);
      }

      const headlineTop = evalResult.topPick;
      const headlineSummary =
        fixture.writtenExplanation?.oneLineSummary ||
        headlineTop?.writtenExplanation?.oneLineSummary ||
        null;
      const fixturesPickRef = headlineTop
        ? {
            marketCode: headlineTop.marketCode,
            marketName: cleanDisplayText(headlineTop.marketName),
            selection: cleanDisplayText(headlineTop.selection),
            line: headlineTop.line ?? null,
            calibratedProbability:
              Math.round(
                Number(headlineTop.calibratedProbability ?? headlineTop.modelProbability) * 10000
              ) / 10000,
            confidenceTier: headlineTop.confidenceTier,
          }
        : null;

      let matchAddedLeg = false;

      for (const pick of poolPicks) {
        if (isDisabledRecommendationMarket(pick)) continue;
        if (isBothTeamsCardsMarketCode(pick.marketCode) && !isBothTeamsCardsPromoted()) continue;
        if (pick.sanityTripwire) continue;
        if (pick.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY') {
          continue;
        }
        if (
          pick.confidenceTier !== 'HIGH' &&
          pick.confidenceTier !== 'MEDIUM' &&
          pick.confidenceTier !== 'LOW'
        ) {
          continue;
        }

        const isGoalRuns =
          pick.optionType === 'goal_runs' || pick.marketCategory === 'goal_runs';
        const wfMarketFam = getMarketFamily(pick.optionType, pick.marketCode, pick.marketCategory);
        const wfVal = getWalkForwardMarketValidation(fixture.competition?.code, wfMarketFam);
        const passedWalkForward = wfVal ? wfVal.allowed !== false : true;
        const isMultiGoals =
          pick.optionType === 'multi_goals' ||
          pick.optionType === 'team_multi_goals' ||
          pick.optionType === 'first_half_multi_goals' ||
          pick.marketCategory === 'multi_goals';
        const multiGoalsValidated =
          !isMultiGoals || (Boolean(pick.isValidated) && (pick.rankingScore ?? 0) > 0);
        const passedBacktest = !isGoalRuns && passedWalkForward && multiGoalsValidated;

        const abstainLower = String(pick.abstainReason || '').toLowerCase();
        const isHardAbstain = Boolean(
          pick.abstainReason &&
            (abstainLower.includes('insufficient data') ||
              abstainLower.includes('not enough history') ||
              abstainLower.includes('minimum 10 required') ||
              abstainLower.includes('disabled by policy') ||
              abstainLower.includes('walk forward') ||
              abstainLower.includes('walk-forward') ||
              abstainLower.includes('unvalidated') ||
              abstainLower.includes('tightness') ||
              abstainLower.includes('contradicting venue') ||
              abstainLower.includes('adverse form') ||
              abstainLower.includes('confidence tier is low') ||
              abstainLower.includes('recency') ||
              abstainLower.includes('withheld'))
        );
        if (isHardAbstain) continue;
        if (
          pick.qualificationStatus === 'NO_RECOMMENDATION' &&
          (!passedBacktest || pick.confidenceTier === 'LOW')
        ) {
          continue;
        }

        const isSpeculative = Boolean(pick.isSpeculative || isGoalRuns);
        const isRecommendedByFixtures =
          (pick.qualificationStatus === 'QUALIFIED_PROBABILITY' ||
            pick.qualificationStatus === 'QUALIFIED_VALUE') &&
          !isSpeculative &&
          !isGoalRuns &&
          (pick.confidenceTier === 'HIGH' || pick.confidenceTier === 'MEDIUM');

        const marketGroup = mapFootballMarketGroup(pick);
        if (marketSet && !marketSet.has(marketGroup)) {
          continue;
        }

        const modelProbability = Number(
          pick.calibratedProbability ?? pick.modelProbability
        );
        if (!Number.isFinite(modelProbability) || modelProbability < 0.35 || modelProbability >= 0.99) {
          diagnostics.rejectedLowOddsOrProb = (diagnostics.rejectedLowOddsOrProb ?? 0) + 1;
          continue;
        }

        // Strict SSOT: preserve exact confidence tier from Fixtures without silently downgrading.
        const effectiveTier = pick.confidenceTier;

        // Check real bookmaker prices (including derived DC & stale markers) vs model-fair fallback
        const { freshQuotes: resolvedQuotes, hadStaleOnly } =
          input.oddsBasis === 'model_fair'
            ? { freshQuotes: [] as SlipBookmakerQuote[], hadStaleOnly: false }
            : resolveFootballRealQuotes({
                fixture,
                marketCode: pick.marketCode,
                snapshots,
                kickoffMs,
                nowMs,
                maxPriceAgeMinutes,
              });

        if (resolvedQuotes.length > 0) {
          realPricedMatchIds.add(fixture.id);
        }
        modelFairMatchIds.add(fixture.id);

        if (hadStaleOnly) {
          diagnostics.rejectedStalePrices++;
        }

        let decimalOdds: number;
        let oddsSourceType: 'real_bookmaker' | 'model_fair';
        let oddsSourceLabel: 'Bookmaker price' | 'Fair odds (no live price)';
        let minimumRequiredOdds: number | null = null;
        let derivedFrom1X2 = false;
        let isStalePrice = false;
        let bookmakerName: string;
        let observedAt: string | null;
        let priceAgeMinutes: number | null;
        let priceAgeLabel: string;
        let fairProbability: number | null = null;
        let overround: number | null = null;
        let impliedProbability: number | null;
        let marketEdge: number | null;
        let expectedValue: number | null;
        let bookmakerQuotes: SlipBookmakerQuote[] = [];
        let bestQuoteApplied = false;

        if (resolvedQuotes.length > 0) {
          const pickedQuote = selectQuoteForSlip(resolvedQuotes, input.bestPriceComparison);
          decimalOdds = pickedQuote.chosen.decimalOdds;
          oddsSourceType = 'real_bookmaker';
          oddsSourceLabel = 'Bookmaker price';
          derivedFrom1X2 = Boolean(pickedQuote.chosen.derivedFrom1X2);
          isStalePrice = Boolean(pickedQuote.chosen.isStalePrice);
          bookmakerName = pickedQuote.chosen.bookmaker;
          observedAt = pickedQuote.chosen.observedAt;
          priceAgeMinutes = pickedQuote.chosen.ageMinutes;
          priceAgeLabel = pickedQuote.chosen.ageLabel;
          bookmakerQuotes = pickedQuote.exposedQuotes;
          bestQuoteApplied = pickedQuote.bestApplied;
          trackObservedIso(observedAt);

          const demarg = computeFootballMarketDemarginedStats({
            marketCode: pick.marketCode,
            snapshots,
            kickoffMs,
            nowMs,
            maxPriceAgeMinutes,
            chosenQuote: pickedQuote.chosen,
          });
          fairProbability = demarg.fairProbability;
          overround = demarg.overround;
        } else {
          decimalOdds = Math.max(1.03, Math.round((1 / modelProbability) * 1000) / 1000);
          oddsSourceType = 'model_fair';
          oddsSourceLabel = 'Fair odds (no live price)';
          minimumRequiredOdds = decimalOdds;
          bookmakerName = 'Fair odds (no live price)';
          observedAt = null;
          priceAgeMinutes = null;
          priceAgeLabel = 'Fair odds (no live price)';
          fairProbability = Math.round(modelProbability * 10000) / 10000;
          overround = null;
        }

        // Strict SSOT: never overwrite Fixtures calibratedProbability with separate builder math.
        const calibratedProbability = Math.round(modelProbability * 10000) / 10000;

        if (
          !Number.isFinite(calibratedProbability) ||
          calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability ||
          calibratedProbability >= 0.985
        ) {
          diagnostics.rejectedLowOddsOrProb = (diagnostics.rejectedLowOddsOrProb ?? 0) + 1;
          continue;
        }

        if (!Number.isFinite(decimalOdds) || decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) {
          diagnostics.rejectedLowOddsOrProb = (diagnostics.rejectedLowOddsOrProb ?? 0) + 1;
          continue;
        }

        if (oddsSourceType === 'real_bookmaker') {
          impliedProbability = Math.round((1 / decimalOdds) * 10000) / 10000;
          marketEdge = Math.round((calibratedProbability - impliedProbability) * 10000) / 10000;
          expectedValue = Math.round((calibratedProbability * decimalOdds - 1) * 10000) / 10000;
        } else {
          impliedProbability = null;
          marketEdge = null;
          expectedValue = null;
        }

        const isTopPick = Boolean(
          headlineTop &&
            pick.marketCode === headlineTop.marketCode &&
            Math.abs((pick.line ?? 0) - (headlineTop.line ?? 0)) < 0.01
        );

        let oneLineSummaryText = isTopPick && headlineSummary ? headlineSummary : '';
        if (!oneLineSummaryText) {
          const adjustedPickForExpl: MarketPrediction = {
            ...pick,
            calibratedProbability,
            confidenceTier: effectiveTier,
            marketOdds: oddsSourceType === 'real_bookmaker' ? decimalOdds : undefined,
            impliedProbability: impliedProbability ?? undefined,
            expectedValue: expectedValue ?? undefined,
            priceSource: oddsSourceType === 'real_bookmaker' ? bookmakerName : undefined,
          };

          const expl = generateFootballExplanation({
            fixture,
            evaluation: {
              topPick: adjustedPickForExpl,
              predictions: evalResult.predictions,
            },
            context,
          });

          if (!expl.validationPassed) {
            diagnostics.rejectedFlaggedExplanations++;
            continue;
          }
          oneLineSummaryText = expl.oneLineSummary;
        }

        const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
        const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
        const scopedMeta = resolveFootballMarketLabelAndScope({
          marketCode: pick.marketCode,
          rawMarketName: pick.marketName,
          rawSelection: pick.selection,
          homeTeam: homeClean,
          awayTeam: awayClean,
          period: pick.period,
          side: pick.side,
          line: pick.line,
          multiGoalsMeta: pick.multiGoalsMeta,
        });

        const sampleMatchesCount = Math.min(homeSamples, awaySamples);
        const isThinHistory = sampleMatchesCount < 12 || Boolean(context.insufficientData);
        const highUncertainty =
          (pick.uncertaintySpread ?? 0) >= 0.14 ||
          (evalResult.contextEvaluation?.compositeUncertaintyMultiplier ?? 1) >= 1.25;

        const checksPassed =
          typeof pick.scorecardChecksPassed === 'number' ? pick.scorecardChecksPassed : null;
        const checksTotal =
          typeof pick.scorecardTotalChecks === 'number' ? pick.scorecardTotalChecks : null;

        const baseRate = getMarketBaseline(
          pick.marketCode,
          fixture.competition?.code,
          pick.line
        ).baseRate;
        const liftOverBaseRate = Math.round((calibratedProbability - baseRate) * 10000) / 10000;

        candidates.push({
          matchId: fixture.id,
          sport: 'football',
          matchLabel: `${homeClean} vs ${awayClean}`,
          homeTeamId: String(fixture.homeTeam.id || homeClean),
          awayTeamId: String(fixture.awayTeam.id || awayClean),
          homeTeamName: homeClean,
          awayTeamName: awayClean,
          competitionId: compId,
          competitionCode: cleanDisplayText(fixture.competition.code),
          competitionName: cleanDisplayText(fixture.competition.name),
          kickoffTime: fixture.kickoffTime,
          marketCode: pick.marketCode,
          marketGroup,
          marketScope: cleanDisplayText(pick.marketScope || scopedMeta.marketScope),
          marketName: cleanDisplayText(scopedMeta.marketName),
          selection: cleanDisplayText(scopedMeta.selection),
          line: pick.line ?? null,
          decimalOdds,
          oddsSourceType,
          oddsSourceLabel,
          minimumRequiredOdds,
          derivedFrom1X2,
          isStalePrice,
          bookmakerName: cleanDisplayText(bookmakerName),
          observedAt,
          priceAgeMinutes,
          priceAgeLabel: cleanDisplayText(priceAgeLabel),
          calibratedProbability,
          modelProbability: calibratedProbability,
          liftOverBaseRate,
          fairProbability,
          overround,
          probabilitySource: 'model_estimate' as SlipProbabilitySourceType,
          probabilitySourceLabel:
            oddsSourceType === 'model_fair'
              ? 'model estimate, no market price'
              : 'same as fixtures',
          impliedProbability,
          marketEdge,
          expectedValue,
          confidenceTier: effectiveTier,
          isTopPick,
          isAlternate: !isTopPick,
          alternateReason: !isTopPick ? 'Builder pick chosen from all markets for target slip' : null,
          isRecommendedByFixtures,
          isSpeculative,
          isExperimental: isGoalRuns,
          passedBacktest,
          scorecardChecksPassed: checksPassed,
          scorecardTotalChecks: checksTotal,
          rankingScore: typeof pick.rankingScore === 'number' ? pick.rankingScore : null,
          fixturesPickRef,
          isBold: calibratedProbability < 0.60,
          isUltraShort: decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold,
          sampleMatchesCount,
          isThinHistory,
          highUncertainty,
          teamNewsLowered: false,
          teamNewsNote: null,
          oneLineWhy: cleanDisplayText(oneLineSummaryText),
          bookmakerQuotes,
          bestQuoteApplied,
          uncertaintySpread:
            typeof pick.uncertaintySpread === 'number' && Number.isFinite(pick.uncertaintySpread)
              ? pick.uncertaintySpread
              : null,
        });

        matchAddedLeg = true;
        if (oddsSourceType === 'real_bookmaker') diagnostics.realPricedLegs++;
        else diagnostics.modelFairLegs++;
      }

      if (matchAddedLeg) diagnostics.qualifiedMatches++;
    }
  }

  // 2. Evaluate Basketball entries
  if (input.sport === 'basketball' || input.sport === 'all') {
    for (const entry of basketballEntries) {
      const { fixture, evaluation, quotes } = entry;
      for (const q of quotes) {
        trackObservedIso(q.observed_at);
      }
      const compId = getFixtureCanonicalCompetitionId(fixture).toLowerCase();
      if (compSet && !compSet.has(compId)) continue;
      if (!skipDayFilter && !matchesDayFilter(fixture.kickoffTime, input.day)) continue;
      if (marketSet && !marketSet.has('basketball_totals')) continue;

      diagnostics.fixturesScanned++;

      const kickoffMs = Date.parse(fixture.kickoffTime);
      if (
        NON_UPCOMING_STATUSES.has(String(fixture.status || '').toUpperCase()) ||
        !Number.isFinite(kickoffMs) ||
        kickoffMs <= nowMs
      ) {
        continue;
      }
      diagnostics.upcomingFixtures++;

      if (
        evaluation.needsHistory ||
        evaluation.topPick === null ||
        Boolean(evaluation.abstentionReason)
      ) {
        diagnostics.rejectedAbstainedOrThin++;
        continue;
      }

      if (flaggedFixtureIds.has(fixture.id)) {
        diagnostics.rejectedFlaggedExplanations++;
        continue;
      }

      const poolPicks: BasketballPickCandidate[] = [];
      const seenKey = new Set<string>();
      for (const p of [evaluation.topPick, ...(evaluation.picks || [])]) {
        if (!p) continue;
        const k = `${p.marketCode}:${p.line}`;
        if (seenKey.has(k)) continue;
        seenKey.add(k);
        poolPicks.push(p);
      }

      const bbTop = evaluation.topPick;
      const bbHomeClean = cleanDisplayText(displayName(fixture.homeTeam));
      const bbAwayClean = cleanDisplayText(displayName(fixture.awayTeam));
      const bbTopMeta = bbTop
        ? resolveBasketballMarketLabelAndScope({
            marketCategory: bbTop.marketCategory,
            side: bbTop.side,
            rawSelection: bbTop.selection,
            line: bbTop.line,
            homeTeam: bbHomeClean,
            awayTeam: bbAwayClean,
          })
        : null;
      const bbTopTier: 'HIGH' | 'MEDIUM' | 'LOW' =
        bbTop?.tier === 'HIGH' ? 'HIGH' : bbTop?.tier === 'MEDIUM' ? 'MEDIUM' : 'LOW';
      const fixturesPickRef =
        bbTop && bbTopMeta
          ? {
              marketCode: bbTop.marketCode,
              marketName: cleanDisplayText(bbTopMeta.marketName),
              selection: cleanDisplayText(bbTopMeta.selection),
              line: Number.isFinite(bbTop.line) ? bbTop.line : null,
              calibratedProbability: Math.round(Number(bbTop.calibratedProbability) * 10000) / 10000,
              confidenceTier: bbTopTier,
            }
          : null;

      let matchAddedLeg = false;

      for (const pick of poolPicks) {
        if (
          pick.qualificationStatus === 'NO_RECOMMENDATION' ||
          pick.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY'
        ) {
          continue;
        }

        const modelProbability = Number(pick.calibratedProbability);
        if (!Number.isFinite(modelProbability) || modelProbability < 0.35 || modelProbability >= 0.99) {
          diagnostics.rejectedLowOddsOrProb = (diagnostics.rejectedLowOddsOrProb ?? 0) + 1;
          continue;
        }

        const isSpeculative =
          pick.tier === 'SPECULATIVE' || pick.qualificationStatus === 'UNQUALIFIED_MARGINAL';
        const effectiveTier: 'HIGH' | 'MEDIUM' | 'LOW' =
          pick.tier === 'HIGH' ? 'HIGH' : pick.tier === 'MEDIUM' ? 'MEDIUM' : 'LOW';
        const passedBacktest = Boolean(pick.passedBaselineGate);
        const isRecommendedByFixtures =
          pick.qualificationStatus === 'QUALIFIED_PROBABILITY' &&
          !isSpeculative &&
          (effectiveTier === 'HIGH' || effectiveTier === 'MEDIUM');

        const { freshQuotes: resolvedQuotes, hadStaleOnly } =
          input.oddsBasis === 'model_fair'
            ? { freshQuotes: [] as SlipBookmakerQuote[], hadStaleOnly: false }
            : resolveBasketballRealQuotes({
                pick,
                quotes,
                kickoffMs,
                nowMs,
                maxPriceAgeMinutes,
              });

        if (resolvedQuotes.length > 0) {
          realPricedMatchIds.add(fixture.id);
        }
        modelFairMatchIds.add(fixture.id);

        if (hadStaleOnly) {
          diagnostics.rejectedStalePrices++;
        }

        let decimalOdds: number;
        let oddsSourceType: 'real_bookmaker' | 'model_fair';
        let oddsSourceLabel: 'Bookmaker price' | 'Fair odds (no live price)';
        let minimumRequiredOdds: number | null = null;
        let isStalePrice = false;
        let bookmakerName: string;
        let observedAt: string | null;
        let priceAgeMinutes: number | null;
        let priceAgeLabel: string;
        let fairProbability: number | null = null;
        let overround: number | null = null;
        let impliedProbability: number | null;
        let marketEdge: number | null;
        let expectedValue: number | null;
        let bookmakerQuotes: SlipBookmakerQuote[] = [];
        let bestQuoteApplied = false;

        if (resolvedQuotes.length > 0) {
          const pickedQuote = selectQuoteForSlip(resolvedQuotes, input.bestPriceComparison);
          decimalOdds = pickedQuote.chosen.decimalOdds;
          oddsSourceType = 'real_bookmaker';
          oddsSourceLabel = 'Bookmaker price';
          isStalePrice = Boolean(pickedQuote.chosen.isStalePrice);
          bookmakerName = pickedQuote.chosen.bookmaker;
          observedAt = pickedQuote.chosen.observedAt;
          priceAgeMinutes = pickedQuote.chosen.ageMinutes;
          priceAgeLabel = pickedQuote.chosen.ageLabel;
          bookmakerQuotes = pickedQuote.exposedQuotes;
          bestQuoteApplied = pickedQuote.bestApplied;
          trackObservedIso(observedAt);

          const demarg = computeBasketballDemarginedStats({
            pick,
            quotes,
            kickoffMs,
            nowMs,
            maxPriceAgeMinutes,
            chosenQuote: pickedQuote.chosen,
          });
          fairProbability = demarg.fairProbability;
          overround = demarg.overround;
        } else {
          decimalOdds = Math.max(1.03, Math.round((1 / modelProbability) * 1000) / 1000);
          oddsSourceType = 'model_fair';
          oddsSourceLabel = 'Fair odds (no live price)';
          minimumRequiredOdds = decimalOdds;
          bookmakerName = 'Fair odds (no live price)';
          observedAt = null;
          priceAgeMinutes = null;
          priceAgeLabel = 'Fair odds (no live price)';
          fairProbability = Math.round(modelProbability * 10000) / 10000;
          overround = null;
        }

        // Strict SSOT: preserve exact Basketball calibrated probability from Fixtures / bb_picks.
        const calibratedProbability = Math.round(modelProbability * 10000) / 10000;

        if (
          !Number.isFinite(calibratedProbability) ||
          calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability ||
          calibratedProbability >= 0.985
        ) {
          diagnostics.rejectedLowOddsOrProb = (diagnostics.rejectedLowOddsOrProb ?? 0) + 1;
          continue;
        }

        if (!Number.isFinite(decimalOdds) || decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) {
          diagnostics.rejectedLowOddsOrProb = (diagnostics.rejectedLowOddsOrProb ?? 0) + 1;
          continue;
        }

        if (oddsSourceType === 'real_bookmaker') {
          impliedProbability = Math.round((1 / decimalOdds) * 10000) / 10000;
          marketEdge = Math.round((calibratedProbability - impliedProbability) * 10000) / 10000;
          expectedValue = Math.round((calibratedProbability * decimalOdds - 1) * 10000) / 10000;
        } else {
          impliedProbability = null;
          marketEdge = null;
          expectedValue = null;
        }

        const isTopPick = Boolean(
          bbTop &&
            pick.marketCode === bbTop.marketCode &&
            Math.abs((bbTop.line ?? pick.line) - pick.line) < 0.01
        );

        const adjustedPickForExpl: BasketballPickCandidate = {
          ...pick,
          calibratedProbability,
          tier: pick.tier,
          marketOdds: oddsSourceType === 'real_bookmaker' ? decimalOdds : null,
          impliedProbability,
          expectedValue,
          isModelLine: oddsSourceType !== 'real_bookmaker',
          priceSource:
            oddsSourceType === 'real_bookmaker'
              ? bookmakerName
              : 'model estimate, no market price',
        };

        const expl = generateBasketballExplanation({
          fixture,
          evaluation,
          activePickOverride: adjustedPickForExpl,
        });

        if (!expl.validationPassed) {
          diagnostics.rejectedFlaggedExplanations++;
          continue;
        }

        const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
        const awayClean = cleanDisplayText(displayName(fixture.awayTeam));

        const scopedBb = resolveBasketballMarketLabelAndScope({
          marketCode: pick.marketCode,
          marketCategory: pick.marketCategory,
          side: pick.side,
          rawSelection: pick.selection,
          line: pick.line,
          homeTeam: homeClean,
          awayTeam: awayClean,
        });

        const bbMinGames = Math.min(
          evaluation.projection?.homeGamesPlayed ?? 15,
          evaluation.projection?.awayGamesPlayed ?? 15
        );
        const bbIsThinHistory = evaluation.needsHistory || bbMinGames < 12;
        const bbHighUncertainty =
          pick.modelConfidence === 'LOW' ||
          (evaluation.projection?.gameTotalStd ?? 0) >= 22;

        candidates.push({
          matchId: fixture.id,
          sport: 'basketball',
          matchLabel: `${homeClean} vs ${awayClean}`,
          homeTeamId: String(fixture.homeTeam.id || homeClean),
          awayTeamId: String(fixture.awayTeam.id || awayClean),
          homeTeamName: homeClean,
          awayTeamName: awayClean,
          competitionId: compId,
          competitionCode: cleanDisplayText(fixture.competition.code),
          competitionName: cleanDisplayText(fixture.competition.name),
          kickoffTime: fixture.kickoffTime,
          marketCode: pick.marketCode,
          marketGroup: 'basketball_totals',
          marketScope: cleanDisplayText(pick.marketScope || scopedBb.marketScope),
          marketName: cleanDisplayText(scopedBb.marketName),
          selection: cleanDisplayText(scopedBb.selection),
          line: Number.isFinite(pick.line) ? pick.line : null,
          decimalOdds,
          oddsSourceType,
          oddsSourceLabel,
          minimumRequiredOdds,
          derivedFrom1X2: false,
          isStalePrice,
          bookmakerName: cleanDisplayText(bookmakerName),
          observedAt,
          priceAgeMinutes,
          priceAgeLabel: cleanDisplayText(priceAgeLabel),
          calibratedProbability,
          modelProbability: calibratedProbability,
          liftOverBaseRate: Math.round((calibratedProbability - 0.5) * 10000) / 10000,
          fairProbability,
          overround,
          probabilitySource: 'model_estimate' as SlipProbabilitySourceType,
          probabilitySourceLabel:
            oddsSourceType === 'model_fair'
              ? 'model estimate, no market price'
              : 'same as fixtures',
          impliedProbability,
          marketEdge,
          expectedValue,
          confidenceTier: effectiveTier,
          isTopPick,
          isAlternate: !isTopPick,
          alternateReason: !isTopPick ? 'Builder pick chosen from all markets for target slip' : null,
          isRecommendedByFixtures,
          isSpeculative,
          isExperimental: false,
          passedBacktest,
          scorecardChecksPassed: null,
          scorecardTotalChecks: null,
          rankingScore: null,
          fixturesPickRef,
          isBold: calibratedProbability < 0.60,
          isUltraShort: decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold,
          sampleMatchesCount: bbMinGames,
          isThinHistory: bbIsThinHistory,
          highUncertainty: bbHighUncertainty,
          teamNewsLowered: false,
          teamNewsNote: null,
          oneLineWhy: cleanDisplayText(expl.oneLineSummary),
          bookmakerQuotes,
          bestQuoteApplied,
          uncertaintySpread:
            pick.modelConfidence === 'LOW'
              ? 0.08
              : (evaluation.projection?.gameTotalStd ?? 0) >= 22
              ? 0.065
              : 0.04,
        });

        matchAddedLeg = true;
        if (oddsSourceType === 'real_bookmaker') diagnostics.realPricedLegs++;
        else diagnostics.modelFairLegs++;
      }

      if (matchAddedLeg) diagnostics.qualifiedMatches++;
    }
  }

  diagnostics.candidateLegs = candidates.length;
  diagnostics.realPricedMatches = realPricedMatchIds.size;
  diagnostics.modelFairAvailableMatches = modelFairMatchIds.size;
  diagnostics.latestOddsObservedAt = Number.isFinite(latestObservedMs)
    ? new Date(latestObservedMs).toISOString()
    : null;
  return { candidates, diagnostics };
}

function getDayUtcBounds(day: SlipDayFilter, nowMs: number): { startIso: string; endIso: string } {
  const baseDate = new Date(nowMs);
  const dayOffset = day === 'tomorrow' ? 1 : 0;
  const startMs =
    Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()) +
    dayOffset * 86_400_000;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(startMs + 86_400_000).toISOString(),
  };
}

function inferTierFromStoredBoardEntry(
  entry: MarketBoardEntry,
  bundle: StoredFootballPickBundle,
  context: FixtureContext
): ConfidenceTier {
  if (entry.confidenceTier === 'HIGH' || entry.confidenceTier === 'MEDIUM' || entry.confidenceTier === 'LOW') {
    return entry.confidenceTier;
  }

  const expl = bundle.writtenExplanation;
  const storedTop = expl?.reasoning?.topPick;
  if (storedTop?.marketCode === entry.marketCode && storedTop.confidenceTier) {
    return storedTop.confidenceTier as ConfidenceTier;
  }

  const matchedAlt = expl?.alternates?.find((a) => a.marketCode === entry.marketCode);
  if (matchedAlt?.confidenceTier) {
    return matchedAlt.confidenceTier;
  }

  const calProb = Number(entry.calibratedProbability ?? 0);
  const topReasonLower = String(storedTop?.confidenceReason || '').toLowerCase();
  const topStructuralLow =
    (storedTop?.confidenceTier === 'LOW' || expl?.confidenceTier === 'LOW') &&
    (topReasonLower.includes('limited history') ||
      topReasonLower.includes('data coverage') ||
      topReasonLower.includes('uncertainty cap') ||
      topReasonLower.includes('active match risk flags') ||
      topReasonLower.includes('active risk flags'));

  if (topStructuralLow) {
    return 'LOW';
  }
  return calProb >= 0.72 ? 'HIGH' : calProb >= 0.56 ? 'MEDIUM' : 'LOW';
}

export function reconstructFootballEvalFromStoredBundle(
  fixture: Fixture,
  context: FixtureContext,
  bundle: StoredFootballPickBundle
): EvaluatedFixtureResult | null {
  const baseContextEval: ContextEvaluationResult = {
    stateTags: context.stateTags || [],
    lineupStatus: context.lineupConfirmed ? 'confirmed' : 'pre-lineup',
    activeFactors: [],
    missingFactors: [],
    compositeUncertaintyMultiplier:
      typeof context.uncertaintyScore === 'number' && context.uncertaintyScore >= 0.085
        ? 1.25
        : 1.0,
    dataQualityScore:
      typeof context.dataCoverageScore === 'number' ? context.dataCoverageScore : 0.8,
    factorContributionsByMarket: {},
    correlationWarnings: [],
  };

  const expl = bundle.writtenExplanation;
  if (!expl) {
    if (bundle.noRecommendationReason) {
      return {
        predictions: [],
        topPick: null,
        noRecommendationReason: bundle.noRecommendationReason,
        rankedOptions: [],
        contextEvaluation: baseContextEval,
      };
    }
    return null;
  }

  const status = expl.reasoning?.status;
  if (status === 'abstain' || status === 'thin_history' || !expl.activePickMarketCode) {
    return {
      predictions: [],
      topPick: null,
      noRecommendationReason:
        bundle.noRecommendationReason ||
        expl.reasoning?.reason ||
        'No qualified pick',
      rankedOptions: [],
      contextEvaluation: baseContextEval,
    };
  }

  const board = expl.marketBoard;
  if (!Array.isArray(board) || board.length === 0) {
    return null;
  }

  const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
  const awayClean = cleanDisplayText(displayName(fixture.awayTeam));
  const storedTop = expl.reasoning?.topPick;

  const predictions: MarketPrediction[] = [];
  for (const entry of board) {
    if (!entry || !entry.marketCode) continue;
    const calProb = Number(entry.calibratedProbability);
    if (!Number.isFinite(calProb) || calProb <= 0) continue;

    const optionType = (entry.optionType || 'over_under_goals') as SupportedOptionType;
    const marketCategory = (entry.marketCategory || 'total_goals') as MarketCategory;
    const isTop = Boolean(entry.isTopPick || expl.activePickMarketCode === entry.marketCode);
    const tier = inferTierFromStoredBoardEntry(entry, bundle, context);
    const isGoalRuns = optionType === 'goal_runs' || marketCategory === 'goal_runs';
    const isValidated =
      typeof entry.isValidated === 'boolean'
        ? entry.isValidated
        : !isGoalRuns && Boolean(entry.recommended);

    predictions.push({
      id: `${fixture.id}_${entry.marketCode}`,
      fixtureId: fixture.id,
      marketCode: entry.marketCode,
      optionType,
      marketCategory,
      marketFamily: getMarketFamily(optionType, entry.marketCode, marketCategory),
      marketScope: entry.marketScope ? cleanDisplayText(entry.marketScope) : undefined,
      marketName: cleanDisplayText(entry.marketName || entry.marketCode),
      selection: cleanDisplayText(entry.selection || ''),
      line:
        typeof entry.line === 'number'
          ? entry.line
          : isTop && typeof storedTop?.line === 'number'
          ? storedTop.line
          : undefined,
      period:
        isTop && storedTop?.period
          ? storedTop.period
          : entry.marketCode.startsWith('FH_')
          ? 'FIRST_HALF'
          : 'REGULAR_TIME',
      settlementRule: cleanDisplayText(entry.selection || ''),
      modelProbability: Number(calProb.toFixed(4)),
      rawModelProbability:
        isTop && typeof storedTop?.rawProbability === 'number'
          ? Number(storedTop.rawProbability.toFixed(4))
          : Number(calProb.toFixed(4)),
      calibratedProbability: Number(calProb.toFixed(4)),
      baselineProbability: Number(calProb.toFixed(4)),
      edgeOverBaseline: 0,
      isValidated,
      validationStatus: isValidated ? 'validated' : 'unvalidated',
      riskTier: tier === 'HIGH' ? 'SAFE' : tier === 'MEDIUM' ? 'MODERATE' : 'RISKY',
      confidenceTier: tier,
      confidenceScore: Math.round(calProb * 100),
      confidenceReason: isTop ? storedTop?.confidenceReason : undefined,
      plainEnglishReason: cleanDisplayText(
        isTop
          ? expl.oneLineSummary
          : `${homeClean} vs ${awayClean}: ${entry.selection}`
      ),
      isTopPick: isTop,
      isSpeculative:
        isGoalRuns ||
        Boolean(entry.isExperimental) ||
        entry.reasonNotRecommended === 'disabled by policy' ||
        entry.reasonNotRecommended === 'not enough history' ||
        entry.reasonNotRecommended === 'no data for this market',
      experimentalLabel: entry.experimentalLabel,
      headlineSelectionReason: isTop ? expl.headlineSelectionReason : undefined,
      modelConfidence: tier === 'HIGH' ? 'HIGH' : tier === 'MEDIUM' ? 'MODERATE' : 'LOW',
      qualificationStatus: entry.recommended ? 'QUALIFIED_PROBABILITY' : 'PROBABILITY_ANALYSIS_ONLY',
      rankingScore: Number((calProb * 100).toFixed(2)),
      settlementStatus: 'PENDING',
      evidenceTier:
        tier === 'HIGH' ? 'Tier 2: High Probability' : 'Tier 3: Qualified Probability',
      dataQualityScore: 0.85,
      isProbabilityBasedAnalysis: true,
      stateTags: context.stateTags || [],
      lineupStatus: context.lineupConfirmed ? 'confirmed' : 'pre-lineup',
      topFactorContributions: [],
      writtenExplanation: isTop ? expl : undefined,
    });
  }

  const topPick =
    predictions.find((p) => p.marketCode === expl.activePickMarketCode) ||
    predictions.find((p) => p.isTopPick) ||
    null;

  return {
    predictions,
    topPick,
    rankedOptions: predictions,
    contextEvaluation: baseContextEval,
  };
}

function getCandidateDateKey(day: SlipDayFilter, nowMs: number): string {
  const baseDate = new Date(nowMs);
  const dayOffset = day === 'tomorrow' ? 1 : 0;
  const target = new Date(
    Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()) +
      dayOffset * 86_400_000
  );
  return target.toISOString().slice(0, 10);
}

function filterPrecomputedCandidates(params: {
  allCandidates: SlipCandidateLeg[];
  input: CandidateBuilderInput;
  nowMs: number;
  flaggedFixtureIds?: Set<string>;
}): CandidateBuildOutput {
  const { allCandidates, input, nowMs, flaggedFixtureIds } = params;
  const maxPriceAgeMinutes =
    input.maxPriceAgeMinutes ?? SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes;
  const compSet = normalizeCompetitionFilterSet(input.competitionIds || []);
  const marketSet =
    input.markets && input.markets.length > 0 ? new Set<SlipMarketGroupKey>(input.markets) : null;

  const filtered: SlipCandidateLeg[] = [];
  const upcomingMatchIds = new Set<string>();
  const qualifiedMatchIds = new Set<string>();
  const realMatchIds = new Set<string>();
  const fairMatchIds = new Set<string>();
  let realPricedLegs = 0;
  let modelFairLegs = 0;
  let rejectedStalePrices = 0;
  let latestObservedMs = -Infinity;

  for (const rawLeg of allCandidates) {
    if (input.sport !== 'all' && rawLeg.sport !== input.sport) continue;
    if (compSet && !compSet.has(rawLeg.competitionId.toLowerCase())) continue;
    if (!matchesDayFilter(rawLeg.kickoffTime, input.day)) continue;
    if (flaggedFixtureIds && flaggedFixtureIds.has(rawLeg.matchId)) continue;

    const kickoffMs = Date.parse(rawLeg.kickoffTime);
    if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) continue;
    upcomingMatchIds.add(rawLeg.matchId);

    if (marketSet && !marketSet.has(rawLeg.marketGroup)) continue;

    let leg = rawLeg;
    if (leg.oddsSourceType === 'real_bookmaker') {
      if (leg.observedAt) {
        const obsMs = Date.parse(leg.observedAt);
        if (Number.isFinite(obsMs) && obsMs <= nowMs + 120_000 && obsMs > latestObservedMs) {
          latestObservedMs = obsMs;
        }
        const fresh = isPriceFresh(leg.observedAt, kickoffMs, nowMs, maxPriceAgeMinutes);
        const ageInfo = formatPriceAgeLabel(leg.observedAt, nowMs);
        if (!fresh) {
          rejectedStalePrices++;
        }
        leg = {
          ...leg,
          oddsSourceLabel: 'Bookmaker price',
          minimumRequiredOdds: null,
          priceAgeMinutes: ageInfo.ageMinutes,
          priceAgeLabel: ageInfo.label,
          isStalePrice: !fresh,
        };
      } else {
        leg = {
          ...leg,
          oddsSourceLabel: 'Bookmaker price',
          minimumRequiredOdds: null,
        };
      }
      realMatchIds.add(leg.matchId);
      realPricedLegs++;
    } else {
      const minOdds =
        leg.minimumRequiredOdds ??
        Math.max(1.03, Math.round((1 / leg.calibratedProbability) * 1000) / 1000);
      leg = {
        ...leg,
        oddsSourceLabel: 'Fair odds (no live price)',
        minimumRequiredOdds: minOdds,
        bookmakerName: 'Fair odds (no live price)',
        priceAgeLabel: 'Fair odds (no live price)',
      };
      modelFairLegs++;
    }

    fairMatchIds.add(leg.matchId);
    qualifiedMatchIds.add(leg.matchId);
    filtered.push(leg);
  }

  return {
    candidates: filtered,
    diagnostics: {
      fixturesScanned: upcomingMatchIds.size,
      upcomingFixtures: upcomingMatchIds.size,
      qualifiedMatches: qualifiedMatchIds.size,
      candidateLegs: filtered.length,
      realPricedLegs,
      modelFairLegs,
      rejectedStalePrices,
      rejectedFlaggedExplanations: 0,
      rejectedAbstainedOrThin: 0,
      rejectedLowOddsOrProb: 0,
      searchDurationMs: 0,
      realPricedMatches: realMatchIds.size,
      modelFairAvailableMatches: fairMatchIds.size,
      latestOddsObservedAt: Number.isFinite(latestObservedMs)
        ? new Date(latestObservedMs).toISOString()
        : null,
    },
  };
}

async function computeUnfilteredCandidatePoolForDay(params: {
  day: SlipDayFilter;
  oddsBasis: SlipOddsBasis;
  bestPriceComparison: boolean;
  maxPriceAgeMinutes?: number;
  nowMs: number;
  candidateDeadlineMs?: number;
}): Promise<{ output: CandidateBuildOutput; partialResults: boolean }> {
  const { day, oddsBasis, bestPriceComparison, maxPriceAgeMinutes, nowMs } = params;
  const nowIso = new Date(nowMs).toISOString();
  const dayBounds = getDayUtcBounds(day, nowMs);
  const candidateDeadlineMs = params.candidateDeadlineMs ?? Infinity;

  const footballEntries: EvaluatedFootballSlateEntry[] = [];
  const basketballEntries: EvaluatedBasketballSlateEntry[] = [];

  const fetchUpcomingDayFootball = async (): Promise<Fixture[]> => {
    if (!isSupabaseConfigured || !supabase) return [];
    const { data, error } = await supabase
      .from('fixtures')
      .select(
        'id, provider_id, competition_id, competition_code, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, venue, referee, source, updated_at, payload_json'
      )
      .neq('competition_id', 'comp_nba')
      .gte('kickoff_time', dayBounds.startIso)
      .lt('kickoff_time', dayBounds.endIso)
      .gt('kickoff_time', nowIso)
      .in('status', ['TIMED', 'SCHEDULED'])
      .order('kickoff_time', { ascending: true })
      .limit(250);

    if (error) {
      throw new Error(`Database error loading upcoming fixtures: ${error.message}`);
    }

    const fixtures: Fixture[] = [];
    for (const row of data || []) {
      const mapped = mapDbRowToFixture(row);
      if (!mapped || mapped.sport === 'basketball') continue;
      if (NON_UPCOMING_STATUSES.has(String(mapped.status || '').toUpperCase())) continue;
      const kMs = Date.parse(mapped.kickoffTime);
      if (!Number.isFinite(kMs) || kMs <= nowMs) continue;
      if (!matchesDayFilter(mapped.kickoffTime, day)) continue;
      fixtures.push(mapped);
    }
    return fixtures;
  };

  const [flaggedFixtureIds, upcomingFootball] = await Promise.all([
    getFlaggedExplanationFixtureIds(),
    fetchUpcomingDayFootball(),
  ]);

  if (upcomingFootball.length > 0) {
    const fixtureIds = upcomingFootball.map((f) => f.id);
    const [pickBundles, quotesByMatch] = await Promise.all([
      loadStoredFootballPicksBatch(fixtureIds),
      matchesStore.getBookmakerQuotesForMatches(fixtureIds),
      matchesStore.preloadForFixtures(upcomingFootball),
    ]);

    const orderedFootball = [...upcomingFootball].sort((a, b) => {
      const hasPickA = pickBundles.has(a.id) ? 1 : 0;
      const hasPickB = pickBundles.has(b.id) ? 1 : 0;
      if (hasPickB !== hasPickA) return hasPickB - hasPickA;
      const hasPriceA =
        (quotesByMatch[a.id]?.length || 0) > 0 || Boolean(a.verifiedOdds?.observedAt) ? 1 : 0;
      const hasPriceB =
        (quotesByMatch[b.id]?.length || 0) > 0 || Boolean(b.verifiedOdds?.observedAt) ? 1 : 0;
      if (hasPriceB !== hasPriceA) return hasPriceB - hasPriceA;
      return Date.parse(a.kickoffTime) - Date.parse(b.kickoffTime);
    });

    for (const fixture of orderedFootball) {
      const bundle = pickBundles.get(fixture.id);
      const isModeratedOut = Boolean(bundle?.isHidden || bundle?.voidedReason);
      const snapshots = quotesByMatch[fixture.id] || [];
      const stats = getFixtureStatistics(fixture);
      const context = buildFixtureContextFromStats(fixture, stats);

      const evalResult: EvaluatedFixtureResult =
        (bundle ? reconstructFootballEvalFromStoredBundle(fixture, context, bundle) : null) ?? {
          predictions: [],
          topPick: null,
          noRecommendationReason: bundle?.noRecommendationReason || 'Fixtures pick not stored yet',
          rankedOptions: [],
          contextEvaluation: {
            stateTags: context.stateTags || [],
            lineupStatus: context.lineupConfirmed ? 'confirmed' : 'pre-lineup',
            activeFactors: [],
            missingFactors: [],
            compositeUncertaintyMultiplier: 1.0,
            dataQualityScore: context.dataCoverageScore ?? 0.8,
            factorContributionsByMarket: {},
            correlationWarnings: [],
          },
        };

      const withCanonical =
        bundle?.writtenExplanation
          ? applyCanonicalTopPick(evalResult, bundle.writtenExplanation, fixture)
          : fixture.writtenExplanation
          ? applyCanonicalTopPick(evalResult, fixture.writtenExplanation, fixture)
          : evalResult;

      footballEntries.push({
        fixture,
        context,
        evalResult: withCanonical,
        snapshots,
        isModeratedOut,
      });
    }
  }

  if (Date.now() < candidateDeadlineMs) {
    const bb = await getBasketballFixturesAndEvaluations({
      status: 'SCHEDULED',
      day,
    });

    const bbGameIds = bb.fixtures.map((f) => f.id);
    const bbQuotesByGame = new Map<string, BbOddsQuote[]>();

    if (bbGameIds.length > 0 && isSupabaseConfigured && supabase) {
      for (const idChunk of chunkArray(bbGameIds, 200)) {
        const { data: oddsRows, error: bbOddsErr } = await supabase
          .from('bb_odds_snapshots')
          .select('id, game_id, league, market_category, side, line, over_odds, under_odds, bookmaker, observed_at, source')
          .in('game_id', idChunk);
        if (bbOddsErr) {
          throw new Error(`Database error loading basketball odds: ${bbOddsErr.message}`);
        }
        for (const r of oddsRows || []) {
          const gid = String(r.game_id || '');
          if (!gid) continue;
          const q: BbOddsQuote = {
            id: String(r.id),
            game_id: gid,
            league: r.league,
            market_category: r.market_category,
            side: r.side || 'game',
            line: Number(r.line),
            over_odds:
              r.over_odds !== null && r.over_odds !== undefined ? Number(r.over_odds) : null,
            under_odds:
              r.under_odds !== null && r.under_odds !== undefined ? Number(r.under_odds) : null,
            bookmaker: String(r.bookmaker || 'Bookmaker'),
            observed_at: String(r.observed_at || ''),
          };
          const arr = bbQuotesByGame.get(gid) || [];
          arr.push(q);
          bbQuotesByGame.set(gid, arr);
        }
      }
    }

    for (const fixture of bb.fixtures) {
      const evaluation = bb.evaluationsById[fixture.id];
      if (!evaluation) continue;
      basketballEntries.push({
        fixture,
        evaluation,
        quotes: bbQuotesByGame.get(fixture.id) || [],
      });
    }
  }

  const output = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day,
      sport: 'all',
      competitionIds: [],
      markets: [],
      oddsBasis,
      bestPriceComparison,
      maxPriceAgeMinutes,
      nowMs,
    },
    footballEntries,
    basketballEntries,
    flaggedFixtureIds,
  });

  return { output, partialResults: false };
}

/**
 * Precomputes and stores daily candidate legs in `daily_slip_candidates`
 * so Slip Builder requests read precomputed candidate pools without live model runs.
 */
export async function precomputeDailySlipCandidates(options?: {
  days?: SlipDayFilter[];
  nowMs?: number;
}): Promise<{ rowsStored: number; daysProcessed: number }> {
  const nowMs = options?.nowMs ?? Date.now();
  const days = options?.days ?? (['today', 'tomorrow'] as SlipDayFilter[]);
  const bases: SlipOddsBasis[] = ['real', 'model_fair'];
  let rowsStored = 0;

  for (const day of days) {
    const candidateDate = getCandidateDateKey(day, nowMs);
    for (const oddsBasis of bases) {
      try {
        const { output } = await computeUnfilteredCandidatePoolForDay({
          day,
          oddsBasis,
          bestPriceComparison: false,
          nowMs,
        });
        const stored = await upsertDailySlipCandidates({
          candidateDate,
          oddsBasis,
          bestPriceComparison: false,
          candidates: output.candidates,
          computedAt: new Date(nowMs).toISOString(),
        });
        rowsStored += stored;
      } catch {
        // Non-fatal per basis
      }
    }
  }

  return { rowsStored, daysProcessed: days.length };
}

/**
 * Reads upcoming candidate legs from the precomputed daily table (`daily_slip_candidates`)
 * when fresh, avoiding live fixture/model evaluation on build requests (<2s budget).
 */
export async function loadAndBuildSlipCandidates(
  input: CandidateBuilderInput
): Promise<CandidateBuildOutput> {
  const nowMs = input.nowMs ?? Date.now();
  const compSet = normalizeCompetitionFilterSet(input.competitionIds || []);
  const compKey = compSet && compSet.size > 0 ? Array.from(compSet).sort().join(',') : 'all';
  const marketsKey =
    input.markets && input.markets.length > 0 ? [...input.markets].sort().join(',') : 'all';
  const candidateCacheKey = `slip_candidates_pool:v4:${input.day}:${input.sport}:${compKey}:${marketsKey}:${input.oddsBasis}:${input.bestPriceComparison ? 1 : 0}:${input.maxPriceAgeMinutes ?? 'def'}`;

  if (!input.nowMs) {
    const cachedPool = await serverCache.get<CandidateBuildOutput>(candidateCacheKey);
    if (cachedPool) {
      return filterPrecomputedCandidates({
        allCandidates: cachedPool.candidates,
        input,
        nowMs,
      });
    }
  }

  const candidateDate = getCandidateDateKey(input.day, nowMs);

  // Primary fast path: precomputed daily table (`daily_slip_candidates`)
  const precomputed = await readDailySlipCandidates({
    candidateDate,
    oddsBasis: input.oddsBasis,
    bestPriceComparison: false,
    maxStalenessMinutes: 20,
    nowMs,
  });

  if (precomputed) {
    const flaggedIds = await getFlaggedExplanationFixtureIds();
    const out = filterPrecomputedCandidates({
      allCandidates: precomputed.candidates,
      input,
      nowMs,
      flaggedFixtureIds: flaggedIds,
    });
    if (!input.nowMs && out.candidates.length > 0) {
      await serverCache.set(candidateCacheKey, out, 120);
    }
    return out;
  }

  // Cold-start fallback: compute once for the day, persist into daily_slip_candidates, then filter
  const { output: unfilteredPool } = await computeUnfilteredCandidatePoolForDay({
    day: input.day,
    oddsBasis: input.oddsBasis,
    bestPriceComparison: input.bestPriceComparison,
    maxPriceAgeMinutes: input.maxPriceAgeMinutes,
    nowMs,
    candidateDeadlineMs: input.candidateDeadlineMs,
  });

  if (unfilteredPool.candidates.length > 0) {
    void upsertDailySlipCandidates({
      candidateDate,
      oddsBasis: input.oddsBasis,
      bestPriceComparison: false,
      candidates: unfilteredPool.candidates,
      computedAt: new Date(nowMs).toISOString(),
    }).catch(() => {});
  }

  const filtered = filterPrecomputedCandidates({
    allCandidates: unfilteredPool.candidates,
    input,
    nowMs,
  });

  // Preserve granular diagnostic rejection counts on cold compute
  filtered.diagnostics.fixturesScanned = Math.max(
    filtered.diagnostics.fixturesScanned,
    unfilteredPool.diagnostics.fixturesScanned
  );
  filtered.diagnostics.rejectedFlaggedExplanations =
    unfilteredPool.diagnostics.rejectedFlaggedExplanations;
  filtered.diagnostics.rejectedAbstainedOrThin =
    unfilteredPool.diagnostics.rejectedAbstainedOrThin;
  filtered.diagnostics.rejectedLowOddsOrProb =
    unfilteredPool.diagnostics.rejectedLowOddsOrProb;
  filtered.diagnostics.rejectedStalePrices = Math.max(
    filtered.diagnostics.rejectedStalePrices,
    unfilteredPool.diagnostics.rejectedStalePrices
  );

  if (!input.nowMs && filtered.candidates.length > 0) {
    await serverCache.set(candidateCacheKey, filtered, 120);
  }
  return filtered;
}

