import type { SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';
import {
  BOLD_LEG_CONFIG,
  getMaxLegsForTargetOdds,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
} from '@/lib/tiers';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { SLIP_MODEL_CONFIG } from './slipModelConfig';
import {
  addBoldLegToSlip,
  buildSlipObject,
  computeCalibratedSlipProbabilityFromRows,
  formatOddsNumber,
  pickBestBoldLegToAdd,
  removeBoldLegsFromSlip,
  roundOdds,
  validateSlipAgainstFilters,
} from './slipProbability';
import type {
  BuiltSlip,
  SlipBuildRequest,
  SlipCalibrationLegRow,
  SlipCandidateLeg,
  SlipLegCountOption,
  SlipMinTierFilter,
} from './types';

export {
  addBoldLegToSlip,
  buildSlipObject,
  pickBestBoldLegToAdd,
  removeBoldLegsFromSlip,
  validateSlipAgainstFilters,
};

export interface SlipSearchOptions {
  targetOdds: number;
  maxLegs?: number;
  style?: SlipBuildStyle;
  riskLevel?: SlipRiskLevel;
  minTier?: SlipMinTierFilter;
  includeLowTier?: boolean;
  toleranceRatio?: number;
  maxSameLeagueLegs?: number;
  maxResults?: number;
  beamWidth?: number;
  nowIso?: string;
  calibrationRows?: SlipCalibrationLegRow[];
  allowClosestFallback?: boolean;
  selectionScope?: 'builder' | 'fixtures_only';
  filterValidationRequest?: Pick<
    SlipBuildRequest,
    'day' | 'sport' | 'competitionIds' | 'markets' | 'oddsBasis' | 'minTier' | 'includeLowTier' | 'riskLevel' | 'maxPriceAgeMinutes'
  >;
  skipDayFilterInValidation?: boolean;
  timeBudgetMs?: number;
}

export interface SlipSearchResultWithStats {
  slips: BuiltSlip[];
  bestByLegCount?: SlipLegCountOption[];
  bandTradeoffText?: string | null;
  combinationsInBand: number;
  eligibleMatches: number;
  eligibleLegs: number;
  rejectedByRiskOrTier: number;
  tierExcludedMatches?: number;
  riskExcludedMatches?: number;
  widenedHigherPriceUsed?: boolean;
  usedClosestFallback: boolean;
  maxReachableOdds: number | null;
  maxReachableLegs: number;
  maxReachableMessage: string | null;
  boldCandidates: SlipCandidateLeg[];
  timedOut?: boolean;
}

interface SearchState {
  legs: SlipCandidateLeg[];
  compLowers: string[];
  marketUppers: string[];
  days: string[];
  combinedOdds: number;
  logOdds: number;
  combinedProb: number;
  logProb: number;
  under60Count: number;
  realPricedCount: number;
  modelFairCount: number;
  overroundSum: number;
  overroundCount: number;
  ultraShortCount: number;
  ultraShortWorthwhile: boolean;
  extraLeagueDayPairs: number;
  extraFavPairs: number;
  extraOverPairs: number;
  corrMultiplier: number;
}

const CORR_PAIR_MULT = SLIP_MODEL_CONFIG.sameLeagueSameDayCorrelation?.perPairDiscountMultiplier ?? 0.985;
const CORR_FAV_MULT = SLIP_MODEL_CONFIG.sameLeagueSameDayCorrelation?.favoritePairDiscountMultiplier ?? 0.985;
const MAX_SAME_LEAGUE_IDENTICAL_MARKET = 2;

function isOverBttsLeg(leg: SlipCandidateLeg): boolean {
  return leg.marketGroup === 'btts' || leg.marketCode.startsWith('TOTAL_GOALS_O');
}

function getMarketCountCapForLegCount(legsCount: number): number {
  if (legsCount <= 3) return 1;
  return Math.max(1, Math.floor(legsCount * 0.30 + 1e-9));
}

function passesCompletedVarietyCaps(
  state: Pick<SearchState, 'legs' | 'compLowers' | 'marketUppers'>,
  enforceMarketShareCap: boolean,
  enforceLeagueMarketCap: boolean
): boolean {
  if (!enforceMarketShareCap && !enforceLeagueMarketCap) return true;
  const n = state.legs.length;
  const maxSameMarket = enforceMarketShareCap ? getMarketCountCapForLegCount(n) : n + 1;

  for (let i = 0; i < n; i++) {
    const mktI = state.marketUppers[i];
    const compI = state.compLowers[i];
    let mCount = 1;
    let lmCount = 1;
    for (let j = i + 1; j < n; j++) {
      if (state.marketUppers[j] === mktI) {
        mCount++;
        if (enforceMarketShareCap && mCount > maxSameMarket) return false;
        if (enforceLeagueMarketCap && state.compLowers[j] === compI) {
          lmCount++;
          if (lmCount > MAX_SAME_LEAGUE_IDENTICAL_MARKET) return false;
        }
      }
    }
  }
  return true;
}

function makeSingleLegState(
  leg: SlipCandidateLeg,
  compLower = leg.competitionId.toLowerCase(),
  marketUpper = leg.marketCode.toUpperCase(),
  day = leg.kickoffTime.slice(0, 10)
): SearchState {
  const isUltraShort =
    leg.isUltraShort || leg.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold;
  const ov = typeof leg.overround === 'number' && Number.isFinite(leg.overround) ? leg.overround : null;
  return {
    legs: [leg],
    compLowers: [compLower],
    marketUppers: [marketUpper],
    days: [day],
    combinedOdds: leg.decimalOdds,
    logOdds: Math.log(leg.decimalOdds),
    combinedProb: leg.calibratedProbability,
    logProb: Math.log(leg.calibratedProbability),
    under60Count: leg.calibratedProbability < 0.60 ? 1 : 0,
    realPricedCount: leg.oddsSourceType === 'real_bookmaker' ? 1 : 0,
    modelFairCount: leg.oddsSourceType === 'model_fair' ? 1 : 0,
    overroundSum: ov ?? 0,
    overroundCount: ov !== null ? 1 : 0,
    ultraShortCount: isUltraShort ? 1 : 0,
    ultraShortWorthwhile: false,
    extraLeagueDayPairs: 0,
    extraFavPairs: 0,
    extraOverPairs: 0,
    corrMultiplier: 1.0,
  };
}

function appendLegToState(
  prev: SearchState,
  leg: SlipCandidateLeg,
  legLogOdds: number,
  legLogProb: number,
  legCompLower = leg.competitionId.toLowerCase(),
  legMarketUpper = leg.marketCode.toUpperCase(),
  legDay = leg.kickoffTime.slice(0, 10)
): SearchState {
  const isUltraShort =
    leg.isUltraShort || leg.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold;
  const ov = typeof leg.overround === 'number' && Number.isFinite(leg.overround) ? leg.overround : null;
  const marginDrag =
    leg.impliedProbability !== null && leg.fairProbability != null
      ? Math.max(0.005, leg.impliedProbability - leg.fairProbability)
      : ov
      ? Math.max(0.01, (ov - 1) / ov)
      : 0.045;
  const worthwhile =
    isUltraShort &&
    leg.calibratedProbability >= 0.94 &&
    leg.decimalOdds - 1 > marginDrag * 1.5;

  const legFav = leg.calibratedProbability >= 0.65;
  const legOver = isOverBttsLeg(leg);

  let hasSameLeagueDay = false;
  let hasSameFav = false;
  let hasSameOver = false;
  for (let i = 0; i < prev.legs.length; i++) {
    if (prev.compLowers[i] === legCompLower && prev.days[i] === legDay) {
      hasSameLeagueDay = true;
      const p = prev.legs[i];
      if (legFav && p.calibratedProbability >= 0.65) hasSameFav = true;
      if (legOver && isOverBttsLeg(p)) hasSameOver = true;
      if ((!legFav || hasSameFav) && (!legOver || hasSameOver)) break;
    }
  }

  const extraLeagueDayPairs = prev.extraLeagueDayPairs + (hasSameLeagueDay ? 1 : 0);
  const extraFavPairs = prev.extraFavPairs + (hasSameFav ? 1 : 0);
  const extraOverPairs = prev.extraOverPairs + (hasSameOver ? 1 : 0);
  let corrMultiplier = prev.corrMultiplier;
  if (hasSameLeagueDay) {
    let m = 1.0;
    if (extraLeagueDayPairs > 0) m *= Math.pow(CORR_PAIR_MULT, extraLeagueDayPairs);
    if (extraFavPairs > 0) m *= Math.pow(CORR_FAV_MULT, extraFavPairs * 0.5);
    if (extraOverPairs > 0) m *= Math.pow(0.992, extraOverPairs);
    corrMultiplier = Math.max(0.75, Math.min(1.0, m));
  }

  return {
    legs: [...prev.legs, leg],
    compLowers: [...prev.compLowers, legCompLower],
    marketUppers: [...prev.marketUppers, legMarketUpper],
    days: [...prev.days, legDay],
    combinedOdds: prev.combinedOdds * leg.decimalOdds,
    logOdds: prev.logOdds + legLogOdds,
    combinedProb: prev.combinedProb * leg.calibratedProbability,
    logProb: prev.logProb + legLogProb,
    under60Count: prev.under60Count + (leg.calibratedProbability < 0.60 ? 1 : 0),
    realPricedCount: prev.realPricedCount + (leg.oddsSourceType === 'real_bookmaker' ? 1 : 0),
    modelFairCount: prev.modelFairCount + (leg.oddsSourceType === 'model_fair' ? 1 : 0),
    overroundSum: prev.overroundSum + (ov ?? 0),
    overroundCount: prev.overroundCount + (ov !== null ? 1 : 0),
    ultraShortCount: prev.ultraShortCount + (isUltraShort ? 1 : 0),
    ultraShortWorthwhile: prev.ultraShortWorthwhile || worthwhile,
    extraLeagueDayPairs,
    extraFavPairs,
    extraOverPairs,
    corrMultiplier,
  };
}

function scoreCompletedState(
  state: SearchState,
  risk: SlipRiskLevel,
  targetOdds: number
): number {
  const legCount = state.legs.length;
  const logTarget = Math.log(targetOdds);
  const logGap = Math.abs(state.logOdds - logTarget);

  const corrAdjustedLogProb = state.logProb + Math.log(state.corrMultiplier);

  const avgOverround = state.overroundCount > 0 ? state.overroundSum / state.overroundCount : 1.045;
  const overroundPenalty = Math.max(0, avgOverround - 1.0) * 1.1;
  const ultraShortPenalty =
    state.ultraShortCount > 0
      ? state.ultraShortCount * (state.ultraShortWorthwhile ? 0.025 : 0.09)
      : 0;

  // Strongly prefer legs with real bookmaker prices over model-fair placeholders
  const realOddsBonus = state.realPricedCount * 0.015 - state.modelFairCount * 0.45;

  let scorecardScoreSum = 0;
  for (let i = 0; i < legCount; i++) {
    const leg = state.legs[i];
    if (
      typeof leg.scorecardChecksPassed === 'number' &&
      typeof leg.scorecardTotalChecks === 'number' &&
      leg.scorecardTotalChecks > 0
    ) {
      scorecardScoreSum += leg.scorecardChecksPassed / leg.scorecardTotalChecks;
    }
  }
  const scorecardBonus = (scorecardScoreSum / Math.max(1, legCount)) * 0.03;

  // Maximize correlation-adjusted joint hit chance for target odds, without favoring Fixtures headline picks
  if (risk === 'safe') {
    return (
      corrAdjustedLogProb +
      realOddsBonus +
      scorecardBonus -
      0.015 * Math.max(0, legCount - 1) -
      overroundPenalty -
      ultraShortPenalty -
      logGap * 0.12
    );
  }
  if (risk === 'balanced') {
    return (
      corrAdjustedLogProb +
      realOddsBonus +
      scorecardBonus -
      0.012 * Math.max(0, legCount - 1) -
      overroundPenalty -
      ultraShortPenalty -
      logGap * 0.16
    );
  }
  return (
    corrAdjustedLogProb +
    realOddsBonus +
    scorecardBonus -
    0.008 * Math.max(0, legCount - 1) -
    overroundPenalty -
    ultraShortPenalty -
    logGap * 0.22
  );
}

function canAppendLegFast(
  prevLegs: SlipCandidateLeg[],
  prevCompLowers: string[] | null,
  prevMarketUppers: string[] | null,
  candidate: SlipCandidateLeg,
  candCompLower: string,
  candMarketUpper: string,
  maxSameLeagueLegs: number,
  prevUnder60Count: number,
  maxUnder60Allowed: number,
  maxSameMarketInBeam: number,
  enforceLeagueMarketCap: boolean
): boolean {
  if (candidate.calibratedProbability < 0.60 && prevUnder60Count + 1 > maxUnder60Allowed) {
    return false;
  }

  let leagueCount = 0;
  let sameMarketCount = 0;
  let sameLeagueMarketCount = 0;
  const candMatch = candidate.matchId;
  const candH = candidate.homeTeamId;
  const candA = candidate.awayTeamId;

  for (let i = 0; i < prevLegs.length; i++) {
    const l = prevLegs[i];
    if (l.matchId === candMatch) return false;
    const lCompLower = prevCompLowers ? prevCompLowers[i] : l.competitionId.toLowerCase();
    const lMarketUpper = prevMarketUppers ? prevMarketUppers[i] : l.marketCode.toUpperCase();
    if (lCompLower === candCompLower) {
      leagueCount++;
      if (leagueCount >= maxSameLeagueLegs) return false;
      if (enforceLeagueMarketCap && lMarketUpper === candMarketUpper) {
        sameLeagueMarketCount++;
        if (sameLeagueMarketCount >= MAX_SAME_LEAGUE_IDENTICAL_MARKET) return false;
      }
    }
    if (maxSameMarketInBeam < Infinity && lMarketUpper === candMarketUpper) {
      sameMarketCount++;
      if (sameMarketCount >= maxSameMarketInBeam) return false;
    }
    if (
      (candH && (l.homeTeamId === candH || l.awayTeamId === candH)) ||
      (candA && (l.homeTeamId === candA || l.awayTeamId === candA))
    ) {
      return false;
    }
  }
  return true;
}

function canAppendLeg(
  prevLegs: SlipCandidateLeg[],
  candidate: SlipCandidateLeg,
  maxSameLeagueLegs: number,
  prevUnder60Count: number,
  maxUnder60Allowed: number,
  maxSameMarketInBeam: number,
  enforceLeagueMarketCap: boolean
): boolean {
  return canAppendLegFast(
    prevLegs,
    null,
    null,
    candidate,
    candidate.competitionId.toLowerCase(),
    candidate.marketCode.toUpperCase(),
    maxSameLeagueLegs,
    prevUnder60Count,
    maxUnder60Allowed,
    maxSameMarketInBeam,
    enforceLeagueMarketCap
  );
}

function isDistinctFromSelected(
  candidateLegs: SlipCandidateLeg[],
  selected: SlipCandidateLeg[][]
): boolean {
  for (const prev of selected) {
    let shared = 0;
    for (let i = 0; i < candidateLegs.length; i++) {
      const mId = candidateLegs[i].matchId;
      for (let j = 0; j < prev.length; j++) {
        if (prev[j].matchId === mId) {
          shared++;
          break;
        }
      }
    }
    const minLen = Math.min(candidateLegs.length, prev.length);
    if (minLen - shared < 2) {
      return false;
    }
  }
  return true;
}

export function buildBoldCandidatesPool(
  rawCandidates: SlipCandidateLeg[],
  minTier: SlipMinTierFilter
): SlipCandidateLeg[] {
  return rawCandidates.filter((c) => {
    if (isDisabledRecommendationMarket(c)) return false;
    if (!Number.isFinite(c.decimalOdds) || c.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) {
      return false;
    }
    if (
      !Number.isFinite(c.calibratedProbability) ||
      c.calibratedProbability < BOLD_LEG_CONFIG.minCalibratedProbability - 1e-9 ||
      c.calibratedProbability > BOLD_LEG_CONFIG.maxCalibratedProbability + 1e-9
    ) {
      return false;
    }
    if (minTier === 'HIGH' && c.confidenceTier !== 'HIGH') return false;
    return c.confidenceTier === 'HIGH' || c.confidenceTier === 'MEDIUM' || c.confidenceTier === 'LOW';
  });
}

function computeAdaptiveMaxSameLeagueLegs(
  explicitMax: number | undefined,
  byMatch: Map<string, SlipCandidateLeg[]>,
  effectiveMaxLegs: number
): number {
  if (typeof explicitMax === 'number' && Number.isFinite(explicitMax) && explicitMax >= 1) {
    return Math.floor(explicitMax);
  }
  const leagueMatchCounts = new Map<string, number>();
  for (const legs of byMatch.values()) {
    const comp = legs[0]?.competitionId.toLowerCase();
    if (!comp) continue;
    leagueMatchCounts.set(comp, (leagueMatchCounts.get(comp) || 0) + 1);
  }
  const counts = Array.from(leagueMatchCounts.values());
  const defaultCap = SLIP_BUILDER_GLOBAL_BOUNDS.maxSameLeagueLegs;
  const fillableWithDefault = counts.reduce((sum, c) => sum + Math.min(c, defaultCap), 0);
  if (fillableWithDefault >= effectiveMaxLegs) {
    return defaultCap;
  }

  const maxLeagueSize = Math.max(defaultCap, ...counts);
  for (let cap = defaultCap + 1; cap <= maxLeagueSize; cap++) {
    const fillable = counts.reduce((sum, c) => sum + Math.min(c, cap), 0);
    if (fillable >= effectiveMaxLegs) {
      return cap;
    }
  }
  return maxLeagueSize;
}

function computeMaxReachableFromPool(params: {
  byMatch: Map<string, SlipCandidateLeg[]>;
  effectiveMaxLegs: number;
  maxSameLeagueLegs: number;
  maxUnder60Allowed: number;
}): { maxReachableOdds: number | null; maxReachableLegs: number; maxLegsList: SlipCandidateLeg[] } {
  const { byMatch, effectiveMaxLegs, maxSameLeagueLegs, maxUnder60Allowed } = params;
  if (byMatch.size < 2) {
    return { maxReachableOdds: null, maxReachableLegs: byMatch.size, maxLegsList: [] };
  }

  const bestOddsPerMatch: SlipCandidateLeg[] = [];
  for (const matchLegs of byMatch.values()) {
    const sorted = [...matchLegs].sort(
      (a, b) =>
        b.decimalOdds - a.decimalOdds ||
        b.calibratedProbability - a.calibratedProbability
    );
    bestOddsPerMatch.push(sorted[0]);
  }
  bestOddsPerMatch.sort((a, b) => b.decimalOdds - a.decimalOdds);

  const chosen: SlipCandidateLeg[] = [];
  let under60 = 0;
  for (const leg of bestOddsPerMatch) {
    if (chosen.length >= effectiveMaxLegs) break;
    if (!canAppendLeg(chosen, leg, maxSameLeagueLegs, under60, maxUnder60Allowed, Infinity, false)) continue;
    chosen.push(leg);
    if (leg.calibratedProbability < 0.60) under60++;
  }

  if (chosen.length < effectiveMaxLegs) {
    const allSorted = Array.from(byMatch.values())
      .flat()
      .sort((a, b) => b.decimalOdds - a.decimalOdds);
    for (const leg of allSorted) {
      if (chosen.length >= effectiveMaxLegs) break;
      if (!canAppendLeg(chosen, leg, maxSameLeagueLegs, under60, maxUnder60Allowed, Infinity, false)) continue;
      chosen.push(leg);
      if (leg.calibratedProbability < 0.60) under60++;
    }
  }

  if (chosen.length < 2) {
    return { maxReachableOdds: null, maxReachableLegs: chosen.length, maxLegsList: [] };
  }

  const product = chosen.reduce((acc, l) => acc * l.decimalOdds, 1);
  return {
    maxReachableOdds: roundOdds(product),
    maxReachableLegs: chosen.length,
    maxLegsList: chosen,
  };
}

export function searchSlips(
  rawCandidates: SlipCandidateLeg[],
  options: SlipSearchOptions
): BuiltSlip[] {
  return searchSlipsWithStats(rawCandidates, options).slips;
}

export function searchSlipsWithStats(
  rawCandidates: SlipCandidateLeg[],
  options: SlipSearchOptions
): SlipSearchResultWithStats {
  const targetOdds = Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, Number(options.targetOdds) || 2.0)
  );
  const risk: SlipRiskLevel = normalizeSlipRiskLevel(options.riskLevel ?? options.style);
  const riskCfg = SLIP_RISK_RULES[risk];
  const minTier: SlipMinTierFilter = options.minTier === 'HIGH' ? 'HIGH' : 'MEDIUM';
  const styleForRecord: SlipBuildStyle =
    options.style === 'safest' && risk === 'safe' ? 'safest' : risk;
  const selectionScope = options.selectionScope === 'fixtures_only' ? 'fixtures_only' : 'builder';

  const requestedMaxLegs = Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
    Math.min(
      SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
      Math.round(Number(options.maxLegs ?? getMaxLegsForTargetOdds(targetOdds, undefined, risk)) || riskCfg.maxLegs)
    )
  );
  const toleranceRatio =
    options.toleranceRatio ?? SLIP_BUILDER_GLOBAL_BOUNDS.targetToleranceRatio;
  const maxResults = Math.max(1, Math.min(5, options.maxResults ?? 3));
  const beamWidth = Math.max(80, options.beamWidth ?? 160);
  const nowIso = options.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const allowClosestFallback = options.allowClosestFallback !== false;
  const effectiveBudgetMs =
    typeof options.timeBudgetMs === 'number' &&
    Number.isFinite(options.timeBudgetMs) &&
    options.timeBudgetMs > 0
      ? Math.min(4_000, options.timeBudgetMs)
      : 3_500;
  const searchDeadlineMs = Date.now() + effectiveBudgetMs;
  let timedOut = false;

  const allowLowTier = Boolean(options.includeLowTier) || risk === 'bold';
  const boldCandidates = buildBoldCandidatesPool(rawCandidates, minTier);
  const hasExplicitTopPickFlag = rawCandidates.some((c) => typeof c.isTopPick === 'boolean');

  let rejectedByRiskOrTier = 0;
  const standardCandidates: SlipCandidateLeg[] = [];
  const allMatchIdsWithAnyLeg = new Set<string>();
  const tierBlockedByMatch = new Set<string>();
  const riskBlockedByMatch = new Set<string>();

  for (let i = 0; i < rawCandidates.length; i++) {
    const c = rawCandidates[i];
    if (isDisabledRecommendationMarket(c)) continue;
    if (
      !Number.isFinite(c.decimalOdds) ||
      c.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds
    ) {
      continue;
    }
    if (
      !Number.isFinite(c.calibratedProbability) ||
      c.calibratedProbability < 0.45 - 1e-9 ||
      c.calibratedProbability > 0.99
    ) {
      continue;
    }
    allMatchIdsWithAnyLeg.add(c.matchId);

    if (selectionScope === 'fixtures_only' && hasExplicitTopPickFlag && c.isTopPick !== true) {
      continue;
    }
    if (minTier === 'HIGH' && c.confidenceTier !== 'HIGH') {
      rejectedByRiskOrTier++;
      tierBlockedByMatch.add(c.matchId);
      continue;
    }
    if (c.confidenceTier !== 'HIGH' && c.confidenceTier !== 'MEDIUM' && c.confidenceTier !== 'LOW') {
      rejectedByRiskOrTier++;
      tierBlockedByMatch.add(c.matchId);
      continue;
    }
    if (!allowLowTier && c.confidenceTier === 'LOW') {
      rejectedByRiskOrTier++;
      tierBlockedByMatch.add(c.matchId);
      continue;
    }
    if (c.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability) {
      rejectedByRiskOrTier++;
      riskBlockedByMatch.add(c.matchId);
      continue;
    }
    if (risk !== 'bold') {
      if (
        c.isSpeculative === true ||
        c.isExperimental === true ||
        c.marketGroup === 'goal_runs' ||
        c.passedBacktest === false ||
        c.isRecommendedByFixtures === false
      ) {
        rejectedByRiskOrTier++;
        riskBlockedByMatch.add(c.matchId);
        continue;
      }
    }
    if (c.calibratedProbability < riskCfg.minCalibratedProbability - 1e-9) {
      rejectedByRiskOrTier++;
      riskBlockedByMatch.add(c.matchId);
      continue;
    }
    standardCandidates.push(c);
  }

  const lowerBound = targetOdds * (1 - toleranceRatio);
  const upperBound = targetOdds * (1 + toleranceRatio);
  const logTarget = Math.log(targetOdds);
  const logLower = Math.log(lowerBound);
  const logUpper = Math.log(upperBound);

  const runPoolSearch = (
    poolCandidates: SlipCandidateLeg[],
    poolOpts: { isWidenedPass: boolean; budgetDeadlineMs: number }
  ) => {
    const byMatch = new Map<string, SlipCandidateLeg[]>();
    const distinctLeagues = new Set<string>();
    const distinctMarkets = new Set<string>();
    const distinctLeagueMarkets = new Set<string>();
    for (let i = 0; i < poolCandidates.length; i++) {
      const c = poolCandidates[i];
      const compLower = c.competitionId.toLowerCase();
      const mktUpper = c.marketCode.toUpperCase();
      distinctLeagues.add(compLower);
      distinctMarkets.add(mktUpper);
      distinctLeagueMarkets.add(`${compLower}::${mktUpper}`);
      let arr = byMatch.get(c.matchId);
      if (!arr) {
        arr = [];
        byMatch.set(c.matchId, arr);
      }
      arr.push(c);
    }

    const eligibleMatches = byMatch.size;
    const eligibleLegs = poolCandidates.length;

    if (eligibleMatches < 1) {
      return {
        byMatch,
        eligibleMatches,
        eligibleLegs,
        effectiveMaxLegs: 0,
        reachable: { maxReachableOdds: null as number | null, maxReachableLegs: 0, maxLegsList: [] as SlipCandidateLeg[] },
        maxReachableMessage: null as string | null,
        completedInBand: [] as Array<{ state: SearchState; score: number }>,
        bestByExactLegCount: new Map<number, { state: SearchState; score: number }>(),
        bestClosestState: null as SearchState | null,
      };
    }

    if (eligibleMatches === 1) {
      const singleHits = poolCandidates
        .filter((l) => l.decimalOdds >= lowerBound && l.decimalOdds <= upperBound)
        .map((l) => {
          const st = makeSingleLegState(l);
          return { state: st, score: scoreCompletedState(st, risk, targetOdds) };
        })
        .sort((a, b) => b.score - a.score);
      const bestSingleMap = new Map<number, { state: SearchState; score: number }>();
      if (singleHits.length > 0) {
        bestSingleMap.set(1, singleHits[0]);
      }
      return {
        byMatch,
        eligibleMatches,
        eligibleLegs,
        effectiveMaxLegs: 1,
        reachable: {
          maxReachableOdds: singleHits.length > 0 ? roundOdds(Math.max(...poolCandidates.map((l) => l.decimalOdds))) : null,
          maxReachableLegs: 1,
          maxLegsList: singleHits.length > 0 ? singleHits[0].state.legs : [],
        },
        maxReachableMessage: null as string | null,
        completedInBand: requestedMaxLegs >= 1 ? singleHits : [],
        bestByExactLegCount: bestSingleMap,
        bestClosestState: null as SearchState | null,
      };
    }

    const effectiveMaxLegs = Math.min(requestedMaxLegs, eligibleMatches);
    const maxUnder60AllowedInPass = poolOpts.isWidenedPass
      ? effectiveMaxLegs
      : riskCfg.maxUnder60Legs;

    let maxSameLeagueLegs = computeAdaptiveMaxSameLeagueLegs(
      options.maxSameLeagueLegs,
      byMatch,
      effectiveMaxLegs
    );

    let reachable = computeMaxReachableFromPool({
      byMatch,
      effectiveMaxLegs,
      maxSameLeagueLegs,
      maxUnder60Allowed: maxUnder60AllowedInPass,
    });

    if (
      options.maxSameLeagueLegs === undefined &&
      distinctLeagues.size * SLIP_BUILDER_GLOBAL_BOUNDS.maxSameLeagueLegs < effectiveMaxLegs &&
      (reachable.maxReachableOdds === null || reachable.maxReachableOdds < lowerBound) &&
      maxSameLeagueLegs < effectiveMaxLegs
    ) {
      maxSameLeagueLegs = effectiveMaxLegs;
      reachable = computeMaxReachableFromPool({
        byMatch,
        effectiveMaxLegs,
        maxSameLeagueLegs,
        maxUnder60Allowed: maxUnder60AllowedInPass,
      });
    }

    const maxReachableMessage =
      reachable.maxReachableOdds !== null && reachable.maxReachableOdds < lowerBound
        ? `Maximum reachable today with ${reachable.maxReachableLegs} eligible legs: about ${formatOddsNumber(
            reachable.maxReachableOdds
          )} odds`
        : null;

    const maxPerMatch = eligibleMatches > 120 ? 4 : eligibleMatches > 80 ? 5 : 10;
    interface MatchBucket {
      matchId: string;
      compLower: string;
      legs: SlipCandidateLeg[];
      marketUppers: string[];
      days: string[];
      logOdds: number[];
      logProb: number[];
      maxLogOdds: number;
      maxProb: number;
    }

    const rawBuckets: MatchBucket[] = [];
    for (const [matchId, rawMatchLegs] of byMatch.entries()) {
      const sortedLegs = [...rawMatchLegs].sort((a, b) => {
        if (a.oddsSourceType !== b.oddsSourceType) {
          return a.oddsSourceType === 'real_bookmaker' ? -1 : 1;
        }
        const probDiff = b.calibratedProbability - a.calibratedProbability;
        if (Math.abs(probDiff) > 0.003) return probDiff;
        const aChecks = a.scorecardChecksPassed ?? 0;
        const bChecks = b.scorecardChecksPassed ?? 0;
        if (bChecks !== aChecks) return bChecks - aChecks;
        return b.decimalOdds - a.decimalOdds;
      });

      const chosenForMatch: SlipCandidateLeg[] = [];
      for (const leg of sortedLegs) {
        if (chosenForMatch.length >= maxPerMatch) break;
        const tooClose = chosenForMatch.some(
          (existing) =>
            existing.oddsSourceType === leg.oddsSourceType &&
            existing.marketCode === leg.marketCode &&
            Math.abs(existing.decimalOdds - leg.decimalOdds) < 0.015 &&
            existing.calibratedProbability >= leg.calibratedProbability
        );
        if (!tooClose) chosenForMatch.push(leg);
      }

      const highestOddsLeg = [...sortedLegs].sort(
        (a, b) =>
          (a.oddsSourceType === 'real_bookmaker' ? 0 : 1) -
            (b.oddsSourceType === 'real_bookmaker' ? 0 : 1) ||
          b.decimalOdds - a.decimalOdds
      )[0];
      if (
        highestOddsLeg &&
        !chosenForMatch.some(
          (x) =>
            x.marketCode === highestOddsLeg.marketCode &&
            Math.abs(x.decimalOdds - highestOddsLeg.decimalOdds) < 0.015
        )
      ) {
        if (chosenForMatch.length >= maxPerMatch) {
          chosenForMatch[chosenForMatch.length - 1] = highestOddsLeg;
        } else {
          chosenForMatch.push(highestOddsLeg);
        }
      }

      if (chosenForMatch.length > 0) {
        const logOdds = chosenForMatch.map((l) => Math.log(l.decimalOdds));
        const logProb = chosenForMatch.map((l) => Math.log(l.calibratedProbability));
        rawBuckets.push({
          matchId,
          compLower: chosenForMatch[0].competitionId.toLowerCase(),
          legs: chosenForMatch,
          marketUppers: chosenForMatch.map((l) => l.marketCode.toUpperCase()),
          days: chosenForMatch.map((l) => l.kickoffTime.slice(0, 10)),
          logOdds,
          logProb,
          maxLogOdds: Math.max(...logOdds),
          maxProb: Math.max(...chosenForMatch.map((l) => l.calibratedProbability)),
        });
      }
    }

    const byProbMatches = [...rawBuckets].sort(
      (a, b) => b.maxProb - a.maxProb || b.maxLogOdds - a.maxLogOdds
    );
    const byOddsMatches = [...rawBuckets].sort(
      (a, b) => b.maxLogOdds - a.maxLogOdds || b.maxProb - a.maxProb
    );
    const matchGroups: MatchBucket[] = [];
    const addedMatchIds = new Set<string>();
    for (let i = 0; i < rawBuckets.length; i++) {
      const a = byProbMatches[i];
      if (a && !addedMatchIds.has(a.matchId)) {
        addedMatchIds.add(a.matchId);
        matchGroups.push(a);
      }
      const b = byOddsMatches[i];
      if (b && !addedMatchIds.has(b.matchId)) {
        addedMatchIds.add(b.matchId);
        matchGroups.push(b);
      }
    }

    const suffixMaxLogDesc = matchGroups.map((m) => m.maxLogOdds).sort((a, b) => b - a);
    const prefixMaxLogOdds: number[] = [0];
    for (let i = 0; i < suffixMaxLogDesc.length; i++) {
      prefixMaxLogOdds.push(prefixMaxLogOdds[i] + suffixMaxLogDesc[i]);
    }
    let minLogOddsGlobal = Infinity;
    for (const m of matchGroups) {
      for (const lo of m.logOdds) {
        if (lo < minLogOddsGlobal) minLogOddsGlobal = lo;
      }
    }

    const activeBeamWidth =
      options.beamWidth ?? (eligibleMatches > 120 ? 52 : eligibleMatches > 80 ? 80 : beamWidth);
    const maxMatchesPerNode =
      matchGroups.length > 120
        ? 18
        : matchGroups.length > 60
        ? 28
        : matchGroups.length;

    const completedInBand: Array<{ state: SearchState; score: number }> = [];
    const bestByExactLegCount = new Map<number, { state: SearchState; score: number }>();

    const recordInBand = (entry: { state: SearchState; score: number }) => {
      completedInBand.push(entry);
      const lc = entry.state.legs.length;
      if (lc >= 1 && lc <= 12) {
        const existing = bestByExactLegCount.get(lc);
        if (!existing || entry.score > existing.score + 1e-9) {
          bestByExactLegCount.set(lc, entry);
        }
      }
    };

    // Bugfix: track under-target and overshoot fallback separately so an under-target slip
    // is ALWAYS the nearest to target from below (maximum reachable odds), never a small 2-leg slip.
    let bestUnderTargetState: SearchState | null = null;
    let bestUnderTargetScore = -Infinity;
    let bestOvershootState: SearchState | null = null;
    let bestOvershootScore = -Infinity;

    const considerClosest = (s: SearchState) => {
      if (s.legs.length < (eligibleMatches >= 2 && requestedMaxLegs >= 2 ? 2 : 1)) return;
      const stateScore = scoreCompletedState(s, risk, targetOdds);
      if (s.combinedOdds <= upperBound) {
        if (!bestUnderTargetState) {
          bestUnderTargetState = s;
          bestUnderTargetScore = stateScore;
        } else {
          const logDiff = s.logOdds - bestUnderTargetState.logOdds;
          // Prefer strictly higher combinedOdds from below; only tie-break by score when odds match within ~0.3%
          if (logDiff > 0.003 || (Math.abs(logDiff) <= 0.003 && stateScore > bestUnderTargetScore + 1e-9)) {
            bestUnderTargetState = s;
            bestUnderTargetScore = stateScore;
          }
        }
      } else {
        if (!bestOvershootState) {
          bestOvershootState = s;
          bestOvershootScore = stateScore;
        } else {
          const logDiff = bestOvershootState.logOdds - s.logOdds;
          if (logDiff > 0.003 || (Math.abs(logDiff) <= 0.003 && stateScore > bestOvershootScore + 1e-9)) {
            bestOvershootState = s;
            bestOvershootScore = stateScore;
          }
        }
      }
    };

    interface FrontierNode {
      lastMatchIdx: number;
      state: SearchState;
      rankScore: number;
    }

    const stratifyFrontier = (nodes: FrontierNode[], depthK: number): FrontierNode[] => {
      if (nodes.length <= activeBeamWidth) return nodes;
      let minL = Infinity;
      let maxL = -Infinity;
      for (const n of nodes) {
        if (n.state.logOdds < minL) minL = n.state.logOdds;
        if (n.state.logOdds > maxL) maxL = n.state.logOdds;
      }
      const numBuckets = 12;
      const span = Math.max(1e-4, maxL - minL);
      const perBucket = Math.max(4, Math.floor((activeBeamWidth * 0.75) / numBuckets));
      const buckets: FrontierNode[][] = Array.from({ length: numBuckets }, () => []);
      for (const n of nodes) {
        const idx = Math.min(
          numBuckets - 1,
          Math.floor(((n.state.logOdds - minL) / span) * numBuckets)
        );
        buckets[idx].push(n);
      }

      const chosen: FrontierNode[] = [];
      const used = new Set<FrontierNode>();
      for (const b of buckets) {
        b.sort((a, c) => c.rankScore - a.rankScore);
        for (let i = 0; i < Math.min(perBucket, b.length); i++) {
          chosen.push(b[i]);
          used.add(b[i]);
        }
      }

      const remainingCap = activeBeamWidth - chosen.length;
      if (remainingCap > 0) {
        const idealLogAtK = (logTarget * depthK) / Math.max(depthK, Math.min(effectiveMaxLegs, 4));
        const sortedRest = nodes
          .filter((n) => !used.has(n))
          .sort((a, b) => {
            const sa = a.rankScore - Math.abs(a.state.logOdds - idealLogAtK) * 0.35;
            const sb = b.rankScore - Math.abs(b.state.logOdds - idealLogAtK) * 0.35;
            return sb - sa;
          });
        for (let i = 0; i < Math.min(remainingCap, sortedRest.length); i++) {
          chosen.push(sortedRest[i]);
        }
      }
      return chosen;
    };

    for (let i = 0; i < poolCandidates.length; i++) {
      const leg = poolCandidates[i];
      if (leg.decimalOdds >= lowerBound && leg.decimalOdds <= upperBound) {
        const singleState = makeSingleLegState(leg);
        recordInBand({
          state: singleState,
          score: scoreCompletedState(singleState, risk, targetOdds),
        });
      }
    }

    const runBeamPass = (passConfig: {
      enforceMarketShareCap: boolean;
      enforceLeagueMarketCap: boolean;
      budgetDeadlineMs: number;
    }) => {
      const maxSameMarketInBeam = passConfig.enforceMarketShareCap
        ? getMarketCountCapForLegCount(effectiveMaxLegs)
        : Infinity;

      let frontier: FrontierNode[] = [];
      for (let mIdx = 0; mIdx < matchGroups.length; mIdx++) {
        const bucket = matchGroups[mIdx];
        for (let lIdx = 0; lIdx < bucket.legs.length; lIdx++) {
          const leg = bucket.legs[lIdx];
          if (leg.decimalOdds > upperBound * 1.15) continue;
          const legLogOdds = bucket.logOdds[lIdx];
          if (
            effectiveMaxLegs >= 2 &&
            legLogOdds + minLogOddsGlobal > logUpper &&
            leg.decimalOdds < lowerBound
          ) {
            continue;
          }
          const state = makeSingleLegState(
            leg,
            bucket.compLower,
            bucket.marketUppers[lIdx],
            bucket.days[lIdx]
          );
          frontier.push({
            lastMatchIdx: mIdx,
            state,
            rankScore: scoreCompletedState(state, risk, targetOdds),
          });
        }
      }

      frontier = stratifyFrontier(frontier, 1);

      for (let k = 2; k <= effectiveMaxLegs; k++) {
        if (Date.now() >= passConfig.budgetDeadlineMs) {
          timedOut = true;
          break;
        }
        const nextFrontier: FrontierNode[] = [];
        const remainingMaxLegs = effectiveMaxLegs - k;

        for (let fIdx = 0; fIdx < frontier.length; fIdx++) {
          if ((fIdx & 7) === 0 && Date.now() >= passConfig.budgetDeadlineMs) {
            timedOut = true;
            break;
          }
          const node = frontier[fIdx];
          const prev = node.state;
          let checkedMatches = 0;

          for (let mIdx = node.lastMatchIdx + 1; mIdx < matchGroups.length; mIdx++) {
            if ((mIdx & 31) === 0 && Date.now() >= passConfig.budgetDeadlineMs) {
              timedOut = true;
              break;
            }
            if (checkedMatches >= maxMatchesPerNode) break;
            const bucket = matchGroups[mIdx];
            const availAfterM = matchGroups.length - 1 - mIdx;
            const maxRemLog = prefixMaxLogOdds[Math.min(remainingMaxLegs, availAfterM)] ?? 0;
            if (
              reachable.maxReachableOdds !== null &&
              reachable.maxReachableOdds >= lowerBound &&
              prev.logOdds + bucket.maxLogOdds + maxRemLog < logLower - 0.02
            ) {
              continue;
            }

            let matchHadValidLeg = false;
            for (let lIdx = 0; lIdx < bucket.legs.length; lIdx++) {
              const leg = bucket.legs[lIdx];
              const nextOdds = prev.combinedOdds * leg.decimalOdds;
              if (nextOdds > upperBound * 1.15) continue;

              const nextLogOdds = prev.logOdds + bucket.logOdds[lIdx];
              if (
                reachable.maxReachableOdds !== null &&
                reachable.maxReachableOdds >= lowerBound &&
                nextLogOdds + maxRemLog < logLower - 0.02
              ) {
                continue;
              }

              if (
                !canAppendLegFast(
                  prev.legs,
                  prev.compLowers,
                  prev.marketUppers,
                  leg,
                  bucket.compLower,
                  bucket.marketUppers[lIdx],
                  maxSameLeagueLegs,
                  prev.under60Count,
                  maxUnder60AllowedInPass,
                  maxSameMarketInBeam,
                  passConfig.enforceLeagueMarketCap
                )
              ) {
                continue;
              }
              matchHadValidLeg = true;

              const nextState = appendLegToState(
                prev,
                leg,
                bucket.logOdds[lIdx],
                bucket.logProb[lIdx],
                bucket.compLower,
                bucket.marketUppers[lIdx],
                bucket.days[lIdx]
              );
              const rankScore = scoreCompletedState(nextState, risk, targetOdds);
              const inTargetBand = nextOdds >= lowerBound && nextOdds <= upperBound;

              if (
                passesCompletedVarietyCaps(
                  nextState,
                  passConfig.enforceMarketShareCap,
                  passConfig.enforceLeagueMarketCap
                )
              ) {
                considerClosest(nextState);
                if (inTargetBand) {
                  recordInBand({ state: nextState, score: rankScore });
                }
              }

              if (k < effectiveMaxLegs && nextLogOdds + minLogOddsGlobal <= logUpper + 0.05) {
                nextFrontier.push({ lastMatchIdx: mIdx, state: nextState, rankScore });
              }
            }
            if (matchHadValidLeg) checkedMatches++;
          }
        }

        if (timedOut || nextFrontier.length === 0) break;
        if (k >= Math.min(effectiveMaxLegs, 4) && completedInBand.length >= 64) break;
        frontier = stratifyFrontier(nextFrontier, k);
      }
    };

    const canEnforceMarketCap = distinctMarkets.size >= 2;
    const canEnforceLeagueMarketCap = distinctLeagueMarkets.size >= 2 || distinctLeagues.size >= 2;

    runBeamPass({
      enforceMarketShareCap: canEnforceMarketCap,
      enforceLeagueMarketCap: canEnforceLeagueMarketCap,
      budgetDeadlineMs: poolOpts.budgetDeadlineMs,
    });

    const hasMultiLegInBand = completedInBand.some((e) => e.state.legs.length >= 2);
    if (!hasMultiLegInBand && canEnforceMarketCap && Date.now() < poolOpts.budgetDeadlineMs) {
      runBeamPass({
        enforceMarketShareCap: false,
        enforceLeagueMarketCap: canEnforceLeagueMarketCap,
        budgetDeadlineMs: poolOpts.budgetDeadlineMs,
      });
    }
    if (
      completedInBand.length === 0 &&
      canEnforceLeagueMarketCap &&
      Date.now() < poolOpts.budgetDeadlineMs
    ) {
      runBeamPass({
        enforceMarketShareCap: false,
        enforceLeagueMarketCap: false,
        budgetDeadlineMs: poolOpts.budgetDeadlineMs,
      });
    }

    if (completedInBand.length === 0 && bestUnderTargetState === null && bestOvershootState === null) {
      const lowestOddsLegs = [...poolCandidates].sort(
        (a, b) => a.decimalOdds - b.decimalOdds || b.calibratedProbability - a.calibratedProbability
      );
      for (let i = 0; i < lowestOddsLegs.length; i++) {
        const first = lowestOddsLegs[i];
        for (let j = i + 1; j < lowestOddsLegs.length; j++) {
          const second = lowestOddsLegs[j];
          const firstU60 = first.calibratedProbability < 0.60 ? 1 : 0;
          if (
            !canAppendLeg(
              [first],
              second,
              maxSameLeagueLegs,
              firstU60,
              maxUnder60AllowedInPass,
              Infinity,
              false
            )
          ) {
            continue;
          }
          const st = appendLegToState(
            makeSingleLegState(first),
            second,
            Math.log(second.decimalOdds),
            Math.log(second.calibratedProbability)
          );
          considerClosest(st);
          break;
        }
        if (bestUnderTargetState !== null || bestOvershootState !== null) break;
      }
    }

    if (reachable.maxLegsList.length >= 2) {
      let maxState = makeSingleLegState(reachable.maxLegsList[0]);
      for (let idx = 1; idx < reachable.maxLegsList.length; idx++) {
        const l = reachable.maxLegsList[idx];
        maxState = appendLegToState(
          maxState,
          l,
          Math.log(l.decimalOdds),
          Math.log(l.calibratedProbability)
        );
      }
      // Unconditionally consider maxReachableLegs when under target so 16.67 beats 1.89
      considerClosest(maxState);
      if (
        maxState.combinedOdds >= lowerBound &&
        maxState.combinedOdds <= upperBound &&
        (passesCompletedVarietyCaps(maxState, canEnforceMarketCap, canEnforceLeagueMarketCap) ||
          completedInBand.length === 0)
      ) {
        recordInBand({
          state: maxState,
          score: scoreCompletedState(maxState, risk, targetOdds),
        });
      }
    }

    const bestUnder = bestUnderTargetState as SearchState | null;
    const bestOver = bestOvershootState as SearchState | null;
    let chosenClosest: SearchState | null = null;
    if (bestUnder && bestOver) {
      if (
        (reachable.maxReachableOdds !== null && reachable.maxReachableOdds < lowerBound) ||
        logTarget - bestUnder.logOdds <= bestOver.logOdds - logTarget
      ) {
        chosenClosest = bestUnder;
      } else {
        chosenClosest = bestOver;
      }
    } else {
      chosenClosest = bestUnder || bestOver;
    }

    return {
      byMatch,
      eligibleMatches,
      eligibleLegs,
      effectiveMaxLegs,
      reachable,
      maxReachableMessage,
      completedInBand,
      bestByExactLegCount,
      bestClosestState: chosenClosest,
    };
  };

  // Pass 1: Standard search respecting mode probability & Fixtures recommendation rules
  const step1 = runPoolSearch(standardCandidates, {
    isWidenedPass: false,
    budgetDeadlineMs: searchDeadlineMs,
  });

  // Compute match-level exclusion stats for diagnostics
  const tierExcludedMatches = Array.from(tierBlockedByMatch).filter(
    (m) => !step1.byMatch.has(m)
  ).length;
  const riskExcludedMatches = Array.from(riskBlockedByMatch).filter(
    (m) => !step1.byMatch.has(m) && !tierBlockedByMatch.has(m)
  ).length;

  let activePass = step1;
  let widenedHigherPriceUsed = false;

  // Step 2: When safest/standard legs cannot reach target, widen each fixture's candidates:
  // Consider every eligible market for that fixture and allow the next-higher-priced market with
  // the best probability (>= 45% floor), keeping one leg per fixture.
  if (
    step1.completedInBand.length === 0 &&
    (step1.reachable.maxReachableOdds === null || step1.reachable.maxReachableOdds < lowerBound) &&
    selectionScope === 'builder' &&
    risk !== 'bold' &&
    step1.byMatch.size >= 1 &&
    Date.now() < searchDeadlineMs
  ) {
    const standardLegKeys = new Set(
      standardCandidates.map((c) => `${c.matchId}::${c.marketCode}::${c.decimalOdds}`)
    );

    const buildWidenedPool = (extraHigherMarketsPerMatch: number): SlipCandidateLeg[] => {
      const pool: SlipCandidateLeg[] = [...standardCandidates];
      const byFixture = new Map<string, SlipCandidateLeg[]>();
      for (const c of rawCandidates) {
        if (!step1.byMatch.has(c.matchId)) continue;
        if (isDisabledRecommendationMarket(c)) continue;
        if (!Number.isFinite(c.decimalOdds) || c.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) {
          continue;
        }
        if (
          !Number.isFinite(c.calibratedProbability) ||
          c.calibratedProbability < 0.45 - 1e-9 ||
          c.calibratedProbability > 0.99
        ) {
          continue;
        }
        if (minTier === 'HIGH' && c.confidenceTier !== 'HIGH') continue;
        if (!allowLowTier && c.confidenceTier === 'LOW') continue;
        if (c.isExperimental === true || c.marketGroup === 'goal_runs') continue;
        let arr = byFixture.get(c.matchId);
        if (!arr) {
          arr = [];
          byFixture.set(c.matchId, arr);
        }
        arr.push(c);
      }

      for (const [mId, matchAll] of byFixture.entries()) {
        const stdForMatch = step1.byMatch.get(mId) || [];
        const stdMaxOdds = Math.max(...stdForMatch.map((l) => l.decimalOdds));
        const higherCandidates = matchAll
          .filter(
            (c) =>
              !standardLegKeys.has(`${c.matchId}::${c.marketCode}::${c.decimalOdds}`) &&
              c.decimalOdds > stdMaxOdds + 0.01
          )
          .sort((a, b) => {
            if (a.oddsSourceType !== b.oddsSourceType) {
              return a.oddsSourceType === 'real_bookmaker' ? -1 : 1;
            }
            const pDiff = b.calibratedProbability - a.calibratedProbability;
            if (Math.abs(pDiff) > 0.002) return pDiff;
            return a.decimalOdds - b.decimalOdds;
          });

        let addedForFixture = 0;
        let lastPrice = stdMaxOdds;
        for (const cand of higherCandidates) {
          if (addedForFixture >= extraHigherMarketsPerMatch) break;
          if (extraHigherMarketsPerMatch > 1 && cand.decimalOdds <= lastPrice + 0.01 && addedForFixture > 0) {
            continue;
          }
          pool.push({
            ...cand,
            isWidenedHigherPrice: true,
            isAlternate: true,
            alternateReason: 'Higher price, lower chance',
            isBold: cand.calibratedProbability < 0.60,
          });
          lastPrice = Math.max(lastPrice, cand.decimalOdds);
          addedForFixture++;
        }
      }
      return pool;
    };

    const widenedPoolStepA = buildWidenedPool(1);
    if (widenedPoolStepA.length > standardCandidates.length) {
      const passA = runPoolSearch(widenedPoolStepA, {
        isWidenedPass: true,
        budgetDeadlineMs: searchDeadlineMs,
      });

      const improvesReach =
        passA.completedInBand.length > 0 ||
        (passA.reachable.maxReachableOdds ?? 0) > (step1.reachable.maxReachableOdds ?? 0) + 0.01;
      if (improvesReach) {
        activePass = passA;
        widenedHigherPriceUsed = true;
      }

      if (
        passA.completedInBand.length === 0 &&
        (passA.reachable.maxReachableOdds === null || passA.reachable.maxReachableOdds < lowerBound) &&
        Date.now() < searchDeadlineMs
      ) {
        const widenedPoolStepB = buildWidenedPool(4);
        if (widenedPoolStepB.length > widenedPoolStepA.length) {
          const passB = runPoolSearch(widenedPoolStepB, {
            isWidenedPass: true,
            budgetDeadlineMs: searchDeadlineMs,
          });
          if (
            passB.completedInBand.length > 0 ||
            (passB.reachable.maxReachableOdds ?? 0) >
              (activePass.reachable.maxReachableOdds ?? 0) + 0.01
          ) {
            activePass = passB;
            widenedHigherPriceUsed = true;
          }
        }
      }
    }
  }

  const {
    eligibleMatches,
    eligibleLegs,
    effectiveMaxLegs,
    reachable,
    maxReachableMessage,
    completedInBand,
    bestByExactLegCount,
    bestClosestState,
  } = activePass;

  if (eligibleMatches < 1) {
    return {
      slips: [],
      combinationsInBand: 0,
      eligibleMatches,
      eligibleLegs,
      rejectedByRiskOrTier,
      tierExcludedMatches,
      riskExcludedMatches,
      widenedHigherPriceUsed: false,
      usedClosestFallback: false,
      maxReachableOdds: null,
      maxReachableLegs: eligibleMatches,
      maxReachableMessage: null,
      boldCandidates,
      timedOut: false,
    };
  }

  const validationReq = options.filterValidationRequest ?? {
    day: 'today',
    sport: 'all',
    competitionIds: [],
    markets: [],
    oddsBasis: 'model_fair',
    minTier,
    includeLowTier: options.includeLowTier,
    riskLevel: risk,
    maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
  };
  const useStrictFullValidation = Boolean(options.filterValidationRequest);

  const finalizeAndValidate = (
    legs: SlipCandidateLeg[],
    rank: number,
    isClosest: boolean,
    opts?: { closestWarningText?: string | null; isBestForTarget?: boolean }
  ): BuiltSlip | null => {
    const built = buildSlipObject({
      legs,
      rank,
      targetOdds,
      style: styleForRecord,
      riskLevel: risk,
      minTier,
      nowIso,
      calibrationRows: options.calibrationRows,
      isClosestFallback: isClosest,
      closestWarningText: opts?.closestWarningText ?? null,
      isBestForTarget: opts?.isBestForTarget,
    });
    if (useStrictFullValidation) {
      const check = validateSlipAgainstFilters(built, validationReq, {
        nowMs,
        skipDayFilter: options.skipDayFilterInValidation,
        maxLegsAllowed: effectiveMaxLegs,
      });
      if (!check.valid) return null;
    } else {
      const seenM = new Set<string>();
      const hasWidened = built.legs.some((l) => Boolean(l.isWidenedHigherPrice));
      let u60 = 0;
      for (const l of built.legs) {
        if (seenM.has(l.matchId)) return null;
        seenM.add(l.matchId);
        const minLegProb = l.isWidenedHigherPrice ? 0.45 - 1e-9 : riskCfg.minCalibratedProbability - 1e-9;
        if (l.calibratedProbability < minLegProb) return null;
        if (!l.isWidenedHigherPrice && l.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability) {
          return null;
        }
        if (l.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) return null;
        if (minTier === 'HIGH' && l.confidenceTier !== 'HIGH') return null;
        if (!allowLowTier && l.confidenceTier === 'LOW') return null;
        if (!l.isWidenedHigherPrice && l.calibratedProbability < 0.60) u60++;
      }
      if (!hasWidened && u60 > riskCfg.maxUnder60Legs) return null;
    }
    return built;
  };

  const buildBestByLegCountOptions = (winningSlip?: BuiltSlip): SlipLegCountOption[] => {
    const validatedByK = new Map<1 | 2 | 3 | 4, { slip: BuiltSlip; score: number }>();
    for (const k of [1, 2, 3, 4] as const) {
      const entry = bestByExactLegCount.get(k);
      if (!entry || k > effectiveMaxLegs) continue;
      const built = finalizeAndValidate(entry.state.legs, k, false);
      if (built) {
        validatedByK.set(k, { slip: built, score: entry.score });
      }
    }
    if (
      winningSlip &&
      (winningSlip.legsCount === 1 ||
        winningSlip.legsCount === 2 ||
        winningSlip.legsCount === 3 ||
        winningSlip.legsCount === 4)
    ) {
      const k = winningSlip.legsCount as 1 | 2 | 3 | 4;
      if (!validatedByK.has(k)) {
        validatedByK.set(k, { slip: winningSlip, score: Infinity });
      }
    }

    let bestK: 1 | 2 | 3 | 4 | null = null;
    if (
      winningSlip &&
      (winningSlip.legsCount === 1 ||
        winningSlip.legsCount === 2 ||
        winningSlip.legsCount === 3 ||
        winningSlip.legsCount === 4)
    ) {
      bestK = winningSlip.legsCount;
    } else {
      let bestScore = -Infinity;
      for (const k of [1, 2, 3, 4] as const) {
        const v = validatedByK.get(k);
        if (v && v.score > bestScore) {
          bestScore = v.score;
          bestK = k;
        }
      }
    }

    return ([1, 2, 3, 4] as const).map((k) => {
      const found = validatedByK.get(k);
      if (found) {
        const isBest = k === bestK;
        found.slip.isBestForTarget = isBest;
        return {
          legsCount: k,
          slip: found.slip,
          isBest,
        };
      }
      const reason =
        k > effectiveMaxLegs
          ? cleanDisplayText(`Mode allows up to ${effectiveMaxLegs} legs`)
          : k > eligibleMatches
          ? cleanDisplayText(`Only ${eligibleMatches} eligible matches today`)
          : cleanDisplayText(`No ${k} leg combination reaches ${targetOdds.toFixed(2)}`);
      return {
        legsCount: k,
        slip: null,
        isBest: false,
        reasonIfUnavailable: reason,
      };
    });
  };

  const buildBandTradeoffText = (optionsList: SlipLegCountOption[]): string | null => {
    const validOptions: Array<{ k: number; pct: number }> = [];
    for (const [k, entry] of bestByExactLegCount.entries()) {
      const optMatch = optionsList.find((o) => o.legsCount === k)?.slip;
      const pct = optMatch
        ? optMatch.estimatedHitChancePct
        : Math.round(entry.state.combinedProb * entry.state.corrMultiplier * 1000) / 10;
      if (Number.isFinite(pct) && k >= 1) {
        validOptions.push({ k, pct });
      }
    }
    if (validOptions.length < 2) return null;
    const safest = [...validOptions].sort((a, b) => b.pct - a.pct || b.k - a.k)[0];
    const fewer =
      validOptions
        .filter((o) => o.k < safest.k)
        .sort((a, b) => a.k - b.k || b.pct - a.pct)[0] ||
      validOptions
        .filter((o) => o.k !== safest.k)
        .sort((a, b) => Math.abs(safest.pct - b.pct) - Math.abs(safest.pct - a.pct) || a.k - b.k)[0];
    if (!fewer || Math.abs(safest.pct - fewer.pct) < 0.5) return null;
    const fmtPct = (v: number) => (v >= 10 ? String(Math.round(v)) : v.toFixed(1));
    return cleanDisplayText(
      `${safest.k} ${safest.k === 1 ? 'leg' : 'legs'}, ${fmtPct(safest.pct)} percent, or ${
        fewer.k
      } ${fewer.k === 1 ? 'leg' : 'legs'}, ${fmtPct(fewer.pct)} percent`
    );
  };

  if (completedInBand.length > 0) {
    completedInBand.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      if (a.state.legs.length !== b.state.legs.length) {
        return a.state.legs.length - b.state.legs.length;
      }
      return (
        Math.abs(a.state.combinedOdds - targetOdds) -
        Math.abs(b.state.combinedOdds - targetOdds)
      );
    });

    const selectedLegsList: SlipCandidateLeg[][] = [];
    const results: BuiltSlip[] = [];
    for (let i = 0; i < completedInBand.length; i++) {
      if (results.length >= maxResults) break;
      const entry = completedInBand[i];
      if (!isDistinctFromSelected(entry.state.legs, selectedLegsList)) continue;
      const built = finalizeAndValidate(entry.state.legs, results.length + 1, false, {
        isBestForTarget: results.length === 0,
      });
      if (!built) continue;
      selectedLegsList.push(entry.state.legs);
      results.push(built);
    }

    if (results.length > 0) {
      const bestByLegCount = buildBestByLegCountOptions(results[0]);
      const bandTradeoffText = buildBandTradeoffText(bestByLegCount);
      for (const s of results) {
        s.bandTradeoffText = bandTradeoffText;
      }
      return {
        slips: results,
        bestByLegCount,
        bandTradeoffText,
        combinationsInBand: completedInBand.length,
        eligibleMatches,
        eligibleLegs,
        rejectedByRiskOrTier,
        tierExcludedMatches,
        riskExcludedMatches,
        widenedHigherPriceUsed,
        usedClosestFallback: false,
        maxReachableOdds: reachable.maxReachableOdds,
        maxReachableLegs: reachable.maxReachableLegs,
        maxReachableMessage,
        boldCandidates,
        timedOut,
      };
    }
  }

  if (allowClosestFallback && bestClosestState) {
    const cs = bestClosestState as SearchState;
    const preOdds = roundOdds(cs.combinedOdds);
    const calClosest = computeCalibratedSlipProbabilityFromRows(cs.legs, options.calibrationRows);
    const preHitPct = calClosest.estimatedHitChancePct;
    const closestWarningText =
      preOdds < lowerBound
        ? cleanDisplayText(
            `Closest combination reaches ${formatOddsNumber(
              preOdds
            )} odds (below ${formatOddsNumber(
              targetOdds
            )} target): hit chance ${preHitPct.toFixed(preHitPct < 1 ? 2 : 1)}% after correlation.`
          )
        : cleanDisplayText(
            `Closest combination overshoots ${formatOddsNumber(
              targetOdds
            )} to ${formatOddsNumber(
              preOdds
            )} odds: hit chance ${preHitPct.toFixed(preHitPct < 1 ? 2 : 1)}% after correlation.`
          );

    const closestBuilt = finalizeAndValidate(cs.legs, 1, true, {
      closestWarningText,
    });
    if (closestBuilt) {
      const bestByLegCount = buildBestByLegCountOptions();
      const bandTradeoffText = buildBandTradeoffText(bestByLegCount);
      closestBuilt.bandTradeoffText = bandTradeoffText;
      return {
        slips: [closestBuilt],
        bestByLegCount,
        bandTradeoffText,
        combinationsInBand: 0,
        eligibleMatches,
        eligibleLegs,
        rejectedByRiskOrTier,
        tierExcludedMatches,
        riskExcludedMatches,
        widenedHigherPriceUsed,
        usedClosestFallback: true,
        maxReachableOdds: reachable.maxReachableOdds,
        maxReachableLegs: reachable.maxReachableLegs,
        maxReachableMessage,
        boldCandidates,
        timedOut,
      };
    }
  }

  return {
    slips: [],
    bestByLegCount: buildBestByLegCountOptions(),
    bandTradeoffText: null,
    combinationsInBand: 0,
    eligibleMatches,
    eligibleLegs,
    rejectedByRiskOrTier,
    tierExcludedMatches,
    riskExcludedMatches,
    widenedHigherPriceUsed,
    usedClosestFallback: false,
    maxReachableOdds: reachable.maxReachableOdds,
    maxReachableLegs: reachable.maxReachableLegs,
    maxReachableMessage,
    boldCandidates,
    timedOut,
  };
}
