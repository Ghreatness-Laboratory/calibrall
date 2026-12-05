/**
 * PHASE 3: Stacked Multi-Check Pick Engine
 * Uses L2-regularised logistic stacker weights learned on walk-forward data (zero hand-set weights),
 * scores every candidate market with a 7-check scorecard, computes a composite rank
 * (stackerProb * lift * checksPassed/7), abstains when too few checks pass, and enforces
 * slate variety caps (<= 30% single market, <= 2 identical picks per league, zero under bookings).
 */
import artifacts from './stackerArtifacts.json';
import conflictArtifacts from './conflictFormArtifacts.json';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import type { ConfidenceTier } from '@/types';

const EPS = 1e-5;
const clip = (p: number) => Math.max(EPS, Math.min(1 - EPS, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));

export type ConflictLevel = 'NONE' | 'MODERATE' | 'STRONG';

export type H2hMarketFamily =
  | 'result'
  | 'double_chance'
  | 'handicap'
  | 'goals'
  | 'btts'
  | 'corners'
  | 'cards';

export interface SignalConflictAssessment {
  level: ConflictLevel;
  isDirectional: boolean;
  opposingSignals: string[];
  note: string;
  h2hFamily: H2hMarketFamily;
  h2hFamilyWeight: number;
  h2hFamilyStatus: string;
  h2hContribution: number;
  routingActive: boolean;
}

export interface StackerFeatureInputs {
  marketCode: string;
  league: string;
  pGoals: number;
  pShots?: number;
  pMarket?: number | null;
  bookmakerOdds?: number | null;
  pBase: number;
  formDiff?: number;       // (homePPG5 - awayPPG5) / 3
  oppAdjFormDiff?: number; // time decayed opponent adjusted form diff (home minus away)
  standingsDiff?: number;  // (homeSeasonPPG - awaySeasonPPG) / 3
  venueDiff?: number;      // (homeVenuePPG - awayVenuePPG) / 3
  h2hDiff?: number;        // shrunk GD diff (home minus away)
  h2hSameVenueGd?: number; // shrunk same venue GD diff (home minus away)
  h2hCount?: number;
  h2hHomeWins?: number;
  h2hAwayWins?: number;
  homeRank?: number;
  awayRank?: number;
  refCardsDiff?: number;   // (refExp - leagueAvg) / 2
  homeMatches: number;
  awayMatches: number;
  daysSinceLastHome?: number;
  daysSinceLastAway?: number;
  isDataFresh: boolean;
}

export interface StackedPredictionResult {
  stackerProb: number;
  uncertaintyLow: number;
  uncertaintyHigh: number;
  halfWidth: number;
  usedMarketOdds: boolean;
  familyKey: string;
}

export interface ScorecardCheck {
  id:
    | 'break_even'
    | 'base_rate_lift'
    | 'uncertainty_width'
    | 'signal_agreement'
    | 'no_strong_disagreement'
    | 'history_and_freshness'
    | 'bucket_health';
  label: string;
  passed: boolean;
  reason: string;
}

export interface MultiCheckEvaluation {
  marketCode: string;
  league: string;
  selection: string;
  stacked: StackedPredictionResult;
  liftOverBase: number;
  checks: ScorecardCheck[];
  checksPassed: number;
  totalChecks: 7;
  disagreements: string[];
  conflict: SignalConflictAssessment;
  compositeScore: number;
  recommendedTier: ConfidenceTier | 'ABSTAIN';
  whySummary: string;
}

type WeightMap = Record<string, { noMarket: number[]; withMarket: number[] | null }>;
type H2hWeightEntry = {
  weight: number;
  n: number;
  brierGain: number;
  ciLo: number;
  ciHi: number;
  status: string;
};

const LEARNED_WEIGHTS = artifacts.weights as WeightMap;
const H2H_WEIGHTS = conflictArtifacts.h2hFamilyWeights as Record<H2hMarketFamily, H2hWeightEntry>;
const CONFLICT_ROUTING_ENABLED = Boolean(conflictArtifacts.conflictBacktest?.keepRule);

export function resolveH2hFamily(marketCode: string): H2hMarketFamily {
  const c = marketCode.toUpperCase();
  if (c.startsWith('CORNERS_')) return 'corners';
  if (c.startsWith('CARDS_') || c.startsWith('BOOKINGS_')) return 'cards';
  if (c.startsWith('BTTS_')) return 'btts';
  if (c.startsWith('AH_')) return 'handicap';
  if (c.startsWith('DC_') || c.startsWith('2H_DC_')) return 'double_chance';
  if (
    c.startsWith('TOTAL_GOALS_') ||
    c.startsWith('O15') ||
    c.startsWith('O25') ||
    c.startsWith('O35') ||
    c.startsWith('U25') ||
    c.startsWith('FH_') ||
    c.startsWith('GIBH_') ||
    c.startsWith('TEAM_GOALS_') ||
    c.startsWith('ANY_TEAM_') ||
    c.startsWith('HSH_')
  ) {
    return 'goals';
  }
  return 'result';
}

export function isDirectionalMarket(marketCode: string): boolean {
  const c = marketCode.toUpperCase();
  if (c.startsWith('CORNERS_') || c.startsWith('CARDS_') || c.startsWith('BOOKINGS_')) return false;
  if (c.startsWith('BTTS_') || c.startsWith('TOTAL_GOALS_') || c.startsWith('FH_') || c.startsWith('GIBH_') || c.startsWith('HSH_')) return false;
  if (c === 'O25_GOALS' || c === 'O15_GOALS' || c === 'O35_GOALS' || c === 'U25_GOALS') return false;
  if (c.startsWith('1X2_') || c.startsWith('DC_') || c.startsWith('2H_1X2_') || c.startsWith('2H_DC_') || c.startsWith('AH_')) return true;
  return false;
}

export function isNonDirectionalRoutingMarket(marketCode: string): boolean {
  const c = marketCode.toUpperCase();
  if (!isDirectionalMarket(c)) return true;
  // Allow handicap with >= 1.0 goal cushion as a secondary routing option
  if (c.startsWith('AH_') && (c.includes('PLUS_1') || c.includes('PLUS1'))) return true;
  return false;
}

/**
 * Computes whether strength, opponent adjusted form, standings, venue, and learned H2H
 * point the same way for a candidate market. Only cites factors actually present on input.
 * Zero hyphens and zero underscores in returned display strings.
 */
export function assessSignalConflict(input: StackerFeatureInputs): SignalConflictAssessment {
  const c = input.marketCode.toUpperCase();
  const directional = isDirectionalMarket(c);
  const h2hFamily = resolveH2hFamily(c);
  const h2hMeta = H2H_WEIGHTS[h2hFamily] ?? H2H_WEIGHTS.result;
  const h2hVal = input.h2hSameVenueGd ?? input.h2hDiff ?? 0;
  const isAwaySide = /AWAY|_X2$|_A$/.test(c);
  const dir = isAwaySide ? -1 : 1;
  const h2hContribution = Number((h2hMeta.weight * h2hVal * dir).toFixed(4));

  if (!directional) {
    return {
      level: 'NONE',
      isDirectional: false,
      opposingSignals: [],
      note: '',
      h2hFamily,
      h2hFamilyWeight: h2hMeta.weight,
      h2hFamilyStatus: h2hMeta.status,
      h2hContribution,
      routingActive: CONFLICT_ROUTING_ENABLED,
    };
  }

  const opposingSignals: string[] = [];

  // 1. Model strength (goals vs shots / base)
  if (typeof input.pShots === 'number' && input.pShots < input.pBase - 0.04) {
    opposingSignals.push(
      `shot strength (${(input.pShots * 100).toFixed(1)}% vs ${(input.pBase * 100).toFixed(1)}% base)`
    );
  }

  // 2. Opponent adjusted form (preferred when supplied) or plain recent form
  if (typeof input.oppAdjFormDiff === 'number') {
    if (input.oppAdjFormDiff * dir < -0.45) {
      const sideWord = input.oppAdjFormDiff > 0 ? 'home' : 'away';
      opposingSignals.push(
        `opponent adjusted form (favours ${sideWord} by ${Math.abs(input.oppAdjFormDiff).toFixed(2)})`
      );
    }
  } else if (typeof input.formDiff === 'number' && input.formDiff * dir < -0.18) {
    const sideWord = input.formDiff > 0 ? 'home' : 'away';
    opposingSignals.push(
      `recent form (favours ${sideWord} by ${Math.abs(input.formDiff * 3).toFixed(2)} PPG)`
    );
  }

  // 3. Standings
  if (typeof input.homeRank === 'number' && typeof input.awayRank === 'number') {
    const rankGap = input.awayRank - input.homeRank; // positive => home ranked higher
    if (rankGap * dir <= -6) {
      opposingSignals.push(`standings (home rank ${input.homeRank} vs away rank ${input.awayRank})`);
    }
  } else if (typeof input.standingsDiff === 'number' && input.standingsDiff * dir < -0.22) {
    const sideWord = input.standingsDiff > 0 ? 'home' : 'away';
    opposingSignals.push(
      `standings (favours ${sideWord} by ${Math.abs(input.standingsDiff * 3).toFixed(2)} PPG)`
    );
  }

  // 4. Venue split
  if (typeof input.venueDiff === 'number' && input.venueDiff * dir < -0.20) {
    const sideWord = input.venueDiff > 0 ? 'home' : 'away';
    opposingSignals.push(
      `venue profile (favours ${sideWord} by ${Math.abs(input.venueDiff * 3).toFixed(2)} PPG)`
    );
  }

  // 5. Head to head using learned family weight from walk forward history (never hand set)
  const h2hN = input.h2hCount ?? 0;
  let strongH2hConflict = false;
  if (h2hN >= 4 && h2hContribution < -0.08) {
    const recordText =
      typeof input.h2hHomeWins === 'number' && typeof input.h2hAwayWins === 'number'
        ? `${input.h2hHomeWins} home wins and ${input.h2hAwayWins} away wins in last ${h2hN}`
        : `last ${h2hN} meetings`;
    opposingSignals.push(`head to head (${recordText})`);
    if (h2hContribution <= -0.18) {
      strongH2hConflict = true;
    }
  }

  let level: ConflictLevel = 'NONE';
  if (opposingSignals.length >= 2 || strongH2hConflict) {
    level = 'STRONG';
  } else if (opposingSignals.length === 1) {
    level = 'MODERATE';
  }

  const note =
    level === 'NONE'
      ? ''
      : `Signals disagree: ${opposingSignals.join(', ')}`;

  return {
    level,
    isDirectional: true,
    opposingSignals,
    note,
    h2hFamily,
    h2hFamilyWeight: h2hMeta.weight,
    h2hFamilyStatus: h2hMeta.status,
    h2hContribution,
    routingActive: CONFLICT_ROUTING_ENABLED,
  };
}

function applyConflictTierAdjustment(
  tier: ConfidenceTier | 'ABSTAIN',
  conflict: SignalConflictAssessment
): ConfidenceTier | 'ABSTAIN' {
  if (tier === 'ABSTAIN' || !conflict.isDirectional || conflict.level === 'NONE') return tier;
  if (conflict.level === 'MODERATE') {
    if (tier === 'HIGH') return 'MEDIUM';
    if (tier === 'MEDIUM') return 'LOW';
    return 'LOW';
  }
  // STRONG conflict: abstain from disputed directional pick when OOS backtest supports the rule
  if (CONFLICT_ROUTING_ENABLED) return 'ABSTAIN';
  return tier === 'HIGH' ? 'MEDIUM' : 'LOW';
}

export interface ConflictRouteResult {
  routed: boolean;
  originalTop: MultiCheckEvaluation | null;
  selected: MultiCheckEvaluation | null;
  reason: string;
}

/**
 * When the top directional candidate has a STRONG signal conflict and OOS backtest
 * validated the conflict rule, routes the headline pick to the highest scoring
 * non directional market (goals, BTTS, corners, cards, half markets, or cushioned handicap).
 */
export function routeAroundConflict(
  candidates: MultiCheckEvaluation[],
  overrideConflict?: SignalConflictAssessment
): ConflictRouteResult {
  const valid = candidates
    .filter((c) => !isDisabledRecommendationMarket({ marketCode: c.marketCode, selection: c.selection }))
    .sort((a, b) => b.compositeScore - a.compositeScore);

  const originalTop = valid[0] ?? null;
  if (!originalTop) {
    return { routed: false, originalTop: null, selected: null, reason: 'No eligible markets available' };
  }

  const activeConflict = overrideConflict ?? originalTop.conflict;
  if (
    CONFLICT_ROUTING_ENABLED &&
    activeConflict.isDirectional &&
    activeConflict.level === 'STRONG'
  ) {
    const nonDirectional = valid.filter(
      (c) => isNonDirectionalRoutingMarket(c.marketCode) && c.recommendedTier !== 'ABSTAIN'
    );
    if (nonDirectional.length > 0) {
      const chosen = nonDirectional[0];
      return {
        routed: true,
        originalTop,
        selected: chosen,
        reason: `Routed away from disputed side pick (${activeConflict.note}) to ${chosen.selection}`,
      };
    }
    return {
      routed: false,
      originalTop,
      selected: null,
      reason: `Abstained from disputed side pick (${activeConflict.note}); no non directional market qualified`,
    };
  }

  const eligible = valid.filter((c) => c.recommendedTier !== 'ABSTAIN');
  return {
    routed: false,
    originalTop,
    selected: eligible[0] ?? null,
    reason: eligible.length > 0 ? 'Top multi check market selected' : 'No candidate passed minimum checks',
  };
}

function resolveWeightKey(marketCode: string): string {
  const c = marketCode.toUpperCase();
  if (LEARNED_WEIGHTS[c]) return c;
  if (c.startsWith('AH_')) return 'AH_HOME';
  if (c.startsWith('TOTAL_GOALS_O')) return 'O25_GOALS';
  if (c.startsWith('TOTAL_GOALS_U')) return 'O25_GOALS';
  if (c.startsWith('TEAM_GOALS_')) return 'TEAM_HOME_O15';
  if (c.startsWith('BTTS_')) return 'BTTS_YES';
  if (c.startsWith('CORNERS_1X2_')) return 'CORNERS_1X2_HOME';
  if (c.startsWith('CORNERS_')) return 'CORNERS_O95';
  if (c.startsWith('CARDS_')) return 'CARDS_O35';
  if (c.startsWith('GIBH_')) return 'GIBH_YES';
  if (c.startsWith('FH_')) return 'FH_GOALS_O05';
  if (c.startsWith('2H_DC_')) return 'DC_1X';
  if (c.startsWith('DC_')) return 'DC_1X';
  return '1X2_HOME';
}

export function predictStackedProbability(input: StackerFeatureInputs): StackedPredictionResult {
  const key = resolveWeightKey(input.marketCode);
  const entry = LEARNED_WEIGHTS[key];
  const pGoals = clip(input.pGoals);
  const pShots = clip(input.pShots ?? input.pGoals);
  const pBase = clip(input.pBase);
  const histQuality = Math.min(1, Math.min(input.homeMatches, input.awayMatches) / 20);
  const hRest = Math.min(14, input.daysSinceLastHome ?? 7);
  const aRest = Math.min(14, input.daysSinceLastAway ?? 7);
  const restDiff = (hRest - aRest) / 7;

  const h2hFamily = resolveH2hFamily(input.marketCode);
  const h2hMeta = H2H_WEIGHTS[h2hFamily];
  const h2hActiveValue =
    h2hMeta?.status === 'KEPT' ? (input.h2hSameVenueGd ?? input.h2hDiff ?? 0) : 0;

  const isExactDirect = key === input.marketCode.toUpperCase();
  const baseVec = [
    1,
    logit(pGoals),
    logit(pShots),
    logit(pBase),
    histQuality,
    restDiff,
    input.formDiff ?? 0,
    input.standingsDiff ?? 0,
    input.venueDiff ?? 0,
    h2hActiveValue, // Only active for families promoted past bootstrap CI (corners); others stay 0 (shadow)
    key === 'CARDS_O35' ? (input.refCardsDiff ?? 0) : 0,
  ];

  let pOut = pGoals;
  let usedMarketOdds = false;
  if (entry && isExactDirect) {
    if (input.pMarket != null && input.pMarket > 0.01 && input.pMarket < 0.99 && entry.withMarket) {
      const vec = [...baseVec, logit(input.pMarket)];
      let z = 0;
      for (let i = 0; i < Math.min(vec.length, entry.withMarket.length); i++) z += entry.withMarket[i] * vec[i];
      pOut = sigmoid(z);
      usedMarketOdds = true;
    } else if (entry.noMarket) {
      let z = 0;
      for (let i = 0; i < Math.min(baseVec.length, entry.noMarket.length); i++) z += entry.noMarket[i] * baseVec[i];
      pOut = sigmoid(z);
    }
  } else {
    // Complementary or sibling line: shrink gently toward pShots & league base
    pOut = sigmoid(0.75 * logit(pGoals) + 0.25 * logit(pShots));
    if (input.pMarket != null && input.pMarket > 0.01 && input.pMarket < 0.99) {
      pOut = 0.25 * pOut + 0.75 * input.pMarket;
      usedMarketOdds = true;
    }
  }

  const effectiveN = Math.max(8, Math.min(input.homeMatches, input.awayMatches) * 2);
  const samplingSe = Math.sqrt((pOut * (1 - pOut)) / effectiveN);
  const signalSpread = Math.abs(pGoals - pShots) * 0.5;
  const mktSpread = input.pMarket != null ? Math.abs(pOut - input.pMarket) * 0.4 : 0.015;
  const halfWidth = Math.min(0.22, Math.max(0.02, 1.645 * samplingSe * 0.45 + signalSpread + mktSpread));

  return {
    stackerProb: Number(clip(pOut).toFixed(4)),
    uncertaintyLow: Number(Math.max(0.01, pOut - halfWidth).toFixed(4)),
    uncertaintyHigh: Number(Math.min(0.99, pOut + halfWidth).toFixed(4)),
    halfWidth: Number(halfWidth.toFixed(4)),
    usedMarketOdds,
    familyKey: key,
  };
}

function getPriceBand(p: number): string {
  if (p >= 0.65) return 'heavy_fav(65%+)';
  if (p >= 0.50) return 'slight_fav(50-65%)';
  if (p >= 0.35) return 'balanced(35-50%)';
  return 'underdog(<35%)';
}

export function evaluateMultiCheckScorecard(
  input: StackerFeatureInputs,
  selection: string,
  liveDowngradedSegments?: Set<string>
): MultiCheckEvaluation {
  const stacked = predictStackedProbability(input);
  const conflict = assessSignalConflict(input);
  const p = stacked.stackerProb;
  const lift = p - input.pBase;
  const checks: ScorecardCheck[] = [];
  const disagreements: string[] = [];

  // 1. Break even price check
  const hasOdds = typeof input.bookmakerOdds === 'number' && input.bookmakerOdds > 1.01;
  const breakEven = hasOdds ? 1 / input.bookmakerOdds! : null;
  if (breakEven !== null) {
    const pass = p > breakEven + 0.005;
    checks.push({
      id: 'break_even',
      label: 'Above break even price',
      passed: pass,
      reason: `Calibrated ${(p * 100).toFixed(1)}% vs ${(breakEven * 100).toFixed(1)}% break even at ${input.bookmakerOdds!.toFixed(2)} odds`,
    });
    if (!pass) disagreements.push(`below break even (${(breakEven * 100).toFixed(1)}%)`);
  } else {
    checks.push({
      id: 'break_even',
      label: 'Above break even price',
      passed: false,
      reason: 'No fresh stored bookmaker price; shown as probability only',
    });
  }

  // 2. Significant lift over league base rate
  const passLift = lift >= 0.03;
  const liftDir = lift >= 0 ? 'above' : 'below';
  checks.push({
    id: 'base_rate_lift',
    label: 'Significant lift over base rate',
    passed: passLift,
    reason: `${Math.abs(lift * 100).toFixed(1)}pp ${liftDir} ${(input.pBase * 100).toFixed(1)}% league base rate`,
  });

  // 3. Uncertainty interval narrow enough
  const passUnc = stacked.halfWidth <= 0.085;
  checks.push({
    id: 'uncertainty_width',
    label: 'Narrow uncertainty interval',
    passed: passUnc,
    reason: `90% interval ${(stacked.uncertaintyLow * 100).toFixed(1)}% to ${(stacked.uncertaintyHigh * 100).toFixed(1)}% (plus or minus ${(stacked.halfWidth * 100).toFixed(1)}pp)`,
  });

  // 4. Independent signal agreement (goals, shots, form, venue, h2h)
  const isAwayMarket = /AWAY|_X2$/.test(input.marketCode.toUpperCase());
  const dir = isAwayMarket ? -1 : 1;
  let agreeCount = 0;
  if (input.pGoals > input.pBase + 0.015) agreeCount++;
  if (input.pShots != null && input.pShots > input.pBase + 0.015) agreeCount++;
  if (typeof input.oppAdjFormDiff === 'number') {
    if (input.oppAdjFormDiff * dir > 0.25) agreeCount++;
  } else if (typeof input.formDiff === 'number' && input.formDiff * dir > 0.08) {
    agreeCount++;
  }
  if (typeof input.venueDiff === 'number' && input.venueDiff * dir > 0.08) agreeCount++;
  if ((input.h2hCount ?? 0) >= 4 && conflict.h2hContribution > 0.08) agreeCount++;
  const passAgree = agreeCount >= 2;
  checks.push({
    id: 'signal_agreement',
    label: 'At least 2 independent signals agree',
    passed: passAgree,
    reason: `${agreeCount} independent signals support this side`,
  });

  // 5. No strong signal disagrees (aligned with assessSignalConflict)
  for (const sig of conflict.opposingSignals) {
    disagreements.push(sig);
  }
  const passNoOppose = conflict.level === 'NONE';
  checks.push({
    id: 'no_strong_disagreement',
    label: 'No strong opposing signal',
    passed: passNoOppose,
    reason: passNoOppose ? 'No opposing signal among measured inputs' : conflict.note,
  });

  // 6. History & data freshness
  const passHist = input.homeMatches >= 10 && input.awayMatches >= 10 && input.isDataFresh;
  checks.push({
    id: 'history_and_freshness',
    label: 'Enough history and fresh data',
    passed: passHist,
    reason: `${input.homeMatches} home and ${input.awayMatches} away stored matches (${input.isDataFresh ? 'fresh' : 'stale'})`,
  });

  // 7. Backtest bucket health (checks real Phase 1 worstSegments + live downgraded segments)
  const band = getPriceBand(input.pMarket ?? p);
  const segKey = `${input.marketCode.toUpperCase()}|${input.league.toUpperCase()}`;
  const worstMatch = (artifacts.worstSegments as { market: string; league: string; band: string; n: number; predicted: number; actual: number; gap: number }[])
    .find((w) => w.market === input.marketCode.toUpperCase() && w.league === input.league.toUpperCase() && w.band === band && Math.abs(w.gap) > 0.08);
  const liveFlagged = Boolean(liveDowngradedSegments?.has(segKey));
  const passBucket = !worstMatch && !liveFlagged;
  checks.push({
    id: 'bucket_health',
    label: 'Backtest bucket is healthy',
    passed: passBucket,
    reason: worstMatch
      ? `Historical bucket over or under confident by ${(Math.abs(worstMatch.gap) * 100).toFixed(1)}pp (n=${worstMatch.n})`
      : liveFlagged
      ? 'Segment flagged by live learning loop until hit rate recovers'
      : 'No calibration drift flagged in this league and price band',
  });
  if (!passBucket) disagreements.push('calibration bucket flagged');

  const checksPassed = checks.filter((c) => c.passed).length;
  const disabled = isDisabledRecommendationMarket({ marketCode: input.marketCode, selection });
  const compositeScore = disabled
    ? 0
    : Number((p * Math.max(0.005, lift) * (checksPassed / 7)).toFixed(6));

  let baseTier: ConfidenceTier | 'ABSTAIN' = 'ABSTAIN';
  if (!disabled) {
    if (checksPassed >= 6 && passHist && passNoOppose) {
      // Capped at MEDIUM unless stacker beats pre match market odds
      baseTier = 'MEDIUM';
    } else if (checksPassed >= 4 && passHist) {
      baseTier = 'LOW';
    }
  }
  const recommendedTier = applyConflictTierAdjustment(baseTier, conflict);

  const summaryParts: string[] = [
    `${checksPassed} of 7 checks passed (${(p * 100).toFixed(1)}% stacked probability, ${(stacked.uncertaintyLow * 100).toFixed(0)}% to ${(stacked.uncertaintyHigh * 100).toFixed(0)}% range, ${Math.abs(lift * 100).toFixed(1)}pp ${liftDir} ${(input.pBase * 100).toFixed(1)}% league base)`,
  ];
  if (conflict.level !== 'NONE') {
    const tierNote =
      conflict.level === 'STRONG' && CONFLICT_ROUTING_ENABLED
        ? 'disputed side pick withheld'
        : 'tier lowered by 1';
    summaryParts.push(`${conflict.note} (${tierNote})`);
  } else if (disagreements.length > 0) {
    summaryParts.push(`Disagreed: ${disagreements.join('; ')}`);
  } else {
    summaryParts.push('No measured signal disagreed');
  }
  const whySummary = `${summaryParts.join('. ')}.`;

  return {
    marketCode: input.marketCode,
    league: input.league,
    selection,
    stacked,
    liftOverBase: Number(lift.toFixed(4)),
    checks,
    checksPassed,
    totalChecks: 7,
    disagreements,
    conflict,
    compositeScore,
    recommendedTier,
    whySummary,
  };
}

/**
 * Selects top pick per fixture under conflict routing and slate variety rules:
 *  - Routes STRONG directional conflicts to non directional markets when OOS backtest supports it
 *  - <= 30% of slate from one market code
 *  - <= 2 identical market picks per league
 *  - Abstains when no candidate reaches >= 4 of 7 checks
 *  - Never recommends under bookings
 */
export function selectSlatePicksWithVariety(
  fixtures: { fixtureId: string; league: string; candidates: MultiCheckEvaluation[] }[]
): { fixtureId: string; pick: MultiCheckEvaluation | null; routedAroundConflict?: boolean; abstainReason?: string }[] {
  const totalFixtures = Math.max(1, fixtures.length);
  const maxPerMarket = Math.max(2, Math.floor(totalFixtures * 0.30));
  const marketCounts = new Map<string, number>();
  const leagueMarketCounts = new Map<string, number>();

  return fixtures.map((fx) => {
    const routeCheck = routeAroundConflict(fx.candidates);
    const eligible = fx.candidates
      .filter((c) => c.recommendedTier !== 'ABSTAIN' && !isDisabledRecommendationMarket({ marketCode: c.marketCode, selection: c.selection }))
      .filter((c) => (!routeCheck.routed ? true : isNonDirectionalRoutingMarket(c.marketCode)))
      .sort((a, b) => b.compositeScore - a.compositeScore);

    for (const cand of eligible) {
      const mCnt = marketCounts.get(cand.marketCode) ?? 0;
      const lmKey = `${fx.league.toUpperCase()}::${cand.marketCode}`;
      const lmCnt = leagueMarketCounts.get(lmKey) ?? 0;
      if (mCnt >= maxPerMarket) continue;
      if (lmCnt >= 2) continue;
      marketCounts.set(cand.marketCode, mCnt + 1);
      leagueMarketCounts.set(lmKey, lmCnt + 1);
      return { fixtureId: fx.fixtureId, pick: cand, routedAroundConflict: routeCheck.routed };
    }
    return {
      fixtureId: fx.fixtureId,
      pick: null,
      routedAroundConflict: routeCheck.routed,
      abstainReason:
        eligible.length === 0
          ? routeCheck.reason || 'No candidate passed at least 4 of 7 checks'
          : 'Skipped by slate variety cap',
    };
  });
}
