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
  toleranceRatio?: number;
  maxSameLeagueLegs?: number;
  maxResults?: number;
  beamWidth?: number;
  nowIso?: string;
  calibrationRows?: SlipCalibrationLegRow[];
  allowClosestFallback?: boolean;
  filterValidationRequest?: Pick<
    SlipBuildRequest,
    'day' | 'sport' | 'competitionIds' | 'markets' | 'oddsBasis' | 'minTier' | 'riskLevel' | 'maxPriceAgeMinutes'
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
  usedClosestFallback: boolean;
  maxReachableOdds: number | null;
  maxReachableLegs: number;
  maxReachableMessage: string | null;
  boldCandidates: SlipCandidateLeg[];
  timedOut?: boolean;
}

interface SearchState {
  legs: SlipCandidateLeg[];
  combinedOdds: number;
  logOdds: number;
  combinedProb: number;
  logProb: number;
  totalEdge: number;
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

function isOverBttsLeg(leg: SlipCandidateLeg): boolean {
  return leg.marketGroup === 'btts' || leg.marketCode.startsWith('TOTAL_GOALS_O');
}

function makeSingleLegState(leg: SlipCandidateLeg): SearchState {
  const isUltraShort =
    leg.isUltraShort || leg.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold;
  const ov = typeof leg.overround === 'number' && Number.isFinite(leg.overround) ? leg.overround : null;
  return {
    legs: [leg],
    combinedOdds: leg.decimalOdds,
    logOdds: Math.log(leg.decimalOdds),
    combinedProb: leg.calibratedProbability,
    logProb: Math.log(leg.calibratedProbability),
    totalEdge: leg.marketEdge ?? 0,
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

function appendLegToState(prev: SearchState, leg: SlipCandidateLeg, legLogOdds: number, legLogProb: number): SearchState {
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

  const legComp = leg.competitionId;
  const legDay = leg.kickoffTime.slice(0, 10);
  const legFav = leg.calibratedProbability >= 0.65;
  const legOver = isOverBttsLeg(leg);

  let hasSameLeagueDay = false;
  let hasSameFav = false;
  let hasSameOver = false;
  for (let i = 0; i < prev.legs.length; i++) {
    const p = prev.legs[i];
    if (
      p.competitionId.length === legComp.length &&
      p.competitionId.toLowerCase() === legComp.toLowerCase() &&
      p.kickoffTime.slice(0, 10) === legDay
    ) {
      hasSameLeagueDay = true;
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
    combinedOdds: prev.combinedOdds * leg.decimalOdds,
    logOdds: prev.logOdds + legLogOdds,
    combinedProb: prev.combinedProb * leg.calibratedProbability,
    logProb: prev.logProb + legLogProb,
    totalEdge: prev.totalEdge + (leg.marketEdge ?? 0),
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
  const overroundPenalty = Math.max(0, avgOverround - 1.0) * 1.4;
  const ultraShortPenalty =
    state.ultraShortCount > 0
      ? state.ultraShortCount * (state.ultraShortWorthwhile ? 0.025 : 0.09)
      : 0;

  let topPickCount = 0;
  let scorecardScoreSum = 0;
  for (let i = 0; i < legCount; i++) {
    const leg = state.legs[i];
    if (leg.isTopPick !== false) topPickCount++;
    if (
      typeof leg.scorecardChecksPassed === 'number' &&
      typeof leg.scorecardTotalChecks === 'number' &&
      leg.scorecardTotalChecks > 0
    ) {
      scorecardScoreSum += leg.scorecardChecksPassed / leg.scorecardTotalChecks;
    }
  }
  const topPickRatio = topPickCount / Math.max(1, legCount);
  const scorecardBonus = (scorecardScoreSum / Math.max(1, legCount)) * 0.08;
  const topPickBonus = topPickRatio * (risk === 'safe' ? 0.45 : risk === 'balanced' ? 0.35 : 0.14) + scorecardBonus;

  if (risk === 'safe') {
    // Maximize correlation-adjusted joint hit probability, strongly prefer Fixtures topPick + scorecard evidence
    return (
      corrAdjustedLogProb +
      topPickBonus -
      0.030 * Math.max(0, legCount - 1) -
      overroundPenalty -
      ultraShortPenalty -
      logGap * 0.12
    );
  }
  if (risk === 'balanced') {
    return (
      corrAdjustedLogProb * 1.05 +
      state.totalEdge * 1.0 +
      topPickBonus -
      state.modelFairCount * 0.08 -
      0.022 * Math.max(0, legCount - 1) -
      overroundPenalty -
      ultraShortPenalty -
      logGap * 0.18
    );
  }
  // Risky: balance probability + edge + target reachability across Risky-eligible legs
  return (
    state.totalEdge * 4.5 +
    corrAdjustedLogProb * 0.55 +
    topPickBonus -
    state.modelFairCount * 0.08 -
    0.020 * Math.max(0, legCount - 1) -
    overroundPenalty -
    ultraShortPenalty -
    logGap * 0.25
  );
}

function canAppendLeg(
  prevLegs: SlipCandidateLeg[],
  candidate: SlipCandidateLeg,
  maxSameLeagueLegs: number,
  prevUnder60Count: number,
  maxUnder60Allowed: number
): boolean {
  if (candidate.calibratedProbability < 0.60 && prevUnder60Count + 1 > maxUnder60Allowed) {
    return false;
  }

  let leagueCount = 0;
  const candMatch = candidate.matchId;
  const candComp = candidate.competitionId;
  const candH = candidate.homeTeamId;
  const candA = candidate.awayTeamId;

  for (let i = 0; i < prevLegs.length; i++) {
    const l = prevLegs[i];
    if (l.matchId === candMatch) return false;
    if (l.competitionId === candComp) {
      leagueCount++;
      if (leagueCount >= maxSameLeagueLegs) return false;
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

  // On 1- or 2-league slates (e.g. 8 NBA + 18 NCAAB), find the smallest cap that still
  // lets the slate fill up to effectiveMaxLegs without dropping eligible games.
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

  // Pick the highest-odds eligible leg per match, breaking ties by highest probability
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
    if (!canAppendLeg(chosen, leg, maxSameLeagueLegs, under60, maxUnder60Allowed)) continue;
    chosen.push(leg);
    if (leg.calibratedProbability < 0.60) under60++;
  }

  // If under-60/non-under-60 swap is possible, fill remaining slots with qualifying >=60% legs
  if (chosen.length < effectiveMaxLegs) {
    const allSorted = Array.from(byMatch.values())
      .flat()
      .sort((a, b) => b.decimalOdds - a.decimalOdds);
    for (const leg of allSorted) {
      if (chosen.length >= effectiveMaxLegs) break;
      if (!canAppendLeg(chosen, leg, maxSameLeagueLegs, under60, maxUnder60Allowed)) continue;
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

function buildGreedyTargetMatchedSlips(params: {
  byMatch: Map<string, SlipCandidateLeg[]>;
  targetOdds: number;
  lowerBound: number;
  upperBound: number;
  effectiveMaxLegs: number;
  maxSameLeagueLegs: number;
  maxUnder60Allowed: number;
  risk: SlipRiskLevel;
  deadlineMs?: number;
}): { results: SearchState[]; timedOut: boolean } {
  const {
    byMatch,
    targetOdds,
    lowerBound,
    upperBound,
    effectiveMaxLegs,
    maxSameLeagueLegs,
    maxUnder60Allowed,
    risk,
    deadlineMs = Infinity,
  } = params;

  const logTarget = Math.log(targetOdds);
  const allMatchLists = Array.from(byMatch.values());
  if (allMatchLists.length < 2) return { results: [], timedOut: false };

  const strategies = ['high_odds', 'high_prob', 'best_edge'] as const;
  const results: SearchState[] = [];
  let timedOut = false;

  for (const strat of strategies) {
    if (Date.now() >= deadlineMs) {
      timedOut = true;
      break;
    }
    let state: SearchState | null = null;

    for (let step = 0; step < effectiveMaxLegs; step++) {
      if (Date.now() >= deadlineMs) {
        timedOut = true;
        break;
      }
      let bestLeg: SlipCandidateLeg | null = null;
      let bestScore = -Infinity;
      const chosenLegs = state ? state.legs : [];
      const currentOdds = state ? state.combinedOdds : 1.0;
      const under60 = state ? state.under60Count : 0;

      for (const matchLegs of allMatchLists) {
        for (const cand of matchLegs) {
          if (!canAppendLeg(chosenLegs, cand, maxSameLeagueLegs, under60, maxUnder60Allowed)) continue;
          const nextOdds = currentOdds * cand.decimalOdds;
          if (chosenLegs.length >= 1 && nextOdds > upperBound * 1.15) continue;

          const logNext = Math.log(nextOdds);
          const distAfter = Math.abs(logNext - logTarget);
          const inBand = nextOdds >= lowerBound && nextOdds <= upperBound;
          const probTerm = Math.log(cand.calibratedProbability);
          const edgeTerm = cand.marketEdge ?? 0;
          const ovTerm =
            typeof cand.overround === 'number' && cand.overround > 1
              ? (cand.overround - 1) * 1.2
              : 0;
          const usPenalty =
            cand.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.ultraShortOddsThreshold ? 0.08 : 0;

          const topPickBonus = cand.isTopPick !== false ? 0.18 : 0;
          let s = -distAfter * 2.0 + (inBand ? 3.0 : 0) + topPickBonus - ovTerm - usPenalty;
          if (strat === 'high_prob' || risk === 'safe') {
            s += probTerm * 2.2;
          } else if (strat === 'best_edge') {
            s += edgeTerm * (risk === 'bold' ? 6 : 2) + probTerm * (risk === 'bold' ? 0.6 : 1.8);
          } else {
            s += Math.log(cand.decimalOdds) * (risk === 'bold' ? 0.8 : 0.35) + probTerm * (risk === 'bold' ? 0.4 : 1.6);
          }

          if (s > bestScore) {
            bestScore = s;
            bestLeg = cand;
          }
        }
      }

      if (!bestLeg) break;
      state = state
        ? appendLegToState(
            state,
            bestLeg,
            Math.log(bestLeg.decimalOdds),
            Math.log(bestLeg.calibratedProbability)
          )
        : makeSingleLegState(bestLeg);

      if (state.legs.length >= 2 && state.combinedOdds >= lowerBound && state.combinedOdds <= upperBound) {
        results.push(state);
      }
    }

    if (state && state.legs.length >= 2) {
      results.push(state);
    }
  }

  return { results, timedOut };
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

  const boldCandidates = buildBoldCandidatesPool(rawCandidates, minTier);

  let rejectedByRiskOrTier = 0;
  const validCandidates: SlipCandidateLeg[] = [];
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
  for (let i = 0; i < validCandidates.length; i++) {
    const c = validCandidates[i];
    distinctLeagues.add(c.competitionId.toLowerCase());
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
      maxReachableOdds: null,
      maxReachableLegs: eligibleMatches,
      maxReachableMessage: null,
      boldCandidates,
      timedOut: false,
    };
  }

  // If only 1 distinct match is available, allow returning a 1-leg single ONLY if it reaches the target band
  if (eligibleMatches === 1) {
    const singleHits = validCandidates
      .filter((l) => l.decimalOdds >= lowerBound && l.decimalOdds <= upperBound)
      .map((l) => {
        const st = makeSingleLegState(l);
        return { state: st, score: scoreCompletedState(st, risk, targetOdds) };
      })
      .sort((a, b) => b.score - a.score);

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

  // If a 1- or 2-league slate (e.g. unequal NBA 8 + NCAAB 18) can't reach targetOdds under
  // equal per-league cap, allow unequal league distribution (correlation penalty still applies).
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

  const maxReachableMessage =
    reachable.maxReachableOdds !== null && reachable.maxReachableOdds < lowerBound
      ? `Maximum reachable today with ${reachable.maxReachableLegs} eligible legs: about ${formatOddsNumber(
          reachable.maxReachableOdds
        )} odds`
      : null;

  // Per-match pruning: default leg = Fixtures topPick; alternates only when stronger prob or genuinely needed for odds
  const maxPerMatch = eligibleMatches > 80 ? 2 : 5;
  const primaryPerMatch: SlipCandidateLeg[] = [];
  const secondaryPerMatch: SlipCandidateLeg[] = [];

  for (const rawMatchLegs of byMatch.values()) {
    const topPickLeg = rawMatchLegs.find((l) => l.isTopPick === true) || null;
    const matchLegs =
      risk === 'bold' || !topPickLeg
        ? [...rawMatchLegs]
        : rawMatchLegs.filter(
            (l) =>
              l.isTopPick === true ||
              l.calibratedProbability >= topPickLeg.calibratedProbability - 1e-6 ||
              (l.calibratedProbability >= 0.75 && l.decimalOdds >= topPickLeg.decimalOdds + 0.08)
          );

    matchLegs.sort((a, b) => {
      const aTop = a.isTopPick === true ? 1 : 0;
      const bTop = b.isTopPick === true ? 1 : 0;
      const probDiff = b.calibratedProbability - a.calibratedProbability;
      if (risk !== 'bold' && aTop !== bTop) {
        // Prefer Fixtures topPick unless an alternate has strictly higher calibrated probability
        if (bTop === 0 && probDiff > 0.008) return 1;
        if (aTop === 0 && probDiff < -0.008) return -1;
        return bTop - aTop;
      }
      if (Math.abs(probDiff) > 0.004) {
        return probDiff;
      }
      const aChecks = a.scorecardChecksPassed ?? 0;
      const bChecks = b.scorecardChecksPassed ?? 0;
      if (bChecks !== aChecks) return bChecks - aChecks;
      if (risk === 'bold') {
        const ea = a.marketEdge ?? -0.15;
        const eb = b.marketEdge ?? -0.15;
        if (Math.abs(eb - ea) > 0.004) return eb - ea;
      }
      return b.decimalOdds - a.decimalOdds;
    });

    const chosenForMatch: SlipCandidateLeg[] = [];
    for (const leg of matchLegs) {
      if (chosenForMatch.length >= maxPerMatch) break;
      const tooClose = chosenForMatch.some(
        (existing) =>
          Math.abs(existing.decimalOdds - leg.decimalOdds) < 0.02 &&
          existing.calibratedProbability >= leg.calibratedProbability
      );
      if (!tooClose) chosenForMatch.push(leg);
    }
    if (risk === 'bold') {
      const highestOddsLeg = [...matchLegs].sort((a, b) => b.decimalOdds - a.decimalOdds)[0];
      if (
        highestOddsLeg &&
        !chosenForMatch.some((x) => x.marketCode === highestOddsLeg.marketCode)
      ) {
        if (chosenForMatch.length >= maxPerMatch) {
          chosenForMatch[chosenForMatch.length - 1] = highestOddsLeg;
        } else {
          chosenForMatch.push(highestOddsLeg);
        }
      }
    }

    if (chosenForMatch.length > 0) {
      primaryPerMatch.push(chosenForMatch[0]);
      for (let idx = 1; idx < chosenForMatch.length; idx++) {
        secondaryPerMatch.push(chosenForMatch[idx]);
      }
    }
  }

  // Ensure every distinct match contributes at least 1 leg before adding secondary markets up to poolCap
  const byProbPrimary = [...primaryPerMatch].sort(
    (a, b) =>
      b.calibratedProbability - a.calibratedProbability ||
      (b.marketEdge ?? 0) - (a.marketEdge ?? 0) ||
      b.decimalOdds - a.decimalOdds
  );
  const byOddsPrimary = [...primaryPerMatch].sort(
    (a, b) =>
      b.decimalOdds - a.decimalOdds ||
      b.calibratedProbability - a.calibratedProbability
  );
  const bySecondary = [...secondaryPerMatch].sort(
    (a, b) =>
      b.decimalOdds - a.decimalOdds ||
      b.calibratedProbability - a.calibratedProbability
  );

  const poolSet = new Set<SlipCandidateLeg>();
  const poolCap = targetOdds >= 50 ? 440 : 380;
  for (let i = 0; i < Math.max(byProbPrimary.length, byOddsPrimary.length); i++) {
    if (poolSet.size >= poolCap) break;
    if (i < byProbPrimary.length) poolSet.add(byProbPrimary[i]);
    if (poolSet.size >= poolCap) break;
    if (i < byOddsPrimary.length) poolSet.add(byOddsPrimary[i]);
  }
  for (let i = 0; i < bySecondary.length && poolSet.size < poolCap; i++) {
    poolSet.add(bySecondary[i]);
  }
  const pool = Array.from(poolSet);

  // Precompute tight distinct-match log-odds upper bounds & per-pool log caches for O(1) inner loop math
  const matchMaxLogDesc = Array.from(byMatch.values())
    .map((legs) => Math.log(Math.max(...legs.map((l) => l.decimalOdds))))
    .sort((a, b) => b - a);
  const prefixMaxLogOdds: number[] = [0];
  for (let i = 0; i < matchMaxLogDesc.length; i++) {
    prefixMaxLogOdds.push(prefixMaxLogOdds[i] + matchMaxLogDesc[i]);
  }
  const poolLogOdds = new Float64Array(pool.length);
  const poolLogProb = new Float64Array(pool.length);
  let minLogOddsGlobal = Infinity;
  for (let i = 0; i < pool.length; i++) {
    const lo = Math.log(pool[i].decimalOdds);
    poolLogOdds[i] = lo;
    poolLogProb[i] = Math.log(pool[i].calibratedProbability);
    if (lo < minLogOddsGlobal) minLogOddsGlobal = lo;
  }

  // Neighbor subset & beam cap so depth-20 search stays fast even on 220+ games
  const activeBeamWidth = eligibleMatches > 80 && !options.beamWidth ? 104 : beamWidth;
  const maxScanPerNode = pool.length > 90 ? (targetOdds >= 50 ? 44 : 56) : pool.length;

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

  const considerClosest = (s: SearchState) => {
    if (s.legs.length < (eligibleMatches >= 2 && requestedMaxLegs >= 2 ? 2 : 1)) return;
    const gap = Math.abs(s.logOdds - logTarget);
    // In Lower risk & Balanced, closest fallback balances reaching the target with leg probability & topPick alignment
    const fallbackScore =
      risk === 'bold'
        ? -gap * 2.5 + s.logProb * 0.25
        : scoreCompletedState(s, risk, targetOdds) - gap * 1.45;
    if (fallbackScore > bestClosestScore + 1e-9) {
      bestClosestScore = fallbackScore;
      bestClosestState = s;
    }
  };

  interface FrontierNode {
    lastIdx: number;
    state: SearchState;
    rankScore: number;
  }

  // Also check single legs (1-leg combos) across the entire valid pool for [lowerBound, upperBound]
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

  let frontier: FrontierNode[] = [];
  for (let i = 0; i < pool.length; i++) {
    const leg = pool[i];
    if (leg.decimalOdds > upperBound * 1.15) continue;
    const legLogOdds = poolLogOdds[i];
    if (effectiveMaxLegs >= 2 && legLogOdds + minLogOddsGlobal > logUpper && leg.decimalOdds < lowerBound) {
      continue;
    }

    const state = makeSingleLegState(leg);
    frontier.push({
      lastIdx: i,
      state,
      rankScore: scoreCompletedState(state, risk, targetOdds),
    });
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

    // Fill remainder with highest continuation potential toward logTarget paced across effectiveMaxLegs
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

  frontier = stratifyFrontier(frontier, 1);

  for (let k = 2; k <= effectiveMaxLegs; k++) {
    if (Date.now() >= searchDeadlineMs) {
      timedOut = true;
      break;
    }
    const nextFrontier: FrontierNode[] = [];
    const remainingMaxLegs = effectiveMaxLegs - k;
    const maxRemLog =
      prefixMaxLogOdds[Math.min(remainingMaxLegs, prefixMaxLogOdds.length - 1)] ?? 0;

    for (let fIdx = 0; fIdx < frontier.length; fIdx++) {
      if ((fIdx & 7) === 0 && Date.now() >= searchDeadlineMs) {
        timedOut = true;
        break;
      }
      const node = frontier[fIdx];
      const prev = node.state;
      let checked = 0;
      let scanned = 0;
      const maxInnerScans = pool.length > 90 ? maxScanPerNode * 3 : pool.length;

      for (let j = node.lastIdx + 1; j < pool.length; j++) {
        if ((j & 31) === 0 && Date.now() >= searchDeadlineMs) {
          timedOut = true;
          break;
        }
        if (checked >= maxScanPerNode || scanned >= maxInnerScans) break;
        scanned++;
        const leg = pool[j];
        const nextOdds = prev.combinedOdds * leg.decimalOdds;
        if (nextOdds > upperBound * 1.15) continue;

        const nextLogOdds = prev.logOdds + poolLogOdds[j];
        if (
          reachable.maxReachableOdds !== null &&
          reachable.maxReachableOdds >= lowerBound &&
          nextLogOdds + maxRemLog < logLower - 0.02
        ) {
          continue;
        }

        if (
          !canAppendLeg(
            prev.legs,
            leg,
            maxSameLeagueLegs,
            prev.under60Count,
            riskCfg.maxUnder60Legs
          )
        ) {
          continue;
        }
        checked++;

        const nextState = appendLegToState(prev, leg, poolLogOdds[j], poolLogProb[j]);
        const rankScore = scoreCompletedState(nextState, risk, targetOdds);
        considerClosest(nextState);

        if (nextOdds >= lowerBound && nextOdds <= upperBound) {
          recordInBand({ state: nextState, score: rankScore });
        }

        if (k < effectiveMaxLegs && nextLogOdds + minLogOddsGlobal <= logUpper + 0.05) {
          nextFrontier.push({ lastIdx: j, state: nextState, rankScore });
        }
      }
    }

    if (timedOut || nextFrontier.length === 0) break;
    // Allow beam search to run at least through depth 4 so 1..4 leg options are always discovered
    if (k >= Math.min(effectiveMaxLegs, 4) && completedInBand.length >= 64) break;
    frontier = stratifyFrontier(nextFrontier, k);
  }

  // Fast greedy supplement for deeper leg counts or sparse bands
  if (
    (completedInBand.length < maxResults * 3 ||
      (effectiveMaxLegs >= 3 && !bestByExactLegCount.has(3)) ||
      (effectiveMaxLegs >= 4 && !bestByExactLegCount.has(4))) &&
    Date.now() < searchDeadlineMs
  ) {
    const greedyRun = buildGreedyTargetMatchedSlips({
      byMatch,
      targetOdds,
      lowerBound,
      upperBound,
      effectiveMaxLegs,
      maxSameLeagueLegs,
      maxUnder60Allowed: riskCfg.maxUnder60Legs,
      risk,
      deadlineMs: searchDeadlineMs,
    });
    if (greedyRun.timedOut) timedOut = true;
    for (const gs of greedyRun.results) {
      considerClosest(gs);
      if (gs.combinedOdds >= lowerBound && gs.combinedOdds <= upperBound) {
        recordInBand({
          state: gs,
          score: scoreCompletedState(gs, risk, targetOdds),
        });
      }
    }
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
        if (!canAppendLeg([first], second, maxSameLeagueLegs, firstU60, riskCfg.maxUnder60Legs)) {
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
      maxState = appendLegToState(maxState, l, Math.log(l.decimalOdds), Math.log(l.calibratedProbability));
    }
    considerClosest(maxState);
    if (maxState.combinedOdds >= lowerBound && maxState.combinedOdds <= upperBound) {
      recordInBand({
        state: maxState,
        score: scoreCompletedState(maxState, risk, targetOdds),
      });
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
      let u60 = 0;
      for (const l of built.legs) {
        if (seenM.has(l.matchId)) return null;
        seenM.add(l.matchId);
        if (l.calibratedProbability < riskCfg.minCalibratedProbability - 1e-9) return null;
        if (l.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability) return null;
        if (l.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds) return null;
        if (minTier === 'HIGH' && l.confidenceTier !== 'HIGH') return null;
        if (l.calibratedProbability < 0.60) u60++;
      }
      if (u60 > riskCfg.maxUnder60Legs) return null;
    }
    return built;
  };

  // Construct best 1, 2, 3, and 4 leg combinations that reach the target band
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
    if (winningSlip && (winningSlip.legsCount === 1 || winningSlip.legsCount === 2 || winningSlip.legsCount === 3 || winningSlip.legsCount === 4)) {
      const k = winningSlip.legsCount as 1 | 2 | 3 | 4;
      if (!validatedByK.has(k)) {
        validatedByK.set(k, { slip: winningSlip, score: Infinity });
      }
    }

    let bestK: 1 | 2 | 3 | 4 | null = null;
    if (
      winningSlip &&
      (winningSlip.legsCount === 1 || winningSlip.legsCount === 2 || winningSlip.legsCount === 3 || winningSlip.legsCount === 4)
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
    // Compare lowest-risk (highest probability) build vs a fewer-leg (or alternative-leg) build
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
        usedClosestFallback: false,
        maxReachableOdds: reachable.maxReachableOdds,
        maxReachableLegs: reachable.maxReachableLegs,
        maxReachableMessage,
        boldCandidates,
        timedOut,
      };
    }
  }

  // Nothing landed inside +/-8% band -> return closest achievable slip with explicit low-odds or high-risk warning
  if (allowClosestFallback && bestClosestState) {
    const cs = bestClosestState as SearchState;
    const preOdds = roundOdds(cs.combinedOdds);
    const preHitPct = Math.round(cs.combinedProb * 1000) / 10;
    const closestWarningText =
      preOdds < lowerBound
        ? cleanDisplayText(
            `Closest combination only reaches ${formatOddsNumber(
              preOdds
            )} odds (below ${formatOddsNumber(
              targetOdds
            )} target): true hit chance ${preHitPct.toFixed(1)}%. No weak legs padded.`
          )
        : cleanDisplayText(
            `Closest combination overshoots ${formatOddsNumber(
              targetOdds
            )} to ${formatOddsNumber(
              preOdds
            )} odds: true hit chance ${preHitPct.toFixed(
              1
            )}%. High variance risk without weak leg padding.`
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
    usedClosestFallback: false,
    maxReachableOdds: reachable.maxReachableOdds,
    maxReachableLegs: reachable.maxReachableLegs,
    maxReachableMessage,
    boldCandidates,
    timedOut,
  };
}
