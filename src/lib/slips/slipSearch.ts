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
import { riskCeilingAdvice } from './riskCeilingAdvice';
import {
  addBoldLegToSlip,
  buildSlipObject,
  formatOddsNumber,
  makeSlipSafer,
  pickBestBoldLegToAdd,
  pushSlipOddsUp,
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
  SlipVariantKey,
  SlipVariantTabEntry,
} from './types';

export {
  addBoldLegToSlip,
  buildSlipObject,
  makeSlipSafer,
  pickBestBoldLegToAdd,
  pushSlipOddsUp,
  removeBoldLegsFromSlip,
  validateSlipAgainstFilters,
};

export interface SlipSearchOptions {
  targetOdds: number;
  maxLegs?: number;
  exactLegs?: number | null;
  includeLowerTier?: boolean;
  style?: SlipBuildStyle;
  riskLevel?: SlipRiskLevel;
  minTier?: SlipMinTierFilter;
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
    'day' | 'sport' | 'competitionIds' | 'markets' | 'oddsBasis' | 'minTier' | 'riskLevel' | 'maxPriceAgeMinutes'
  >;
  skipDayFilterInValidation?: boolean;
  timeBudgetMs?: number;
}

export interface SlipSearchResultWithStats {
  slips: BuiltSlip[];
  variantSlips?: SlipVariantTabEntry[];
  bestByLegCount?: SlipLegCountOption[];
  bandTradeoffText?: string | null;
  combinationsInBand: number;
  eligibleMatches: number;
  eligibleLegs: number;
  rejectedByRiskOrTier: number;
  usedClosestFallback: boolean;
  cannotReachTarget: boolean;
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

  // Maximize correlation-adjusted joint hit chance for the target odds; when two slips are
  // close, prefer the one with fewer legs (fewer things can go wrong). Does not favour
  // Fixtures headline picks.
  if (risk === 'safe') {
    return (
      corrAdjustedLogProb +
      realOddsBonus +
      scorecardBonus -
      0.03 * Math.max(0, legCount - 1) -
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
      0.025 * Math.max(0, legCount - 1) -
      overroundPenalty -
      ultraShortPenalty -
      logGap * 0.16
    );
  }
  return (
    corrAdjustedLogProb +
    realOddsBonus +
    scorecardBonus -
    0.02 * Math.max(0, legCount - 1) -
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
  const target = Number(options.targetOdds) || 0;
  const wantsTight =
    options.toleranceRatio === undefined &&
    target >= SLIP_BUILDER_GLOBAL_BOUNDS.tightToleranceMinTarget;
  if (!wantsTight) return searchSlipsOnce(rawCandidates, options);

  // Big targets: first look for slips that land close to the target (about +/-5%),
  // then fall back to the normal +/-15% band only if nothing close exists.
  const total =
    typeof options.timeBudgetMs === 'number' && options.timeBudgetMs > 0
      ? Math.min(8_000, options.timeBudgetMs)
      : 6_000;
  const tight = searchSlipsOnce(rawCandidates, {
    ...options,
    toleranceRatio: SLIP_BUILDER_GLOBAL_BOUNDS.tightToleranceRatio,
    timeBudgetMs: Math.max(800, Math.round(total * 0.55)),
  });
  if (tight.slips.length > 0 && !tight.cannotReachTarget) return tight;
  const wide = searchSlipsOnce(rawCandidates, {
    ...options,
    timeBudgetMs: Math.max(800, Math.round(total * 0.45)),
  });
  if (wide.slips.length > 0 && !wide.cannotReachTarget) return wide;
  // Neither band reached the target: report the better closest-fallback result.
  return wide.slips.length > 0 || tight.slips.length === 0 ? wide : tight;
}

function searchSlipsOnce(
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

  const rawExactLegs =
    typeof options.exactLegs === 'number' && Number.isFinite(options.exactLegs) && options.exactLegs >= 1
      ? Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(options.exactLegs))
      : null;
  const includeLowerTier = Boolean(options.includeLowerTier);

  const requestedMaxLegs =
    rawExactLegs !== null
      ? rawExactLegs
      : Math.max(
          SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
          Math.min(
            SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
            Math.round(
              Number(options.maxLegs ?? getMaxLegsForTargetOdds(targetOdds, undefined, risk)) ||
                SLIP_BUILDER_GLOBAL_BOUNDS.defaultAutoMaxLegs
            )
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

  const boldCandidates = buildBoldCandidatesPool(rawCandidates, minTier);
  const hasExplicitTopPickFlag = rawCandidates.some((c) => typeof c.isTopPick === 'boolean');

  let rejectedByRiskOrTier = 0;
  const validCandidates: SlipCandidateLeg[] = [];
  for (let i = 0; i < rawCandidates.length; i++) {
    const c = rawCandidates[i];
    if (isDisabledRecommendationMarket(c)) continue;
    const kickoffMs = Date.parse(c.kickoffTime);
    if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) continue;
    if (selectionScope === 'fixtures_only' && hasExplicitTopPickFlag && c.isTopPick !== true) {
      continue;
    }
    if (
      !Number.isFinite(c.decimalOdds) ||
      c.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds
    ) {
      continue;
    }
    if (
      !Number.isFinite(c.calibratedProbability) ||
      c.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability ||
      c.calibratedProbability > 0.99
    ) {
      continue;
    }
    if (minTier === 'HIGH' && c.confidenceTier !== 'HIGH' && !includeLowerTier) {
      rejectedByRiskOrTier++;
      continue;
    }
    if (c.confidenceTier !== 'HIGH' && c.confidenceTier !== 'MEDIUM' && c.confidenceTier !== 'LOW') {
      rejectedByRiskOrTier++;
      continue;
    }
    if (risk !== 'bold') {
      if (
        (c.confidenceTier === 'LOW' && !includeLowerTier) ||
        c.isSpeculative === true ||
        c.isExperimental === true ||
        c.marketGroup === 'goal_runs' ||
        c.passedBacktest === false ||
        c.isRecommendedByFixtures === false
      ) {
        rejectedByRiskOrTier++;
        continue;
      }
    }
    if (c.calibratedProbability < riskCfg.minCalibratedProbability - 1e-9) {
      rejectedByRiskOrTier++;
      continue;
    }
    validCandidates.push(c);
  }

  const byMatch = new Map<string, SlipCandidateLeg[]>();
  const distinctLeagues = new Set<string>();
  const distinctMarkets = new Set<string>();
  const distinctLeagueMarkets = new Set<string>();
  for (let i = 0; i < validCandidates.length; i++) {
    const c = validCandidates[i];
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
  const eligibleLegs = validCandidates.length;

  const lowerBound = targetOdds * (1 - toleranceRatio);
  const upperBound = targetOdds * (1 + toleranceRatio);
  const logTarget = Math.log(targetOdds);
  const logLower = Math.log(lowerBound);
  const logUpper = Math.log(upperBound);

  if (eligibleMatches < 1) {
    return {
      slips: [],
      combinationsInBand: 0,
      eligibleMatches,
      eligibleLegs,
      rejectedByRiskOrTier,
      usedClosestFallback: false,
      cannotReachTarget: true,
      maxReachableOdds: null,
      maxReachableLegs: eligibleMatches,
      maxReachableMessage: `Not enough games to reach ${formatOddsNumber(targetOdds)} odds. 0 eligible legs exist.`,
      boldCandidates,
      timedOut: false,
    };
  }

  // Single-match safeguard: allow 1-leg single ONLY if it reaches the target band
  if (eligibleMatches === 1) {
    const singleHits = validCandidates
      .filter((l) => l.decimalOdds >= lowerBound && l.decimalOdds <= upperBound)
      .map((l) => {
        const st = makeSingleLegState(l);
        return { state: st, score: scoreCompletedState(st, risk, targetOdds) };
      })
      .sort((a, b) => b.score - a.score);

    if (singleHits.length > 0 && requestedMaxLegs >= 1 && (rawExactLegs === null || rawExactLegs === 1)) {
      const topState = singleHits[0].state;
      const singleSlip = buildSlipObject({
        legs: topState.legs,
        rank: 1,
        targetOdds,
        style: styleForRecord,
        riskLevel: risk,
        minTier,
        nowIso,
        calibrationRows: options.calibrationRows,
        isClosestFallback: false,
        isBestForTarget: true,
      });
      return {
        slips: [singleSlip],
        bestByLegCount: [{ legsCount: 1, slip: singleSlip, isBest: true }],
        combinationsInBand: singleHits.length,
        eligibleMatches,
        eligibleLegs,
        rejectedByRiskOrTier,
        usedClosestFallback: false,
        cannotReachTarget: false,
        maxReachableOdds: roundOdds(Math.max(...validCandidates.map((l) => l.decimalOdds))),
        maxReachableLegs: 1,
        maxReachableMessage: null,
        boldCandidates,
        timedOut: false,
      };
    }

    const singleMax = roundOdds(Math.max(...validCandidates.map((l) => l.decimalOdds)));
    return {
      slips: [],
      combinationsInBand: 0,
      eligibleMatches,
      eligibleLegs,
      rejectedByRiskOrTier,
      usedClosestFallback: false,
      cannotReachTarget: true,
      maxReachableOdds: singleMax,
      maxReachableLegs: eligibleMatches,
      maxReachableMessage: `Not enough games to reach ${formatOddsNumber(targetOdds)} odds. ${eligibleLegs} eligible ${
        eligibleLegs === 1 ? 'leg exists' : 'legs exist'
      }; maximum reachable is ${formatOddsNumber(singleMax)} odds.`,
      boldCandidates,
      timedOut: false,
    };
  }

  const effectiveMaxLegs = Math.min(requestedMaxLegs, eligibleMatches);
  let maxSameLeagueLegs = computeAdaptiveMaxSameLeagueLegs(
    options.maxSameLeagueLegs,
    byMatch,
    effectiveMaxLegs
  );

  let reachable = computeMaxReachableFromPool({
    byMatch,
    effectiveMaxLegs,
    maxSameLeagueLegs,
    maxUnder60Allowed: riskCfg.maxUnder60Legs,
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
      maxUnder60Allowed: riskCfg.maxUnder60Legs,
    });
  }

  if (rawExactLegs !== null && eligibleMatches < rawExactLegs) {
    const reachMsg =
      reachable.maxReachableOdds !== null
        ? `Cannot build ${rawExactLegs} legs. Only ${eligibleMatches} eligible ${
            eligibleMatches === 1 ? 'match' : 'matches'
          } (${eligibleLegs} eligible legs); maximum reachable is ${formatOddsNumber(
            reachable.maxReachableOdds
          )} odds.`
        : `Cannot build ${rawExactLegs} legs. Only ${eligibleMatches} eligible ${
            eligibleMatches === 1 ? 'match' : 'matches'
          } (${eligibleLegs} eligible legs).`;
    return {
      slips: [],
      combinationsInBand: 0,
      eligibleMatches,
      eligibleLegs,
      rejectedByRiskOrTier,
      usedClosestFallback: false,
      cannotReachTarget: true,
      maxReachableOdds: reachable.maxReachableOdds,
      maxReachableLegs: reachable.maxReachableLegs,
      maxReachableMessage: reachMsg,
      boldCandidates,
      timedOut: false,
    };
  }

  const maxReachableMessage =
    reachable.maxReachableOdds !== null && reachable.maxReachableOdds < lowerBound
      ? `Not enough games to reach ${formatOddsNumber(targetOdds)} odds. ${eligibleLegs} eligible ${
          eligibleLegs === 1 ? 'leg exists' : 'legs exist'
        }; maximum reachable is ${formatOddsNumber(reachable.maxReachableOdds)} odds.`
      : null;

  // Consider ALL eligible markets per fixture (no Fixtures top-pick pruning/bias in builder mode)
  // Fewer legs per match keeps the search fast on the slow hosting plan (it timed out with 7 per match).
  const maxPerMatch = eligibleMatches > 120 ? 4 : eligibleMatches > 80 ? 5 : eligibleMatches >= 16 ? 6 : 10;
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

    // Ensure the highest-odds eligible leg for this match is retained for target reachability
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

  // Order matchGroups by interleaving best-probability matches and highest-odds matches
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
  let minFoundLegs = Infinity;

  const avgPoolLogOdds = Math.max(
    0.05,
    matchGroups.reduce((sum, m) => sum + m.maxLogOdds, 0) / Math.max(1, matchGroups.length)
  );
  const estTargetLegCount =
    rawExactLegs !== null
      ? rawExactLegs
      : Math.max(
          1,
          Math.min(effectiveMaxLegs, Math.ceil(logTarget / avgPoolLogOdds))
        );

  const recordInBand = (entry: { state: SearchState; score: number }) => {
    const lc = entry.state.legs.length;
    if (rawExactLegs !== null && lc !== rawExactLegs) return;
    completedInBand.push(entry);
    if (lc < minFoundLegs) minFoundLegs = lc;
    if (lc >= 1 && lc <= effectiveMaxLegs) {
      const existing = bestByExactLegCount.get(lc);
      if (!existing || entry.score > existing.score + 1e-9) {
        bestByExactLegCount.set(lc, entry);
      }
    }
  };

  let bestClosestState: SearchState | null = null;
  let bestClosestScore = -Infinity;
  let bestClosestGap = Infinity;

  const considerClosest = (s: SearchState) => {
    if (rawExactLegs !== null) {
      if (s.legs.length !== rawExactLegs) return;
    } else if (s.legs.length < (eligibleMatches >= 2 && requestedMaxLegs >= 2 ? 2 : 1)) {
      return;
    }
    const gap = Math.abs(s.logOdds - logTarget);
    // Target cannot be reached: "closest" must mean the highest odds we can build,
    // not a safe 2-leg slip far below the maximum.
    const targetUnreachable =
      reachable.maxReachableOdds !== null && reachable.maxReachableOdds < lowerBound;
    const fallbackScore = targetUnreachable
      ? -gap * 6 + s.logProb * 0.1
      : risk === 'bold'
        ? -gap * 2.5 + s.logProb * 0.25
        : scoreCompletedState(s, risk, targetOdds) - gap * 1.45;
    if (fallbackScore > bestClosestScore + 1e-9) {
      bestClosestScore = fallbackScore;
      bestClosestState = s;
      bestClosestGap = gap;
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
      const idealLogAtK = (logTarget * depthK) / Math.max(depthK, estTargetLegCount);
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

  // Single-leg combinations in [lowerBound, upperBound]
  if (rawExactLegs === null || rawExactLegs === 1) {
    for (let i = 0; i < validCandidates.length; i++) {
      const leg = validCandidates[i];
      if (leg.decimalOdds >= lowerBound && leg.decimalOdds <= upperBound) {
        const singleState = makeSingleLegState(leg);
        recordInBand({
          state: singleState,
          score: scoreCompletedState(singleState, risk, targetOdds),
        });
      }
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
        if (effectiveMaxLegs >= 2 && legLogOdds + minLogOddsGlobal > logUpper && leg.decimalOdds < lowerBound) {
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
          const maxRemLog =
            prefixMaxLogOdds[Math.min(remainingMaxLegs, availAfterM)] ?? 0;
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
                riskCfg.maxUnder60Legs,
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
            const canCheckClosest =
              bestClosestState === null || Math.abs(nextLogOdds - logTarget) <= bestClosestGap + 0.5;

            if (
              (inTargetBand || canCheckClosest) &&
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
      // In Auto mode, stop expanding past the fewest leg count that hits the band (after finishing that depth)
      if (rawExactLegs === null && minFoundLegs < Infinity && k >= minFoundLegs) break;
      frontier = stratifyFrontier(nextFrontier, k);
    }
  };

  // Pass 1: Pure Beam Search enforcing variety caps (max 30% one market when >=2 markets exist, max 2 identical per league)
  const canEnforceMarketCap = distinctMarkets.size >= 2;
  const canEnforceLeagueMarketCap = distinctLeagueMarkets.size >= 2 || distinctLeagues.size >= 2;

  runBeamPass({
    enforceMarketShareCap: canEnforceMarketCap,
    enforceLeagueMarketCap: canEnforceLeagueMarketCap,
    budgetDeadlineMs: searchDeadlineMs,
  });

  // Pass 2 fallback ONLY when Pass 1 produced 0 multi-leg in-band combinations (e.g. narrow 1-2 market filter)
  const hasMultiLegInBand = completedInBand.some((e) => e.state.legs.length >= 2);
  if (!hasMultiLegInBand && canEnforceMarketCap && Date.now() < searchDeadlineMs) {
    runBeamPass({
      enforceMarketShareCap: false,
      enforceLeagueMarketCap: canEnforceLeagueMarketCap,
      budgetDeadlineMs: searchDeadlineMs,
    });
  }
  if (
    completedInBand.length === 0 &&
    canEnforceLeagueMarketCap &&
    Date.now() < searchDeadlineMs
  ) {
    runBeamPass({
      enforceMarketShareCap: false,
      enforceLeagueMarketCap: false,
      budgetDeadlineMs: searchDeadlineMs,
    });
  }

  // Guarantee a closest-pair fallback even when every 2-leg pair exceeds upperBound * 1.15
  if (completedInBand.length === 0 && bestClosestState === null) {
    const lowestOddsLegs = [...validCandidates].sort(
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
            riskCfg.maxUnder60Legs,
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
      if (bestClosestState !== null) break;
    }
  }

  // Consider maxReachableLegs state as closest candidate too if target > maxReachableOdds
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
    if (
      passesCompletedVarietyCaps(maxState, canEnforceMarketCap, canEnforceLeagueMarketCap) ||
      completedInBand.length === 0
    ) {
      considerClosest(maxState);
      if (maxState.combinedOdds >= lowerBound && maxState.combinedOdds <= upperBound) {
        recordInBand({
          state: maxState,
          score: scoreCompletedState(maxState, risk, targetOdds),
        });
      }
    }
  }

  const validationReq = options.filterValidationRequest ?? {
    day: 'today',
    sport: 'all',
    competitionIds: [],
    markets: [],
    oddsBasis: 'model_fair',
    minTier,
    riskLevel: risk,
    maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
  };
  const useStrictFullValidation = Boolean(options.filterValidationRequest);

  // Why in-band slips were thrown away at the final check (for a truthful message to the user).
  const validationRejectCounts = new Map<string, number>();
  let validationAttempts = 0;
  const summarizeRejections = (): string => {
    if (validationAttempts === 0) return '';
    const top = Array.from(validationRejectCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([reason]) => reason);
    return top.length > 0
      ? ` ${validationAttempts} near-target ${validationAttempts === 1 ? 'combination was' : 'combinations were'} rejected at the final check (${top.join('; ')}).`
      : '';
  };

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
        exactLegs: rawExactLegs,
        includeLowerTier,
      });
      if (!check.valid) {
        if (!isClosest) {
          validationAttempts++;
          for (const reason of check.reasons) {
            // Drop match ids and numbers so the same kind of reason is counted together.
            const key = reason
              .replace(/\s*\([^)]*\)/g, '')
              .replace(/\s+for\s+\S+$/, '')
              .replace(/\s+\S*\d\S*$/, '')
              .trim();
            validationRejectCounts.set(key, (validationRejectCounts.get(key) || 0) + 1);
          }
        }
        return null;
      }
    } else {
      if (rawExactLegs !== null && built.legs.length !== rawExactLegs) return null;
      const seenM = new Set<string>();
      let u60 = 0;
      for (const l of built.legs) {
        if (seenM.has(l.matchId)) return null;
        seenM.add(l.matchId);
        if (l.calibratedProbability < riskCfg.minCalibratedProbability - 1e-9) return null;
        if (l.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability) return null;
        if (l.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) return null;
        if (minTier === 'HIGH' && l.confidenceTier !== 'HIGH' && !includeLowerTier) return null;
        if (l.calibratedProbability < 0.60) u60++;
      }
      if (u60 > riskCfg.maxUnder60Legs) return null;
    }
    return built;
  };

  const buildBestByLegCountOptions = (winningSlip?: BuiltSlip): SlipLegCountOption[] => {
    const validatedByK = new Map<number, { slip: BuiltSlip; score: number }>();
    const candidateKeys = Array.from(bestByExactLegCount.keys()).sort((a, b) => a - b);
    for (const k of candidateKeys) {
      const entry = bestByExactLegCount.get(k);
      if (!entry || k > effectiveMaxLegs) continue;
      if (rawExactLegs !== null && k !== rawExactLegs) continue;
      const built = finalizeAndValidate(entry.state.legs, k, false);
      if (built) {
        validatedByK.set(k, { slip: built, score: entry.score });
      }
    }
    if (winningSlip && !validatedByK.has(winningSlip.legsCount)) {
      validatedByK.set(winningSlip.legsCount, { slip: winningSlip, score: Infinity });
    }

    const sortedKeys = Array.from(validatedByK.keys()).sort((a, b) => a - b).slice(0, 4);
    if (sortedKeys.length === 0) return [];

    let bestK: number | null = winningSlip ? winningSlip.legsCount : sortedKeys[0];
    if (!winningSlip) {
      let bestScore = -Infinity;
      for (const k of sortedKeys) {
        const v = validatedByK.get(k);
        if (v && v.score > bestScore) {
          bestScore = v.score;
          bestK = k;
        }
      }
    }

    return sortedKeys.map((k) => {
      const found = validatedByK.get(k)!;
      const isBest = k === bestK;
      found.slip.isBestForTarget = isBest;
      return {
        legsCount: k,
        slip: found.slip,
        isBest,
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

  const buildVariantSlipsFromInBand = (
    fallbackPrimary?: BuiltSlip | null
  ): SlipVariantTabEntry[] => {
    const pool = [...completedInBand];
    if (pool.length === 0) {
      if (!fallbackPrimary) {
        return [
          { variant: 'safest', label: 'Safest', slip: null, unavailableReason: 'No combination reached the target band.' },
          { variant: 'balanced', label: 'Balanced', slip: null, unavailableReason: 'No combination reached the target band.' },
          { variant: 'max_odds', label: 'Max odds', slip: null, unavailableReason: 'No combination reached the target band.' },
        ];
      }
      const mkVariant = (
        v: SlipVariantKey,
        label: 'Safest' | 'Balanced' | 'Max odds',
        st: SlipBuildStyle
      ): BuiltSlip =>
        buildSlipObject({
          legs: fallbackPrimary.legs,
          rank: v === 'safest' ? 1 : v === 'balanced' ? 2 : 3,
          targetOdds: fallbackPrimary.targetOdds,
          style: st,
          riskLevel: fallbackPrimary.riskLevel,
          minTier: fallbackPrimary.minTier,
          nowIso,
          calibrationRows: options.calibrationRows,
          isClosestFallback: fallbackPrimary.isClosestFallback,
          closestWarningText: fallbackPrimary.closestWarningText,
          isBestForTarget: v === 'safest',
          bandTradeoffText: fallbackPrimary.bandTradeoffText,
          variant: v,
          variantLabel: label,
        });
      return [
        { variant: 'safest', label: 'Safest', slip: mkVariant('safest', 'Safest', 'safest') },
        { variant: 'balanced', label: 'Balanced', slip: mkVariant('balanced', 'Balanced', 'balanced') },
        { variant: 'max_odds', label: 'Max odds', slip: mkVariant('max_odds', 'Max odds', 'bold') },
      ];
    }

    const sigOf = (legs: SlipCandidateLeg[]) =>
      legs
        .map((l) => `${l.matchId}:${l.marketCode}`)
        .sort()
        .join('|');

    const dedupedBySig = new Map<string, { state: SearchState; score: number }>();
    for (const item of pool) {
      const sig = sigOf(item.state.legs);
      const prev = dedupedBySig.get(sig);
      if (!prev || item.score > prev.score) {
        dedupedBySig.set(sig, item);
      }
    }
    const uniquePool = Array.from(dedupedBySig.values());

    // Build candidate BuiltSlips bounded to top candidates by probability, odds, and score
    const byProb = [...uniquePool].sort(
      (a, b) =>
        b.state.combinedProb * b.state.corrMultiplier -
          a.state.combinedProb * a.state.corrMultiplier ||
        a.state.legs.length - b.state.legs.length
    );
    const byOddsDesc = [...uniquePool].sort(
      (a, b) =>
        b.state.combinedOdds - a.state.combinedOdds ||
        b.state.combinedProb * b.state.corrMultiplier -
          a.state.combinedProb * a.state.corrMultiplier
    );
    const byScore = [...uniquePool].sort((a, b) => b.score - a.score);

    const shortlist = new Map<string, SearchState>();
    for (const arr of [byProb.slice(0, 15), byOddsDesc.slice(0, 20), byScore.slice(0, 15)]) {
      for (const e of arr) {
        const s = sigOf(e.state.legs);
        if (!shortlist.has(s)) shortlist.set(s, e.state);
      }
    }

    const validatedSlips: Array<{ sig: string; slip: BuiltSlip }> = [];
    for (const [sig, st] of shortlist.entries()) {
      const built = finalizeAndValidate(st.legs, 1, false);
      if (built) {
        validatedSlips.push({ sig, slip: built });
      }
    }

    if (validatedSlips.length === 0) {
      return buildVariantSlipsFromInBand(fallbackPrimary ?? null);
    }

    // 1. Safest: max estimated hit chance in band
    const safestPick = [...validatedSlips].sort(
      (a, b) =>
        b.slip.estimatedHitChancePct - a.slip.estimatedHitChancePct ||
        a.slip.legsCount - b.slip.legsCount ||
        Math.abs(a.slip.combinedOdds - targetOdds) - Math.abs(b.slip.combinedOdds - targetOdds)
    )[0];

    const safestHitPct = safestPick.slip.estimatedHitChancePct;
    const minHitForMaxOdds = safestHitPct * 0.5;

    // 2. Max odds: highest combined odds with hit chance >= 0.5 * safestHitPct
    const eligibleForMaxOdds = validatedSlips.filter(
      (x) => x.slip.estimatedHitChancePct >= minHitForMaxOdds - 1e-6
    );
    const maxOddsPick =
      eligibleForMaxOdds.sort(
        (a, b) =>
          b.slip.combinedOdds - a.slip.combinedOdds ||
          b.slip.estimatedHitChancePct - a.slip.estimatedHitChancePct ||
          (a.sig !== safestPick.sig ? -1 : 1)
      )[0] || safestPick;

    // 3. Balanced: best balance between hit chance and proximity/odds
    const maxProb = Math.max(...validatedSlips.map((x) => x.slip.estimatedHitChancePct), 1);
    const maxOddsVal = Math.max(...validatedSlips.map((x) => x.slip.combinedOdds), 1.01);
    const bandWidth = Math.max(0.2, upperBound - lowerBound);
    const scoredBalanced = [...validatedSlips].sort((a, b) => {
      const scoreFn = (x: { sig: string; slip: BuiltSlip }) => {
        const probNorm = x.slip.estimatedHitChancePct / maxProb;
        const proxNorm = Math.max(
          0,
          1 - Math.abs(x.slip.combinedOdds - targetOdds) / bandWidth
        );
        const oddsNorm = x.slip.combinedOdds / maxOddsVal;
        const distinctBonus =
          x.sig !== safestPick.sig && x.sig !== maxOddsPick.sig ? 0.08 : 0;
        return 0.55 * probNorm + 0.30 * proxNorm + 0.15 * oddsNorm + distinctBonus;
      };
      return scoreFn(b) - scoreFn(a);
    });
    const balancedPick = scoredBalanced[0] || safestPick;

    const toVariantBuilt = (
      entry: { sig: string; slip: BuiltSlip },
      variant: SlipVariantKey,
      label: 'Safest' | 'Balanced' | 'Max odds',
      rankNum: number,
      styleVal: SlipBuildStyle
    ): BuiltSlip =>
      buildSlipObject({
        legs: entry.slip.legs,
        rank: rankNum,
        targetOdds: entry.slip.targetOdds,
        style: styleVal,
        riskLevel: entry.slip.riskLevel,
        minTier: entry.slip.minTier,
        nowIso,
        calibrationRows: options.calibrationRows,
        isClosestFallback: false,
        isBestForTarget: variant === 'safest',
        bandTradeoffText: entry.slip.bandTradeoffText,
        variant,
        variantLabel: label,
      });

    return [
      {
        variant: 'safest',
        label: 'Safest',
        slip: toVariantBuilt(safestPick, 'safest', 'Safest', 1, 'safest'),
      },
      {
        variant: 'balanced',
        label: 'Balanced',
        slip: toVariantBuilt(balancedPick, 'balanced', 'Balanced', 2, 'balanced'),
      },
      {
        variant: 'max_odds',
        label: 'Max odds',
        slip: toVariantBuilt(maxOddsPick, 'max_odds', 'Max odds', 3, 'bold'),
      },
    ];
  };

  if (completedInBand.length > 0) {
    const closeBand = 0.03;
    completedInBand.sort((a, b) => {
      const devA = Math.abs(a.state.combinedOdds / targetOdds - 1) <= closeBand ? 0 : 1;
      const devB = Math.abs(b.state.combinedOdds / targetOdds - 1) <= closeBand ? 0 : 1;
      if (devA !== devB) return devA - devB;
      if (a.state.legs.length !== b.state.legs.length) {
        return a.state.legs.length - b.state.legs.length;
      }
      const probA = a.state.combinedProb * a.state.corrMultiplier;
      const probB = b.state.combinedProb * b.state.corrMultiplier;
      if (Math.abs(probB - probA) > 1e-6) return probB - probA;
      if (Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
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
      const variantSlips = buildVariantSlipsFromInBand(results[0]);
      for (const v of variantSlips) {
        if (v.slip) v.slip.bandTradeoffText = bandTradeoffText;
      }
      return {
        slips: results,
        variantSlips,
        bestByLegCount,
        bandTradeoffText,
        combinationsInBand: completedInBand.length,
        eligibleMatches,
        eligibleLegs,
        rejectedByRiskOrTier,
        usedClosestFallback: false,
        cannotReachTarget: false,
        maxReachableOdds: reachable.maxReachableOdds,
        maxReachableLegs: reachable.maxReachableLegs,
        maxReachableMessage,
        boldCandidates,
        timedOut,
      };
    }
  }

  // The pool can reach the target in theory, but nothing near it passed the risk and tier checks.
  // Say that plainly instead of "not enough games" (which is untrue here).
  const poolReachesTarget = reachable.maxReachableOdds !== null && reachable.maxReachableOdds >= lowerBound;
  const blockedByChecksMsg = poolReachesTarget
    ? `No slip near ${formatOddsNumber(targetOdds)} odds passed the ${risk.replace(/_/g, ' ')} checks${
        timedOut ? ' before the search ran out of time' : ''
      }. Eligible legs alone could reach ${formatOddsNumber(
        reachable.maxReachableOdds as number
      )} odds, but only by stacking legs that fail those checks. Try a different risk level, a lower target or more days.${summarizeRejections()}`
    : null;

  // A target far above what this risk level is built for: point to the level that fits.
  const aboveRiskCeilingMsg = riskCeilingAdvice(targetOdds, risk);

  const cannotReachMsg =
    maxReachableMessage ||
    (aboveRiskCeilingMsg && blockedByChecksMsg
      ? `${aboveRiskCeilingMsg} ${blockedByChecksMsg}`
      : aboveRiskCeilingMsg) ||
    blockedByChecksMsg ||
    (reachable.maxReachableOdds !== null
      ? `Not enough games to reach ${formatOddsNumber(targetOdds)} odds. ${eligibleLegs} eligible ${
          eligibleLegs === 1 ? 'leg exists' : 'legs exist'
        }; maximum reachable is ${formatOddsNumber(reachable.maxReachableOdds)} odds.`
      : `Not enough games to reach ${formatOddsNumber(targetOdds)} odds with ${eligibleLegs} eligible ${
          eligibleLegs === 1 ? 'leg' : 'legs'
        }.`);

  if (allowClosestFallback && bestClosestState) {
    const cs = bestClosestState as SearchState;
    const preOdds = roundOdds(cs.combinedOdds);
    const preHitPct = Math.round(cs.combinedProb * cs.corrMultiplier * 1000) / 10;
    const closestWarningText =
      preOdds < lowerBound && poolReachesTarget
        ? cleanDisplayText(
            `No slip near ${formatOddsNumber(targetOdds)} odds passed the ${risk.replace(/_/g, ' ')} checks. Closest that does: ${formatOddsNumber(
              preOdds
            )} odds (${preHitPct.toFixed(1)}% hit chance). No weak legs padded.${summarizeRejections()}`
          )
        : preOdds < lowerBound
        ? cleanDisplayText(
            `Not enough games to reach ${formatOddsNumber(targetOdds)} odds. ${eligibleLegs} eligible ${
              eligibleLegs === 1 ? 'leg exists' : 'legs exist'
            }; closest available is ${formatOddsNumber(
              preOdds
            )} odds (${preHitPct.toFixed(1)}% hit chance). No weak legs padded.`
          )
        : cleanDisplayText(
            `Closest combination overshoots ${formatOddsNumber(
              targetOdds
            )} to ${formatOddsNumber(
              preOdds
            )} odds (${preHitPct.toFixed(1)}% hit chance). No weak legs padded.`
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
        usedClosestFallback: true,
        cannotReachTarget: true,
        maxReachableOdds: reachable.maxReachableOdds,
        maxReachableLegs: reachable.maxReachableLegs,
        maxReachableMessage: cannotReachMsg,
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
    usedClosestFallback: false,
    cannotReachTarget: true,
    maxReachableOdds: reachable.maxReachableOdds,
    maxReachableLegs: reachable.maxReachableLegs,
    maxReachableMessage: cannotReachMsg,
    boldCandidates,
    timedOut,
  };
}
