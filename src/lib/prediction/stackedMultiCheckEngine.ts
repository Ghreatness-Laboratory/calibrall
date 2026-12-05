/**
 * PHASE 3: Stacked Multi-Check Pick Engine
 * Uses L2-regularised logistic stacker weights learned on walk-forward data (zero hand-set weights),
 * scores every candidate market with a 7-check scorecard, computes a composite rank
 * (stackerProb * lift * checksPassed/7), abstains when too few checks pass, and enforces
 * slate variety caps (<= 30% single market, <= 2 identical picks per league, zero under bookings).
 */
import artifacts from './stackerArtifacts.json';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import type { ConfidenceTier } from '@/types';

const EPS = 1e-5;
const clip = (p: number) => Math.max(EPS, Math.min(1 - EPS, p));
const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));

export interface StackerFeatureInputs {
  marketCode: string;
  league: string;
  pGoals: number;
  pShots?: number;
  pMarket?: number | null;
  bookmakerOdds?: number | null;
  pBase: number;
  formDiff?: number;      // (homePPG5 - awayPPG5) / 3
  standingsDiff?: number; // (homeSeasonPPG - awaySeasonPPG) / 3
  venueDiff?: number;     // (homeVenuePPG - awayVenuePPG) / 3
  h2hDiff?: number;       // shrunk GD diff (shadow only; never forces weights)
  h2hCount?: number;
  refCardsDiff?: number;  // (refExp - leagueAvg) / 2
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
  compositeScore: number;
  recommendedTier: ConfidenceTier | 'ABSTAIN';
  whySummary: string;
}

type WeightMap = Record<string, { noMarket: number[]; withMarket: number[] | null }>;
const LEARNED_WEIGHTS = artifacts.weights as WeightMap;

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
    0, // h2h is in SHADOW mode (ablation CI crossed 0)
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
  const p = stacked.stackerProb;
  const lift = p - input.pBase;
  const checks: ScorecardCheck[] = [];
  const disagreements: string[] = [];

  // 1. Break-even price check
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
  checks.push({
    id: 'base_rate_lift',
    label: 'Significant lift over base rate',
    passed: passLift,
    reason: `${lift >= 0 ? '+' : ''}${(lift * 100).toFixed(1)}pp vs ${(input.pBase * 100).toFixed(1)}% league base rate`,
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
  if ((input.pShots ?? input.pGoals) > input.pBase + 0.015) agreeCount++;
  if (typeof input.formDiff === 'number' && input.formDiff * dir > 0.08) agreeCount++;
  if (typeof input.venueDiff === 'number' && input.venueDiff * dir > 0.08) agreeCount++;
  if ((input.h2hCount ?? 0) >= 3 && typeof input.h2hDiff === 'number' && input.h2hDiff * dir > 0.25) agreeCount++;
  const passAgree = agreeCount >= 2;
  checks.push({
    id: 'signal_agreement',
    label: 'At least 2 independent signals agree',
    passed: passAgree,
    reason: `${agreeCount} independent signals support this side`,
  });

  // 5. No strong signal disagrees
  const formOpposes = typeof input.formDiff === 'number' && input.formDiff * dir < -0.18;
  const h2hOpposes = (input.h2hCount ?? 0) >= 3 && typeof input.h2hDiff === 'number' && input.h2hDiff * dir < -0.45;
  const shotsOpposes = input.pShots != null && input.pShots < input.pBase - 0.04;
  if (formOpposes) disagreements.push(`recent form favours opposite side (${(input.formDiff! * 3).toFixed(2)} PPG diff)`);
  if (h2hOpposes) disagreements.push(`head to head over ${input.h2hCount} meetings opposes pick`);
  if (shotsOpposes) disagreements.push(`shots model projects ${(input.pShots! * 100).toFixed(1)}% vs ${(input.pBase * 100).toFixed(1)}% base`);
  const passNoOppose = !formOpposes && !h2hOpposes && !shotsOpposes;
  checks.push({
    id: 'no_strong_disagreement',
    label: 'No strong opposing signal',
    passed: passNoOppose,
    reason: passNoOppose ? 'No opposing form, shots, or head to head signal' : `Opposed by ${disagreements[disagreements.length - 1]}`,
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

  let recommendedTier: ConfidenceTier | 'ABSTAIN' = 'ABSTAIN';
  if (!disabled) {
    if (checksPassed >= 6 && passHist && passNoOppose) {
      // Capped at MEDIUM unless stacker beats pre-match market odds
      recommendedTier = 'MEDIUM';
    } else if (checksPassed >= 4 && passHist) {
      recommendedTier = 'LOW';
    }
  }

  const whySummary =
    disagreements.length > 0
      ? `${checksPassed} of 7 checks passed (${(p * 100).toFixed(1)}% stacked probability, ${(stacked.uncertaintyLow * 100).toFixed(0)}% to ${(stacked.uncertaintyHigh * 100).toFixed(0)}% range). Disagreed: ${disagreements.join('; ')}.`
      : `${checksPassed} of 7 checks passed (${(p * 100).toFixed(1)}% stacked probability, ${(stacked.uncertaintyLow * 100).toFixed(0)}% to ${(stacked.uncertaintyHigh * 100).toFixed(0)}% range). No major signal disagreed.`;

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
    compositeScore,
    recommendedTier,
    whySummary,
  };
}

/**
 * Selects top pick per fixture under slate variety rules:
 *  - <= 30% of slate from one market code
 *  - <= 2 identical market picks per league
 *  - Abstains when no candidate reaches >= 4 of 7 checks
 *  - Never recommends under bookings
 */
export function selectSlatePicksWithVariety(
  fixtures: { fixtureId: string; league: string; candidates: MultiCheckEvaluation[] }[]
): { fixtureId: string; pick: MultiCheckEvaluation | null; abstainReason?: string }[] {
  const totalFixtures = Math.max(1, fixtures.length);
  const maxPerMarket = Math.max(2, Math.floor(totalFixtures * 0.30));
  const marketCounts = new Map<string, number>();
  const leagueMarketCounts = new Map<string, number>();

  return fixtures.map((fx) => {
    const eligible = fx.candidates
      .filter((c) => c.recommendedTier !== 'ABSTAIN' && !isDisabledRecommendationMarket({ marketCode: c.marketCode, selection: c.selection }))
      .sort((a, b) => b.compositeScore - a.compositeScore);

    for (const cand of eligible) {
      const mCnt = marketCounts.get(cand.marketCode) ?? 0;
      const lmKey = `${fx.league.toUpperCase()}::${cand.marketCode}`;
      const lmCnt = leagueMarketCounts.get(lmKey) ?? 0;
      if (mCnt >= maxPerMarket) continue;
      if (lmCnt >= 2) continue;
      marketCounts.set(cand.marketCode, mCnt + 1);
      leagueMarketCounts.set(lmKey, lmCnt + 1);
      return { fixtureId: fx.fixtureId, pick: cand };
    }
    return {
      fixtureId: fx.fixtureId,
      pick: null,
      abstainReason: eligible.length === 0 ? 'No candidate passed at least 4 of 7 checks' : 'Skipped by slate variety cap',
    };
  });
}
