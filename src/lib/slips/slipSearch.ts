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
}

function scoreCompletedState(
  state: SearchState,
  risk: SlipRiskLevel,
  targetOdds: number
): number {
  const legCount = state.legs.length;
  const logTarget = Math.log(targetOdds);
  const logGap = Math.abs(state.logOdds - logTarget);

  if (risk === 'safe') {
    // Prefer highest joint probability, fewer legs at equal prob, and tight target proximity
    return state.logProb - 0.035 * (legCount - 2) - logGap * 0.65;
  }
  if (risk === 'balanced') {
    return (
      state.totalEdge * 8 -
      state.modelFairCount * 0.12 +
      state.logProb * 0.35 -
      0.018 * (legCount - 2) -
      logGap * 0.55
    );
  }
  // Bold: balance edge + probability + target reachability while still preferring fewer legs when tied
  return (
    state.totalEdge * 6 +
    state.logProb * 0.3 -
    state.modelFairCount * 0.1 -
    0.015 * (legCount - 2) -
    logGap * 0.45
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
    return c.confidenceTier === 'HIGH' || c.confidenceTier === 'MEDIUM';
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

  // Run multiple seed preferences (balanced/prob/odds) so greedy explores diverse combos
  const strategies = ['high_odds', 'high_prob', 'best_edge'] as const;
  const results: SearchState[] = [];
  let timedOut = false;

  for (const strat of strategies) {
    if (Date.now() >= deadlineMs) {
      timedOut = true;
      break;
    }
    const chosen: SlipCandidateLeg[] = [];
    let currentOdds = 1.0;
    let currentProb = 1.0;
    let totalEdge = 0;
    let under60 = 0;
    let realCount = 0;
    let fairCount = 0;

    for (let step = 0; step < effectiveMaxLegs; step++) {
      if (Date.now() >= deadlineMs) {
        timedOut = true;
        break;
      }
      let bestLeg: SlipCandidateLeg | null = null;
      let bestScore = -Infinity;

      for (const matchLegs of allMatchLists) {
        for (const cand of matchLegs) {
          if (!canAppendLeg(chosen, cand, maxSameLeagueLegs, under60, maxUnder60Allowed)) continue;
          const nextOdds = currentOdds * cand.decimalOdds;
          if (chosen.length >= 1 && nextOdds > upperBound * 1.15) continue;

          const logNext = Math.log(nextOdds);
          const distAfter = Math.abs(logNext - logTarget);
          const inBand = nextOdds >= lowerBound && nextOdds <= upperBound;
          const probTerm = Math.log(cand.calibratedProbability);
          const edgeTerm = cand.marketEdge ?? 0;

          let s = -distAfter * 2.5 + (inBand ? 3.0 : 0);
          if (strat === 'high_prob' || risk === 'safe') {
            s += probTerm * 1.5;
          } else if (strat === 'best_edge') {
            s += edgeTerm * 6 + probTerm * 0.6;
          } else {
            s += Math.log(cand.decimalOdds) * 0.8 + probTerm * 0.4;
          }

          if (s > bestScore) {
            bestScore = s;
            bestLeg = cand;
          }
        }
      }

      if (!bestLeg) break;
      chosen.push(bestLeg);
      currentOdds *= bestLeg.decimalOdds;
      currentProb *= bestLeg.calibratedProbability;
      totalEdge += bestLeg.marketEdge ?? 0;
      if (bestLeg.calibratedProbability < 0.60) under60++;
      if (bestLeg.oddsSourceType === 'real_bookmaker') realCount++;
      else fairCount++;

      if (chosen.length >= 2 && currentOdds >= lowerBound && currentOdds <= upperBound) {
        results.push({
          legs: [...chosen],
          combinedOdds: currentOdds,
          logOdds: Math.log(currentOdds),
          combinedProb: currentProb,
          logProb: Math.log(currentProb),
          totalEdge,
          under60Count: under60,
          realPricedCount: realCount,
          modelFairCount: fairCount,
        });
        if (risk === 'safe' && chosen.length >= 2) break;
      }
    }

    if (chosen.length >= 2) {
      results.push({
        legs: chosen,
        combinedOdds: currentOdds,
        logOdds: Math.log(currentOdds),
        combinedProb: currentProb,
        logProb: Math.log(currentProb),
        totalEdge,
        under60Count: under60,
        realPricedCount: realCount,
        modelFairCount: fairCount,
      });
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
      Math.round(Number(options.maxLegs ?? getMaxLegsForTargetOdds(targetOdds)) || 8)
    )
  );
  const toleranceRatio =
    options.toleranceRatio ?? SLIP_BUILDER_GLOBAL_BOUNDS.targetToleranceRatio;
  const maxResults = Math.max(1, Math.min(5, options.maxResults ?? 3));
  const beamWidth = Math.max(80, options.beamWidth ?? 160);
  const nowIso = options.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const allowClosestFallback = options.allowClosestFallback !== false;
  const searchDeadlineMs =
    typeof options.timeBudgetMs === 'number' &&
    Number.isFinite(options.timeBudgetMs) &&
    options.timeBudgetMs > 0
      ? Date.now() + options.timeBudgetMs
      : Infinity;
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
    if (c.confidenceTier !== 'HIGH' && c.confidenceTier !== 'MEDIUM') {
      rejectedByRiskOrTier++;
      continue;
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

  if (eligibleMatches < 2) {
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

  const lowerBound = targetOdds * (1 - toleranceRatio);
  const upperBound = targetOdds * (1 + toleranceRatio);
  const logTarget = Math.log(targetOdds);
  const logLower = Math.log(lowerBound);
  const logUpper = Math.log(upperBound);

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

  // Per-match pruning: retain diverse odds + top prob/edge markets per match (1 leg per match at selection time)
  const maxPerMatch = eligibleMatches > 80 ? 2 : 5;
  const primaryPerMatch: SlipCandidateLeg[] = [];
  const secondaryPerMatch: SlipCandidateLeg[] = [];

  for (const matchLegs of byMatch.values()) {
    matchLegs.sort((a, b) => {
      if (risk === 'balanced') {
        const ea = a.marketEdge ?? -0.15;
        const eb = b.marketEdge ?? -0.15;
        if (Math.abs(eb - ea) > 0.004) return eb - ea;
      }
      if (Math.abs(b.calibratedProbability - a.calibratedProbability) > 0.004) {
        return b.calibratedProbability - a.calibratedProbability;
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
  let bestClosestState: SearchState | null = null;
  let bestClosestGap = Infinity;

  const considerClosest = (s: SearchState) => {
    if (s.legs.length < 2) return;
    const gap = Math.abs(s.logOdds - logTarget);
    if (
      gap < bestClosestGap - 1e-6 ||
      (Math.abs(gap - bestClosestGap) <= 1e-6 &&
        bestClosestState &&
        s.logProb > bestClosestState.logProb)
    ) {
      bestClosestGap = gap;
      bestClosestState = s;
    }
  };

  interface FrontierNode {
    lastIdx: number;
    state: SearchState;
    rankScore: number;
  }

  let frontier: FrontierNode[] = [];
  for (let i = 0; i < pool.length; i++) {
    const leg = pool[i];
    if (leg.decimalOdds > upperBound * 1.15) continue;
    const legLogOdds = Math.log(leg.decimalOdds);
    if (legLogOdds + minLogOddsGlobal > logUpper) continue;

    const state: SearchState = {
      legs: [leg],
      combinedOdds: leg.decimalOdds,
      logOdds: legLogOdds,
      combinedProb: leg.calibratedProbability,
      logProb: Math.log(leg.calibratedProbability),
      totalEdge: leg.marketEdge ?? 0,
      under60Count: leg.calibratedProbability < 0.60 ? 1 : 0,
      realPricedCount: leg.oddsSourceType === 'real_bookmaker' ? 1 : 0,
      modelFairCount: leg.oddsSourceType === 'model_fair' ? 1 : 0,
    };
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
      const idealLogAtK = (logTarget * depthK) / Math.max(depthK, effectiveMaxLegs);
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

      for (let j = node.lastIdx + 1; j < pool.length; j++) {
        if ((j & 31) === 0 && Date.now() >= searchDeadlineMs) {
          timedOut = true;
          break;
        }
        if (checked >= maxScanPerNode) break;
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

        const nextProb = prev.combinedProb * leg.calibratedProbability;
        const nextUnder60 =
          prev.under60Count + (leg.calibratedProbability < 0.60 ? 1 : 0);

        const nextLegs = [...prev.legs, leg];
        const nextState: SearchState = {
          legs: nextLegs,
          combinedOdds: nextOdds,
          logOdds: nextLogOdds,
          combinedProb: nextProb,
          logProb: prev.logProb + poolLogProb[j],
          totalEdge: prev.totalEdge + (leg.marketEdge ?? 0),
          under60Count: nextUnder60,
          realPricedCount:
            prev.realPricedCount + (leg.oddsSourceType === 'real_bookmaker' ? 1 : 0),
          modelFairCount:
            prev.modelFairCount + (leg.oddsSourceType === 'model_fair' ? 1 : 0),
        };

        const rankScore = scoreCompletedState(nextState, risk, targetOdds);
        considerClosest(nextState);

        if (nextOdds >= lowerBound && nextOdds <= upperBound) {
          completedInBand.push({ state: nextState, score: rankScore });
        }

        if (k < effectiveMaxLegs && nextLogOdds + minLogOddsGlobal <= logUpper + 0.05) {
          nextFrontier.push({ lastIdx: j, state: nextState, rankScore });
        }
      }
    }

    if (timedOut || nextFrontier.length === 0) break;
    if (completedInBand.length >= 64) break;
    frontier = stratifyFrontier(nextFrontier, k);
  }

  // Supplement with fast greedy log-odds builder when beam hits are sparse (and budget remains)
  if (completedInBand.length < maxResults * 3 && Date.now() < searchDeadlineMs) {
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
        completedInBand.push({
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
        const pair = [first, second];
        const pairOdds = first.decimalOdds * second.decimalOdds;
        const pairProb = first.calibratedProbability * second.calibratedProbability;
        considerClosest({
          legs: pair,
          combinedOdds: pairOdds,
          logOdds: Math.log(pairOdds),
          combinedProb: pairProb,
          logProb: Math.log(pairProb),
          totalEdge: (first.marketEdge ?? 0) + (second.marketEdge ?? 0),
          under60Count: firstU60 + (second.calibratedProbability < 0.60 ? 1 : 0),
          realPricedCount: pair.filter((l) => l.oddsSourceType === 'real_bookmaker').length,
          modelFairCount: pair.filter((l) => l.oddsSourceType === 'model_fair').length,
        });
        break;
      }
      if (bestClosestState !== null) break;
    }
  }

  // Consider maxReachableLegs state as closest candidate too if target > maxReachableOdds
  if (reachable.maxLegsList.length >= 2) {
    const maxState: SearchState = {
      legs: reachable.maxLegsList,
      combinedOdds: reachable.maxLegsList.reduce((a, l) => a * l.decimalOdds, 1),
      logOdds: reachable.maxLegsList.reduce((a, l) => a + Math.log(l.decimalOdds), 0),
      combinedProb: reachable.maxLegsList.reduce((a, l) => a * l.calibratedProbability, 1),
      logProb: reachable.maxLegsList.reduce((a, l) => a + Math.log(l.calibratedProbability), 0),
      totalEdge: reachable.maxLegsList.reduce((a, l) => a + (l.marketEdge ?? 0), 0),
      under60Count: reachable.maxLegsList.filter((l) => l.calibratedProbability < 0.60).length,
      realPricedCount: reachable.maxLegsList.filter((l) => l.oddsSourceType === 'real_bookmaker').length,
      modelFairCount: reachable.maxLegsList.filter((l) => l.oddsSourceType === 'model_fair').length,
    };
    considerClosest(maxState);
    if (maxState.combinedOdds >= lowerBound && maxState.combinedOdds <= upperBound) {
      completedInBand.push({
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

  const finalizeAndValidate = (legs: SlipCandidateLeg[], rank: number, isClosest: boolean): BuiltSlip | null => {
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
    });
    if (useStrictFullValidation) {
      const check = validateSlipAgainstFilters(built, validationReq, {
        nowMs,
        skipDayFilter: options.skipDayFilterInValidation,
        maxLegsAllowed: effectiveMaxLegs,
      });
      if (!check.valid) return null;
    } else {
      // Even in standalone unit calls, still validate core probability/tier/odds/match uniqueness gates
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
      const built = finalizeAndValidate(entry.state.legs, results.length + 1, false);
      if (!built) continue;
      selectedLegsList.push(entry.state.legs);
      results.push(built);
    }

    if (results.length > 0) {
      return {
        slips: results,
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

  // Nothing landed inside +/-8% band -> return closest achievable slip if enabled
  if (allowClosestFallback && bestClosestState) {
    const closestBuilt = finalizeAndValidate(
      (bestClosestState as SearchState).legs,
      1,
      true
    );
    if (closestBuilt) {
      return {
        slips: [closestBuilt],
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
