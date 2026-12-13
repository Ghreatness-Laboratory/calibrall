import type { SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';
import {
  BOLD_LEG_CONFIG,
  getMaxLegsForTargetOdds,
  normalizeSlipRiskLevel,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
} from '@/lib/tiers';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import {
  isBothTeamsCardsMarketCode,
  isBothTeamsCardsPromoted,
} from '@/lib/prediction/bothTeamsCards';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { SLIP_MODEL_CONFIG } from './slipModelConfig';
import {
  addBoldLegToSlip,
  buildSlipObject,
  computeCalibratedSlipProbabilityFromRows,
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
  SlipOddsBasis,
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
  bandId?: '1.50_to_1.55' | '1.55_to_1.60' | null;
  minLegs?: number;
  maxLegs?: number;
  minCombinedOdds?: number;
  maxCombinedOdds?: number;
  minLegProbabilityOverride?: number;
  strictRealOnly?: boolean;
  style?: SlipBuildStyle;
  riskLevel?: SlipRiskLevel;
  minTier?: SlipMinTierFilter;
  oddsBasis?: SlipOddsBasis;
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

export function formatHonestCeilingMessage(params: {
  reachableOdds: number;
  hitChancePct: number;
  calibratedProbability: number;
  legsCount: number;
  targetOdds: number;
}): string {
  const xText = formatOddsNumber(params.reachableOdds);
  const yText =
    params.hitChancePct < 1
      ? params.hitChancePct.toFixed(2)
      : params.hitChancePct.toFixed(1);
  const targetText = Number.isInteger(params.targetOdds)
    ? String(params.targetOdds)
    : formatOddsNumber(params.targetOdds);
  const legsLabel = params.legsCount === 1 ? 'leg' : 'legs';
  const base = `Maximum reachable today: ${xText} odds (hit chance ${yText}%) with ${params.legsCount} ${legsLabel}. Your target of ${targetText} needs more fixtures or higher-priced picks.`;
  if (params.targetOdds >= 100) {
    const oneInX = Math.max(
      2,
      Math.round(1 / Math.max(0.00001, params.calibratedProbability))
    );
    return `${base} Very unlikely: a slip like this lands about 1 time in ${oneInX.toLocaleString('en-US')}.`;
  }
  return base;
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
  staleCount: number;
  modelFairCount: number;
  overroundSum: number;
  overroundCount: number;
  ultraShortCount: number;
  ultraShortWorthwhile: boolean;
  extraLeagueDayPairs: number;
  extraFavPairs: number;
  extraOverPairs: number;
  extraSameMatchCardPairs: number;
  corrMultiplier: number;
}

const CORR_PAIR_MULT = SLIP_MODEL_CONFIG.sameLeagueSameDayCorrelation?.perPairDiscountMultiplier ?? 0.985;
const CORR_FAV_MULT = SLIP_MODEL_CONFIG.sameLeagueSameDayCorrelation?.favoritePairDiscountMultiplier ?? 0.985;
const SAME_MATCH_CARD_CORR_MULT = 0.90;
const MAX_SAME_LEAGUE_IDENTICAL_MARKET = 2;

function isCardMarketLeg(leg: Pick<SlipCandidateLeg, 'marketCode' | 'marketGroup'>): boolean {
  const code = String(leg.marketCode || '').toUpperCase();
  return (
    leg.marketGroup === 'cards' ||
    code.startsWith('CARDS_') ||
    code.startsWith('TEAM_CARDS_') ||
    code.startsWith('BOOKING_POINTS_')
  );
}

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
    staleCount: leg.oddsSourceType === 'real_bookmaker' && leg.isStalePrice ? 1 : 0,
    modelFairCount: leg.oddsSourceType === 'model_fair' ? 1 : 0,
    overroundSum: ov ?? 0,
    overroundCount: ov !== null ? 1 : 0,
    ultraShortCount: isUltraShort ? 1 : 0,
    ultraShortWorthwhile: false,
    extraLeagueDayPairs: 0,
    extraFavPairs: 0,
    extraOverPairs: 0,
    extraSameMatchCardPairs: 0,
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
  const legIsCard = isCardMarketLeg(leg);
  const legIsBtc = isBothTeamsCardsMarketCode(leg.marketCode);

  let hasSameLeagueDay = false;
  let hasSameFav = false;
  let hasSameOver = false;
  let hasSameMatchCardPair = false;
  for (let i = 0; i < prev.legs.length; i++) {
    const p = prev.legs[i];
    if (prev.compLowers[i] === legCompLower && prev.days[i] === legDay) {
      hasSameLeagueDay = true;
      if (legFav && p.calibratedProbability >= 0.65) hasSameFav = true;
      if (legOver && isOverBttsLeg(p)) hasSameOver = true;
    }
    if (
      legIsCard &&
      leg.matchId &&
      p.matchId === leg.matchId &&
      isCardMarketLeg(p) &&
      (legIsBtc || isBothTeamsCardsMarketCode(p.marketCode))
    ) {
      hasSameMatchCardPair = true;
    }
  }

  const extraLeagueDayPairs = prev.extraLeagueDayPairs + (hasSameLeagueDay ? 1 : 0);
  const extraFavPairs = prev.extraFavPairs + (hasSameFav ? 1 : 0);
  const extraOverPairs = prev.extraOverPairs + (hasSameOver ? 1 : 0);
  const extraSameMatchCardPairs =
    prev.extraSameMatchCardPairs + (hasSameMatchCardPair ? 1 : 0);
  let corrMultiplier = prev.corrMultiplier;
  if (hasSameLeagueDay || hasSameMatchCardPair) {
    let m = 1.0;
    if (extraLeagueDayPairs > 0) m *= Math.pow(CORR_PAIR_MULT, extraLeagueDayPairs);
    if (extraFavPairs > 0) m *= Math.pow(CORR_FAV_MULT, extraFavPairs * 0.5);
    if (extraOverPairs > 0) m *= Math.pow(0.992, extraOverPairs);
    if (extraSameMatchCardPairs > 0) {
      m *= Math.pow(SAME_MATCH_CARD_CORR_MULT, extraSameMatchCardPairs);
    }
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
    staleCount: prev.staleCount + (leg.oddsSourceType === 'real_bookmaker' && leg.isStalePrice ? 1 : 0),
    modelFairCount: prev.modelFairCount + (leg.oddsSourceType === 'model_fair' ? 1 : 0),
    overroundSum: prev.overroundSum + (ov ?? 0),
    overroundCount: prev.overroundCount + (ov !== null ? 1 : 0),
    ultraShortCount: prev.ultraShortCount + (isUltraShort ? 1 : 0),
    ultraShortWorthwhile: prev.ultraShortWorthwhile || worthwhile,
    extraLeagueDayPairs,
    extraFavPairs,
    extraOverPairs,
    extraSameMatchCardPairs,
    corrMultiplier,
  };
}

function scoreCompletedState(
  state: SearchState,
  risk: SlipRiskLevel,
  targetOdds: number,
  strictBoundsMode: boolean = false,
  isFairOddsMode: boolean = false
): number {
  const legCount = state.legs.length;
  const logTarget = Math.log(targetOdds);
  const logGap = Math.abs(state.logOdds - logTarget);

  const corrAdjustedLogProb = state.logProb + Math.log(state.corrMultiplier);

  if (strictBoundsMode) {
    // Strictly maximize calibrated slip hit chance with real-price preference (fresh > stale > fair)
    return (
      corrAdjustedLogProb +
      (isFairOddsMode
        ? 0
        : state.realPricedCount * 0.002 -
          state.staleCount * 0.02 -
          state.modelFairCount * 1.0) -
      logGap * 1e-4
    );
  }

  const avgOverround = state.overroundCount > 0 ? state.overroundSum / state.overroundCount : 1.045;
  const overroundPenalty = isFairOddsMode ? 0 : Math.max(0, avgOverround - 1.0) * 1.1;
  const ultraShortPenalty =
    state.ultraShortCount > 0
      ? state.ultraShortCount * (state.ultraShortWorthwhile ? 0.025 : 0.09)
      : 0;

  // Strongly prefer legs with fresh real bookmaker prices in real mode; zero penalty in fair-odds mode
  const realOddsBonus = isFairOddsMode
    ? 0
    : state.realPricedCount * 0.025 - state.staleCount * 0.08 - state.modelFairCount * 0.45;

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
    const requiredDiff = minLen <= 1 ? 1 : 2;
    if (minLen - shared < requiredDiff) {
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
    if (isBothTeamsCardsMarketCode(c.marketCode) && !isBothTeamsCardsPromoted()) return false;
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
  const minReq = effectiveMaxLegs <= 1 ? 1 : 2;
  if (byMatch.size < minReq) {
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

  if (chosen.length < minReq) {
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
  const requestedMinLegs = Math.max(
    1,
    Math.min(requestedMaxLegs, Math.round(Number(options.minLegs ?? 1)))
  );
  const hasStrictBounds =
    typeof options.minCombinedOdds === 'number' &&
    Number.isFinite(options.minCombinedOdds) &&
    typeof options.maxCombinedOdds === 'number' &&
    Number.isFinite(options.maxCombinedOdds);
  const minLegProbFloor =
    typeof options.minLegProbabilityOverride === 'number' &&
    Number.isFinite(options.minLegProbabilityOverride)
      ? options.minLegProbabilityOverride
      : options.bandId === '1.50_to_1.55' || options.bandId === '1.55_to_1.60'
      ? Math.min(riskCfg.minCalibratedProbability, 0.60)
      : riskCfg.minCalibratedProbability;
  const requireRealOnly = options.strictRealOnly === true;
  const inferredOddsBasis = options.oddsBasis ?? options.filterValidationRequest?.oddsBasis;
  const isFairOddsMode =
    inferredOddsBasis === 'model_fair' ||
    (inferredOddsBasis === undefined &&
      rawCandidates.length > 0 &&
      rawCandidates.every((c) => c.oddsSourceType === 'model_fair'));

  const toleranceRatio =
    options.toleranceRatio ?? SLIP_BUILDER_GLOBAL_BOUNDS.targetToleranceRatio;
  const maxResults = Math.max(1, Math.min(5, options.maxResults ?? 3));
  const beamWidth = Math.max(80, options.beamWidth ?? 160);
  const nowIso = options.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const allowClosestFallback =
    options.allowClosestFallback === true
      ? true
      : hasStrictBounds
      ? false
      : options.allowClosestFallback !== false;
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
    if (isBothTeamsCardsMarketCode(c.marketCode) && !isBothTeamsCardsPromoted()) continue;
    if (requireRealOnly && c.oddsSourceType !== 'real_bookmaker') continue;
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
    if (minTier === 'HIGH' && c.confidenceTier !== 'HIGH') {
      rejectedByRiskOrTier++;
      continue;
    }
    if (c.confidenceTier !== 'HIGH' && c.confidenceTier !== 'MEDIUM' && c.confidenceTier !== 'LOW') {
      rejectedByRiskOrTier++;
      continue;
    }
    if (risk !== 'bold') {
      if (
        c.confidenceTier === 'LOW' ||
        c.isSpeculative === true ||
        c.isExperimental === true ||
        c.marketGroup === 'goal_runs' ||
        c.passedBacktest === false
      ) {
        rejectedByRiskOrTier++;
        continue;
      }
    }
    if (c.calibratedProbability < minLegProbFloor - 1e-9) {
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

  const lowerBound = hasStrictBounds
    ? options.minCombinedOdds!
    : targetOdds * (1 - toleranceRatio);
  const upperBound = hasStrictBounds
    ? options.maxCombinedOdds!
    : targetOdds * (1 + toleranceRatio);
  const isOddsInBand = (rawOdds: number): boolean => {
    if (hasStrictBounds) {
      const rounded = roundOdds(rawOdds);
      return rounded >= lowerBound - 1e-9 && rounded <= upperBound + 1e-9 && rawOdds >= lowerBound - 1e-4;
    }
    return rawOdds >= lowerBound && rawOdds <= upperBound;
  };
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
      maxReachableOdds: null,
      maxReachableLegs: eligibleMatches,
      maxReachableMessage: null,
      boldCandidates,
      timedOut: false,
    };
  }

  // Single-match handling: allow 1-leg single in target band, or closest eligible leg when fallback enabled
  if (eligibleMatches === 1) {
    const singleHits =
      requestedMinLegs <= 1
        ? validCandidates
            .filter((l) => isOddsInBand(l.decimalOdds))
            .map((l) => {
              const st = makeSingleLegState(l);
              return { state: st, score: scoreCompletedState(st, risk, targetOdds, hasStrictBounds, isFairOddsMode) };
            })
            .sort((a, b) => b.score - a.score)
        : [];

    if (singleHits.length > 0 && requestedMaxLegs >= 1) {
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
        bandId: options.bandId,
      });
      return {
        slips: [singleSlip],
        bestByLegCount: [
          { legsCount: 1, slip: singleSlip, isBest: true },
          { legsCount: 2, slip: null, isBest: false, reasonIfUnavailable: 'Only 1 eligible match available' },
          { legsCount: 3, slip: null, isBest: false, reasonIfUnavailable: 'Only 1 eligible match available' },
          { legsCount: 4, slip: null, isBest: false, reasonIfUnavailable: 'Only 1 eligible match available' },
        ],
        combinationsInBand: singleHits.length,
        eligibleMatches,
        eligibleLegs,
        rejectedByRiskOrTier,
        usedClosestFallback: false,
        maxReachableOdds: roundOdds(Math.max(...validCandidates.map((l) => l.decimalOdds))),
        maxReachableLegs: 1,
        maxReachableMessage: null,
        boldCandidates,
        timedOut: false,
      };
    }

    if (allowClosestFallback && requestedMinLegs <= 1 && requestedMaxLegs >= 1) {
      const singleClosest = [...validCandidates]
        .map((l) => {
          const st = makeSingleLegState(l);
          const gap = Math.abs(st.logOdds - logTarget);
          return {
            state: st,
            score: scoreCompletedState(st, risk, targetOdds, false, isFairOddsMode) - gap * 10.0,
          };
        })
        .sort((a, b) => b.score - a.score);
      if (singleClosest.length > 0) {
        const topState = singleClosest[0].state;
        const preOdds = roundOdds(topState.combinedOdds);
        const preHitPct = Math.round(topState.combinedProb * 1000) / 10;
        const closestWarningText = cleanDisplayText(
          `Only 1 eligible match available: closest single leg is ${formatOddsNumber(
            preOdds
          )} odds (target ${formatOddsNumber(targetOdds)}, hit chance ${preHitPct.toFixed(1)}%).`
        );
        const closestSingle = buildSlipObject({
          legs: topState.legs,
          rank: 1,
          targetOdds,
          style: styleForRecord,
          riskLevel: risk,
          minTier,
          nowIso,
          calibrationRows: options.calibrationRows,
          isClosestFallback: true,
          closestWarningText,
          isBestForTarget: true,
          bandId: options.bandId,
        });
        return {
          slips: [closestSingle],
          bestByLegCount: [
            { legsCount: 1, slip: closestSingle, isBest: true },
            { legsCount: 2, slip: null, isBest: false, reasonIfUnavailable: 'Only 1 eligible match available' },
            { legsCount: 3, slip: null, isBest: false, reasonIfUnavailable: 'Only 1 eligible match available' },
            { legsCount: 4, slip: null, isBest: false, reasonIfUnavailable: 'Only 1 eligible match available' },
          ],
          combinationsInBand: 0,
          eligibleMatches,
          eligibleLegs,
          rejectedByRiskOrTier,
          usedClosestFallback: true,
          maxReachableOdds: roundOdds(Math.max(...validCandidates.map((l) => l.decimalOdds))),
          maxReachableLegs: 1,
          maxReachableMessage: null,
          boldCandidates,
          timedOut: false,
        };
      }
    }

    return {
      slips: [],
      combinationsInBand: 0,
      eligibleMatches,
      eligibleLegs,
      rejectedByRiskOrTier,
      usedClosestFallback: false,
      maxReachableOdds: null,
      maxReachableLegs: eligibleMatches,
      maxReachableMessage: null,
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

  let effectiveMaxReachableOdds = reachable.maxReachableOdds;
  let effectiveMaxReachableLegs = reachable.maxReachableLegs;
  let maxReachableMessage: string | null = null;
  if (effectiveMaxReachableOdds !== null && effectiveMaxReachableOdds < lowerBound) {
    const reachCal =
      reachable.maxLegsList.length > 0
        ? computeCalibratedSlipProbabilityFromRows(reachable.maxLegsList, options.calibrationRows)
        : null;
    maxReachableMessage = reachCal
      ? formatHonestCeilingMessage({
          reachableOdds: effectiveMaxReachableOdds,
          hitChancePct: reachCal.estimatedHitChancePct,
          calibratedProbability: reachCal.calibratedProbability,
          legsCount: effectiveMaxReachableLegs,
          targetOdds,
        })
      : formatHonestCeilingMessage({
          reachableOdds: effectiveMaxReachableOdds,
          hitChancePct: Math.round((1 / Math.max(1.01, effectiveMaxReachableOdds)) * 1000) / 10,
          calibratedProbability: 1 / Math.max(1.01, effectiveMaxReachableOdds),
          legsCount: effectiveMaxReachableLegs,
          targetOdds,
        });
  }

  // Consider ALL eligible markets per fixture (no Fixtures top-pick pruning/bias in builder mode)
  const maxPerMatch = eligibleMatches > 120 ? 6 : eligibleMatches > 80 ? 8 : 14;
  interface MatchBucket {
    matchId: string;
    compLower: string;
    legs: SlipCandidateLeg[];
    marketUppers: string[];
    days: string[];
    logOdds: number[];
    logProb: number[];
    maxLogOdds: number;
    maxNonU60LogOdds: number;
    u60Bonus: number;
    maxProb: number;
  }

  const sourceRank = (l: SlipCandidateLeg) =>
    l.oddsSourceType === 'real_bookmaker' ? (l.isStalePrice ? 1 : 0) : 2;

  const getOddsBracket = (odds: number): number => {
    if (odds < 1.18) return 0;
    if (odds < 1.32) return 1;
    if (odds < 1.50) return 2;
    if (odds < 1.75) return 3;
    if (odds < 2.15) return 4;
    if (odds < 2.75) return 5;
    return 6;
  };

  const rawBuckets: MatchBucket[] = [];
  for (const [matchId, rawMatchLegs] of byMatch.entries()) {
    const sortedLegs = [...rawMatchLegs].sort((a, b) => {
      const sr = sourceRank(a) - sourceRank(b);
      if (sr !== 0) return sr;
      const probDiff = b.calibratedProbability - a.calibratedProbability;
      if (Math.abs(probDiff) > 0.003) return probDiff;
      const aChecks = a.scorecardChecksPassed ?? 0;
      const bChecks = b.scorecardChecksPassed ?? 0;
      if (bChecks !== aChecks) return bChecks - aChecks;
      return b.decimalOdds - a.decimalOdds;
    });

    const chosenForMatch: SlipCandidateLeg[] = [];
    const seenCodesForMatch = new Set<string>();
    const seenBrackets = new Set<number>();

    // Pass 1: preserve the highest-probability representative in each odds bracket across all families
    for (const leg of sortedLegs) {
      if (chosenForMatch.length >= maxPerMatch) break;
      const br = getOddsBracket(leg.decimalOdds);
      if (seenBrackets.has(br)) continue;
      seenBrackets.add(br);
      seenCodesForMatch.add(leg.marketCode);
      chosenForMatch.push(leg);
    }

    // Pass 2: fill remaining slots with best probability candidates across distinct market families/codes
    for (const leg of sortedLegs) {
      if (chosenForMatch.length >= maxPerMatch) break;
      if (seenCodesForMatch.has(leg.marketCode)) continue;
      const tooClose = chosenForMatch.some(
        (existing) =>
          existing.oddsSourceType === leg.oddsSourceType &&
          existing.marketGroup === leg.marketGroup &&
          Math.abs(existing.decimalOdds - leg.decimalOdds) < 0.015 &&
          existing.calibratedProbability >= leg.calibratedProbability
      );
      if (!tooClose) {
        seenCodesForMatch.add(leg.marketCode);
        chosenForMatch.push(leg);
      }
    }

    // Ensure the highest-odds eligible leg for this match is retained for target reachability
    const highestOddsLeg = [...sortedLegs].sort(
      (a, b) => sourceRank(a) - sourceRank(b) || b.decimalOdds - a.decimalOdds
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
      const maxLogOdds = Math.max(...logOdds);
      let maxNonU60LogOdds = 0;
      let hasNonU60 = false;
      for (let idx = 0; idx < chosenForMatch.length; idx++) {
        if (chosenForMatch[idx].calibratedProbability >= 0.60 && (!hasNonU60 || logOdds[idx] > maxNonU60LogOdds)) {
          maxNonU60LogOdds = logOdds[idx];
          hasNonU60 = true;
        }
      }
      const u60Bonus = Math.max(0, maxLogOdds - (hasNonU60 ? maxNonU60LogOdds : 0));
      rawBuckets.push({
        matchId,
        compLower: chosenForMatch[0].competitionId.toLowerCase(),
        legs: chosenForMatch,
        marketUppers: chosenForMatch.map((l) => l.marketCode.toUpperCase()),
        days: chosenForMatch.map((l) => l.kickoffTime.slice(0, 10)),
        logOdds,
        logProb,
        maxLogOdds,
        maxNonU60LogOdds: hasNonU60 ? maxNonU60LogOdds : 0,
        u60Bonus,
        maxProb: Math.max(...chosenForMatch.map((l) => l.calibratedProbability)),
      });
    }
  }

  // Order matchGroups by interleaving best-probability matches and highest-odds matches
  // For higher fair-odds targets (>2.5), prioritize highest-odds matches first so multi-leg paths reach target quickly.
  const byProbMatches = [...rawBuckets].sort(
    (a, b) => b.maxProb - a.maxProb || b.maxLogOdds - a.maxLogOdds
  );
  const byOddsMatches = [...rawBuckets].sort(
    (a, b) => b.maxLogOdds - a.maxLogOdds || b.maxProb - a.maxProb
  );
  const preferOddsOrder = isFairOddsMode && targetOdds > 2.5;
  const matchGroups: MatchBucket[] = [];
  const addedMatchIds = new Set<string>();
  for (let i = 0; i < rawBuckets.length; i++) {
    const primary = preferOddsOrder ? byOddsMatches[i] : byProbMatches[i];
    if (primary && !addedMatchIds.has(primary.matchId)) {
      addedMatchIds.add(primary.matchId);
      matchGroups.push(primary);
    }
    const secondary = preferOddsOrder ? byProbMatches[i] : byOddsMatches[i];
    if (secondary && !addedMatchIds.has(secondary.matchId)) {
      addedMatchIds.add(secondary.matchId);
      matchGroups.push(secondary);
    }
  }

  // Precompute tight suffix upper bounds respecting effectiveMaxLegs and maxUnder60Legs
  const numMatches = matchGroups.length;
  const suffixNonU60Cap: number[][] = new Array(numMatches);
  const suffixU60BonusCap: number[][] = new Array(numMatches);
  const maxU60Allowed = riskCfg.maxUnder60Legs;

  const runningNonU60: number[] = [];
  const runningU60Bonus: number[] = [];
  for (let mIdx = numMatches - 1; mIdx >= 0; mIdx--) {
    const capNonU60 = new Array<number>(effectiveMaxLegs + 1).fill(0);
    const capU60 = new Array<number>(maxU60Allowed + 1).fill(0);
    let acc = 0;
    for (let j = 0; j < Math.min(effectiveMaxLegs, runningNonU60.length); j++) {
      acc += runningNonU60[j];
      capNonU60[j + 1] = acc;
    }
    for (let j = runningNonU60.length + 1; j <= effectiveMaxLegs; j++) {
      capNonU60[j] = acc;
    }
    let accU = 0;
    for (let j = 0; j < Math.min(maxU60Allowed, runningU60Bonus.length); j++) {
      accU += runningU60Bonus[j];
      capU60[j + 1] = accU;
    }
    for (let j = runningU60Bonus.length + 1; j <= maxU60Allowed; j++) {
      capU60[j] = accU;
    }
    suffixNonU60Cap[mIdx] = capNonU60;
    suffixU60BonusCap[mIdx] = capU60;

    const cur = matchGroups[mIdx];
    runningNonU60.push(cur.maxNonU60LogOdds);
    runningNonU60.sort((a, b) => b - a);
    if (runningNonU60.length > effectiveMaxLegs) runningNonU60.length = effectiveMaxLegs;

    if (maxU60Allowed > 0 && cur.u60Bonus > 0) {
      runningU60Bonus.push(cur.u60Bonus);
      runningU60Bonus.sort((a, b) => b - a);
      if (runningU60Bonus.length > maxU60Allowed) runningU60Bonus.length = maxU60Allowed;
    }
  }

  const getMaxRemainingLogAfter = (mIdx: number, remLegs: number, usedU60: number): number => {
    if (remLegs <= 0 || mIdx >= numMatches - 1) return 0;
    const remU60 = Math.max(0, Math.min(remLegs, maxU60Allowed - usedU60));
    const base = suffixNonU60Cap[mIdx][Math.min(effectiveMaxLegs, remLegs)] ?? 0;
    const bonus = remU60 > 0 ? (suffixU60BonusCap[mIdx][remU60] ?? 0) : 0;
    return base + bonus;
  };

  let minLogOddsGlobal = Infinity;
  for (const m of matchGroups) {
    for (const lo of m.logOdds) {
      if (lo < minLogOddsGlobal) minLogOddsGlobal = lo;
    }
  }

  const isCeilingSearch =
    reachable.maxReachableOdds !== null && reachable.maxReachableOdds < lowerBound;
  let minLegsNeededIdx = -1;
  for (let len = 1; len <= effectiveMaxLegs; len++) {
    const capForLen =
      (runningNonU60.slice(0, len).reduce((a, b) => a + b, 0)) +
      (runningU60Bonus.slice(0, Math.min(len, maxU60Allowed)).reduce((a, b) => a + b, 0));
    if (capForLen >= logTarget) {
      minLegsNeededIdx = len;
      break;
    }
  }
  const estimatedGoalLegs = isCeilingSearch
    ? Math.max(1, reachable.maxReachableLegs || effectiveMaxLegs)
    : minLegsNeededIdx > 0
    ? Math.min(effectiveMaxLegs, minLegsNeededIdx + 1)
    : effectiveMaxLegs;
  const goalLogTotal = isCeilingSearch
    ? Math.log(Math.max(1.05, reachable.maxReachableOdds ?? targetOdds))
    : logTarget;

  const activeBeamWidth =
    options.beamWidth ?? (eligibleMatches > 120 ? 56 : eligibleMatches > 80 ? 88 : beamWidth);
  const maxMatchesPerNode =
    matchGroups.length > 140
      ? 32
      : matchGroups.length > 80
      ? 45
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

  let bestClosestState: SearchState | null = null;
  let bestClosestScore = -Infinity;
  let bestClosestGap = Infinity;

  const considerClosest = (s: SearchState) => {
    const minLegsForClosest =
      options.bandId || requestedMaxLegs < 2 || eligibleMatches < 2 ? requestedMinLegs : 2;
    if (s.legs.length < minLegsForClosest) return;
    const gap = Math.abs(s.logOdds - logTarget);
    const corrAdjLogProb = s.logProb + Math.log(s.corrMultiplier);
    const fallbackScore = isFairOddsMode
      ? -gap * 10.0 + corrAdjLogProb * 0.15 - 0.005 * s.legs.length
      : -gap * 10.0 +
        corrAdjLogProb * 0.20 +
        s.realPricedCount * 0.05 -
        s.staleCount * 0.05 -
        s.modelFairCount * 0.10;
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
      const idealLogAtK = (goalLogTotal * depthK) / Math.max(depthK, estimatedGoalLegs);
      const paceWeight = isCeilingSearch ? 0.5 : logTarget > 1.2 ? 1.2 : 0.35;
      const sortedRest = nodes
        .filter((n) => !used.has(n))
        .sort((a, b) => {
          const sa = a.rankScore - Math.abs(a.state.logOdds - idealLogAtK) * paceWeight;
          const sb = b.rankScore - Math.abs(b.state.logOdds - idealLogAtK) * paceWeight;
          return sb - sa;
        });
      for (let i = 0; i < Math.min(remainingCap, sortedRest.length); i++) {
        chosen.push(sortedRest[i]);
      }
    }
    return chosen;
  };

  // Single-leg combinations in [lowerBound, upperBound] (and closest fallback consideration)
  if (requestedMinLegs <= 1) {
    for (let i = 0; i < validCandidates.length; i++) {
      const leg = validCandidates[i];
      const singleState = makeSingleLegState(leg);
      considerClosest(singleState);
      if (isOddsInBand(leg.decimalOdds)) {
        recordInBand({
          state: singleState,
          score: scoreCompletedState(singleState, risk, targetOdds, hasStrictBounds, isFairOddsMode),
        });
      }
    }
  }

  const computeFrontierRank = (st: SearchState, mIdx: number): number => {
    const matchOrderBias =
      effectiveMaxLegs >= 6 ? -0.025 * (mIdx / Math.max(1, numMatches)) : 0;
    if (isCeilingSearch) {
      const corrAdjLogProb = st.logProb + Math.log(st.corrMultiplier);
      return (
        st.logOdds * 2.0 +
        corrAdjLogProb * 0.25 +
        (isFairOddsMode ? 0 : st.realPricedCount * 0.02 - st.staleCount * 0.05) +
        matchOrderBias
      );
    }
    return scoreCompletedState(st, risk, targetOdds, hasStrictBounds, isFairOddsMode) + matchOrderBias;
  };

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
        if (
          !isCeilingSearch &&
          effectiveMaxLegs >= 2 &&
          leg.decimalOdds < lowerBound &&
          legLogOdds + getMaxRemainingLogAfter(mIdx, effectiveMaxLegs - 1, state.under60Count) <
            logLower - 0.02
        ) {
          continue;
        }
        frontier.push({
          lastMatchIdx: mIdx,
          state,
          rankScore: computeFrontierRank(state, mIdx),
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
          const maxRemForPrev = getMaxRemainingLogAfter(mIdx, remainingMaxLegs, prev.under60Count);
          const maxCurLogForPrev =
            prev.under60Count < maxU60Allowed ? bucket.maxLogOdds : bucket.maxNonU60LogOdds;
          if (!isCeilingSearch && prev.logOdds + maxCurLogForPrev + maxRemForPrev < logLower - 0.02) {
            continue;
          }

          let matchHadValidLeg = false;
          for (let lIdx = 0; lIdx < bucket.legs.length; lIdx++) {
            const leg = bucket.legs[lIdx];
            const nextOdds = prev.combinedOdds * leg.decimalOdds;
            if (nextOdds > upperBound * 1.15) continue;

            const nextU60Count = prev.under60Count + (leg.calibratedProbability < 0.60 ? 1 : 0);
            if (nextU60Count > maxU60Allowed) continue;

            const nextLogOdds = prev.logOdds + bucket.logOdds[lIdx];
            const maxRemAfterLeg = getMaxRemainingLogAfter(mIdx, remainingMaxLegs, nextU60Count);
            if (!isCeilingSearch && nextLogOdds + maxRemAfterLeg < logLower - 0.02) {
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
            const completedScore = scoreCompletedState(
              nextState,
              risk,
              targetOdds,
              hasStrictBounds,
              isFairOddsMode
            );
            const rankScore = computeFrontierRank(nextState, mIdx);
            const inTargetBand = k >= requestedMinLegs && isOddsInBand(nextOdds);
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
                recordInBand({ state: nextState, score: completedScore });
              }
            }

            if (
              k < effectiveMaxLegs &&
              mIdx < numMatches - 1 &&
              nextLogOdds + minLogOddsGlobal <= logUpper + 0.05
            ) {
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

  // Pass 1: Pure Beam Search enforcing variety caps (max 30% one market when >=2 markets exist, max 2 identical per league)
  // Reserve budget fractions so Pass 2/3 can still run if variety caps prevented reaching high targets or ceiling
  const canEnforceMarketCap = distinctMarkets.size >= 2;
  const canEnforceLeagueMarketCap = distinctLeagueMarkets.size >= 2 || distinctLeagues.size >= 2;
  const searchStartNowMs = Date.now();
  const pass1DeadlineMs =
    canEnforceMarketCap || canEnforceLeagueMarketCap
      ? Math.min(searchDeadlineMs, searchStartNowMs + Math.max(80, Math.round(effectiveBudgetMs * 0.55)))
      : searchDeadlineMs;
  const pass2DeadlineMs =
    canEnforceLeagueMarketCap
      ? Math.min(searchDeadlineMs, searchStartNowMs + Math.max(120, Math.round(effectiveBudgetMs * 0.80)))
      : searchDeadlineMs;

  runBeamPass({
    enforceMarketShareCap: canEnforceMarketCap,
    enforceLeagueMarketCap: canEnforceLeagueMarketCap,
    budgetDeadlineMs: pass1DeadlineMs,
  });

  // Pass 2 fallback when Pass 1 produced 0 multi-leg in-band combinations (or strict-band needs more candidates)
  const hasMultiLegInBand = completedInBand.some((e) => e.state.legs.length >= 2);
  if (
    (!hasMultiLegInBand || (hasStrictBounds && completedInBand.length < maxResults * 3)) &&
    canEnforceMarketCap &&
    Date.now() < searchDeadlineMs
  ) {
    timedOut = false;
    runBeamPass({
      enforceMarketShareCap: false,
      enforceLeagueMarketCap: canEnforceLeagueMarketCap,
      budgetDeadlineMs: pass2DeadlineMs,
    });
  }
  if (
    (completedInBand.length === 0 || (hasStrictBounds && completedInBand.length < maxResults)) &&
    canEnforceLeagueMarketCap &&
    Date.now() < searchDeadlineMs
  ) {
    timedOut = false;
    runBeamPass({
      enforceMarketShareCap: false,
      enforceLeagueMarketCap: false,
      budgetDeadlineMs: searchDeadlineMs,
    });
  }

  // Guarantee a closest fallback even when every 2-leg pair exceeds upperBound * 1.15
  if (completedInBand.length === 0 && bestClosestState === null) {
    const lowestOddsLegs = [...validCandidates].sort(
      (a, b) =>
        sourceRank(a) - sourceRank(b) ||
        a.decimalOdds - b.decimalOdds ||
        b.calibratedProbability - a.calibratedProbability
    );
    if (requestedMinLegs <= 1) {
      for (const leg of lowestOddsLegs) {
        considerClosest(makeSingleLegState(leg));
      }
    }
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
          score: scoreCompletedState(maxState, risk, targetOdds, hasStrictBounds, isFairOddsMode),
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
      bandId: options.bandId,
    });
    if (useStrictFullValidation) {
      const check = validateSlipAgainstFilters(built, validationReq, {
        nowMs,
        skipDayFilter: options.skipDayFilterInValidation,
        maxLegsAllowed: effectiveMaxLegs,
        minLegsAllowed: requestedMinLegs,
        minCombinedOdds: hasStrictBounds && !isClosest ? lowerBound : undefined,
        maxCombinedOdds: hasStrictBounds && !isClosest ? upperBound : undefined,
        minLegProbabilityOverride: minLegProbFloor,
        strictRealOnly: requireRealOnly,
      });
      if (!check.valid) return null;
    } else {
      const seenM = new Set<string>();
      let u60 = 0;
      if (built.legs.length < requestedMinLegs || built.legs.length > effectiveMaxLegs) return null;
      if (hasStrictBounds && !isClosest && !isOddsInBand(built.combinedOdds)) return null;
      for (const l of built.legs) {
        if (seenM.has(l.matchId)) return null;
        seenM.add(l.matchId);
        if (requireRealOnly && l.oddsSourceType !== 'real_bookmaker') return null;
        if (l.calibratedProbability < minLegProbFloor - 1e-9) return null;
        if (l.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability) return null;
        if (l.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) return null;
        if (minTier === 'HIGH' && l.confidenceTier !== 'HIGH') return null;
        if (l.calibratedProbability < 0.60) u60++;
      }
      if (u60 > riskCfg.maxUnder60Legs) return null;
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
          bandId: options.bandId,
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
        bandId: options.bandId,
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
    const closestBuilt = finalizeAndValidate(cs.legs, 1, true);
    if (closestBuilt) {
      let resolvedMaxReachableOdds = effectiveMaxReachableOdds;
      let resolvedMaxReachableLegs = effectiveMaxReachableLegs;
      let resolvedMaxReachableMessage = maxReachableMessage;

      if (preOdds < lowerBound) {
        const ceilingMsg = formatHonestCeilingMessage({
          reachableOdds: closestBuilt.combinedOdds,
          hitChancePct: closestBuilt.estimatedHitChancePct,
          calibratedProbability: closestBuilt.combinedProbability,
          legsCount: closestBuilt.legsCount,
          targetOdds,
        });
        closestBuilt.closestWarningText = ceilingMsg;
        resolvedMaxReachableOdds = closestBuilt.combinedOdds;
        resolvedMaxReachableLegs = closestBuilt.legsCount;
        resolvedMaxReachableMessage = ceilingMsg;
      } else {
        closestBuilt.closestWarningText = cleanDisplayText(
          `Closest combination overshoots ${formatOddsNumber(
            targetOdds
          )} to ${formatOddsNumber(
            closestBuilt.combinedOdds
          )} odds: true hit chance ${closestBuilt.estimatedHitChancePct.toFixed(
            1
          )}%. High variance risk without weak leg padding.`
        );
      }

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
        maxReachableOdds: resolvedMaxReachableOdds,
        maxReachableLegs: resolvedMaxReachableLegs,
        maxReachableMessage: resolvedMaxReachableMessage,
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
    maxReachableOdds: reachable.maxReachableOdds,
    maxReachableLegs: reachable.maxReachableLegs,
    maxReachableMessage,
    boldCandidates,
    timedOut,
  };
}
