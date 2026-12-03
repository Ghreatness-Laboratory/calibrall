// CALIBRALL: Multi-Market Head-to-Head (H2H) Feature & Shrinkage Engine
// Builds causal pre-kickoff H2H features across any competition (last 5 years, max 8 meetings),
// applies recency, venue, and manager/squad regime weights, shrinks residuals against predicted expectations,
// detects strong H2H conflicts, and produces capped probability shifts.

import { cleanDisplayText } from '@/lib/utils/formatText';

export type H2HMarketFamily = 'result' | 'goal_totals' | 'btts' | 'corners' | 'cards';
export type H2HLeagueGroup = 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
export type H2HWeightStrength = 'none' | 'light' | 'moderate' | 'strong';

export interface H2HMeetingRecord {
  date: string;
  season: string;
  competitionCode: string;
  homeTeam: string;
  awayTeam: string;
  homeGoals: number;
  awayGoals: number;
  /** True when the current fixture's home team was also the home team in this past meeting. */
  isHomeForA?: boolean;
  homeCorners?: number | null;
  awayCorners?: number | null;
  totalCorners?: number | null;
  totalCards?: number | null;
  referee?: string | null;
  /** Optional historical pre-kickoff expectations if supplied by walk-forward evaluation */
  expectedHomeGoals?: number;
  expectedAwayGoals?: number;
  expectedHomeWinProb?: number;
  expectedDrawProb?: number;
  expectedAwayWinProb?: number;
  expectedBttsProb?: number;
  expectedOver15Prob?: number;
  expectedOver25Prob?: number;
  expectedOver35Prob?: number;
  expectedCorners?: number;
  expectedCards?: number;
  homeManager?: string;
  awayManager?: string;
  isSimilarManagerContext: boolean;
}

export interface H2HEvaluationContext {
  kickoffTime?: string;
  expectedHomeXg: number;
  expectedAwayXg: number;
  expectedHomeWinProb?: number;
  expectedDrawProb?: number;
  expectedAwayWinProb?: number;
  expectedBttsProb?: number;
  expectedOver15Prob?: number;
  expectedOver25Prob?: number;
  expectedOver35Prob?: number;
  expectedCorners?: number;
  expectedCards?: number;
  referee?: string;
  homeManagerAppointedDate?: string;
  awayManagerAppointedDate?: string;
  minMeetings?: number;
}

export interface H2HVenueBreakdown {
  n: number;
  winsHome: number;
  draws: number;
  winsAway: number;
  avgHomeGoals: number;
  avgAwayGoals: number;
  avgTotalGoals: number;
  avgGoalDiff: number;
}

export interface H2HFeatureBundle {
  meetingsCount: number;
  filteredRecentCount: number;
  effectiveSampleSize: number;
  cornerMeetingsCount: number;
  cardMeetingsCount: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  last5HomeWins: number;
  last5Draws: number;
  last5AwayWins: number;
  last5Count: number;
  sameVenue: H2HVenueBreakdown;
  reverseVenue: H2HVenueBreakdown;
  avgHomeGoalsFor: number;
  avgAwayGoalsFor: number;
  avgGoalDifference: number;
  weightedGoalDifference: number;
  avgTotalGoals: number;
  weightedTotalGoals: number;
  bttsRate: number | null;
  weightedBttsRate: number | null;
  over15Rate: number | null;
  weightedOver15Rate: number | null;
  over25Rate: number | null;
  weightedOver25Rate: number | null;
  over35Rate: number | null;
  weightedOver35Rate: number | null;
  avgTotalCorners: number | null;
  weightedTotalCorners: number | null;
  avgTotalCards: number | null;
  weightedTotalCards: number | null;
  refereeMatchCount: number;
  refereeH2HAvgCards: number | null;
  /** Weighted residuals = actual - expected (from home team's perspective for results) */
  resultShareResidual: number;
  goalDiffResidual: number;
  totalGoalsResidual: number;
  bttsResidual: number;
  over15Residual: number;
  over25Residual: number;
  over35Residual: number;
  cornersResidual: number;
  cardsResidual: number;
  totalMeetingsWeight: number;
  resultsSummaryText: string;
}

export interface H2HEvaluationResult {
  meetingsCount: number;
  filteredRecentCount: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  avgGoalDifference: number;
  shrunkGoalDifference: number;
  sampleWeight: number;
  venueContradictionDetected: boolean;
  ablationStatus: 'retained_low_weight' | 'dropped_unfiltered';
  summaryText: string;
  bundle: H2HFeatureBundle;
}

export interface H2HFamilyParams {
  kappa: number;
  weight: number;
  maxProbShift: number;
  conflictPenaltyScale: number;
  minMeetings: number;
}

export interface H2HMarketAdjustmentResult {
  baselineProb: number;
  adjustedProb: number;
  delta: number;
  shrinkage: number;
  weightApplied: number;
  weightStrength: H2HWeightStrength;
  supportScore: number; // +1 = H2H strongly supports this pick, -1 = strongly opposes
  conflictDetected: boolean;
  conflictRiskLine?: string;
  effectLine: string;
  sufficientHistory: boolean;
}

export const DEFAULT_H2H_MIN_MEETINGS = 3;
export const DEFAULT_H2H_MAX_MEETINGS = 8;
export const H2H_FIVE_YEARS_MS = 5 * 365.25 * 24 * 60 * 60 * 1000;
const RECENCY_HALF_LIFE_DAYS = 540; // ~18 months
const SQUAD_TURNOVER_SOFT_DAYS = 730;
const SQUAD_TURNOVER_HARD_DAYS = 1095;

export function logitProb(p: number): number {
  const c = Math.max(0.001, Math.min(0.999, p));
  return Math.log(c / (1 - c));
}

export function sigmoidLogit(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

export function clampNumber(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normTeamName(name: string): string {
  return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function computeMeetingWeight(
  m: H2HMeetingRecord,
  isHomeForA: boolean,
  refMs: number,
  ctx?: H2HEvaluationContext
): number {
  const mMs = Date.parse(m.date);
  const ageDays = !isNaN(mMs) ? Math.max(0, (refMs - mMs) / (1000 * 60 * 60 * 24)) : 365;

  // Exponential recency weight (older meetings get progressively less weight)
  const recencyW = Math.exp((-Math.LN2 * ageDays) / RECENCY_HALF_LIFE_DAYS);

  // Venue-aware weighting: exact same ground gets 1.0, reverse fixture gets 0.65
  const venueW = isHomeForA ? 1.0 : 0.65;

  // Manager / squad turnover discount
  let regimeW = m.isSimilarManagerContext === false ? 0.5 : 1.0;

  let managerChangeCount = 0;
  if (ctx?.homeManagerAppointedDate && !isNaN(mMs)) {
    const apptMs = Date.parse(ctx.homeManagerAppointedDate);
    if (!isNaN(apptMs) && mMs < apptMs) managerChangeCount++;
  }
  if (ctx?.awayManagerAppointedDate && !isNaN(mMs)) {
    const apptMs = Date.parse(ctx.awayManagerAppointedDate);
    if (!isNaN(apptMs) && mMs < apptMs) managerChangeCount++;
  }
  if (managerChangeCount === 1) {
    regimeW *= 0.72;
  } else if (managerChangeCount >= 2) {
    regimeW *= 0.52;
  }

  if (ageDays > SQUAD_TURNOVER_HARD_DAYS) {
    regimeW *= 0.6;
  } else if (ageDays > SQUAD_TURNOVER_SOFT_DAYS) {
    regimeW *= 0.8;
  }

  return Math.max(0.05, recencyW * venueW * regimeW);
}

/**
 * Poisson approximation helpers when explicit prior market expectations were not pre-supplied.
 */
function approxPoissonTotalsFromXg(homeXg: number, awayXg: number) {
  const lTotal = Math.max(0.4, homeXg + awayXg);
  const p0 = Math.exp(-lTotal);
  const p1 = p0 * lTotal;
  const p2 = p1 * (lTotal / 2);
  const p3 = p2 * (lTotal / 3);
  const over15 = 1 - (p0 + p1);
  const over25 = 1 - (p0 + p1 + p2);
  const over35 = 1 - (p0 + p1 + p2 + p3);
  const pHomeScore = 1 - Math.exp(-Math.max(0.15, homeXg));
  const pAwayScore = 1 - Math.exp(-Math.max(0.15, awayXg));
  const btts = clampNumber(pHomeScore * pAwayScore, 0.05, 0.92);
  const diff = homeXg - awayXg;
  const homeShare = sigmoidLogit(0.85 * diff);
  return { over15, over25, over35, btts, homeShare };
}

/**
 * Builds rich pre-kickoff H2H features from past meetings between two teams.
 */
export function buildH2HFeatureBundle(
  homeTeam: string,
  awayTeam: string,
  meetings: H2HMeetingRecord[],
  ctx: H2HEvaluationContext
): H2HFeatureBundle {
  const refMs = ctx.kickoffTime ? Date.parse(ctx.kickoffTime) : Date.now();
  const safeRefMs = isNaN(refMs) ? Date.now() : refMs;
  const cutoffMs = safeRefMs - H2H_FIVE_YEARS_MS;
  const homeNorm = normTeamName(homeTeam);

  // Enforce strict temporal ordering, <= 5 years, max 8 meetings
  const validMeetings = meetings
    .filter(m => {
      const ms = Date.parse(m.date);
      if (!isNaN(ms)) {
        if (ctx.kickoffTime && ms >= safeRefMs) return false;
        if (ms < cutoffMs) return false;
      }
      return true;
    })
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice(0, DEFAULT_H2H_MAX_MEETINGS);

  const n = validMeetings.length;
  const priorApprox = approxPoissonTotalsFromXg(ctx.expectedHomeXg, ctx.expectedAwayXg);
  const fallbackExpHomeShare =
    ctx.expectedHomeWinProb !== undefined && ctx.expectedDrawProb !== undefined
      ? ctx.expectedHomeWinProb + 0.5 * ctx.expectedDrawProb
      : priorApprox.homeShare;
  const fallbackExpGoalDiff = ctx.expectedHomeXg - ctx.expectedAwayXg;
  const fallbackExpTotalGoals = ctx.expectedHomeXg + ctx.expectedAwayXg;
  const fallbackExpBtts = ctx.expectedBttsProb ?? priorApprox.btts;
  const fallbackExpO15 = ctx.expectedOver15Prob ?? priorApprox.over15;
  const fallbackExpO25 = ctx.expectedOver25Prob ?? priorApprox.over25;
  const fallbackExpO35 = ctx.expectedOver35Prob ?? priorApprox.over35;
  const fallbackExpCorners = ctx.expectedCorners ?? 9.8;
  const fallbackExpCards = ctx.expectedCards ?? 4.1;

  if (n === 0) {
    const emptySplit: H2HVenueBreakdown = {
      n: 0,
      winsHome: 0,
      draws: 0,
      winsAway: 0,
      avgHomeGoals: 0,
      avgAwayGoals: 0,
      avgTotalGoals: 0,
      avgGoalDiff: 0,
    };
    return {
      meetingsCount: 0,
      filteredRecentCount: 0,
      effectiveSampleSize: 0,
      cornerMeetingsCount: 0,
      cardMeetingsCount: 0,
      homeWins: 0,
      draws: 0,
      awayWins: 0,
      last5HomeWins: 0,
      last5Draws: 0,
      last5AwayWins: 0,
      last5Count: 0,
      sameVenue: { ...emptySplit },
      reverseVenue: { ...emptySplit },
      avgHomeGoalsFor: 0,
      avgAwayGoalsFor: 0,
      avgGoalDifference: 0,
      weightedGoalDifference: 0,
      avgTotalGoals: 0,
      weightedTotalGoals: 0,
      bttsRate: null,
      weightedBttsRate: null,
      over15Rate: null,
      weightedOver15Rate: null,
      over25Rate: null,
      weightedOver25Rate: null,
      over35Rate: null,
      weightedOver35Rate: null,
      avgTotalCorners: null,
      weightedTotalCorners: null,
      avgTotalCards: null,
      weightedTotalCards: null,
      refereeMatchCount: 0,
      refereeH2HAvgCards: null,
      resultShareResidual: 0,
      goalDiffResidual: 0,
      totalGoalsResidual: 0,
      bttsResidual: 0,
      over15Residual: 0,
      over25Residual: 0,
      over35Residual: 0,
      cornersResidual: 0,
      cardsResidual: 0,
      totalMeetingsWeight: 0,
      resultsSummaryText: '0 meetings in the last 5 years',
    };
  }

  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let last5HomeWins = 0;
  let last5Draws = 0;
  let last5AwayWins = 0;
  const last5Count = Math.min(5, n);

  let sameN = 0;
  let sameWinsH = 0;
  let sameDraws = 0;
  let sameWinsA = 0;
  let sameSumH = 0;
  let sameSumA = 0;

  let revN = 0;
  let revWinsH = 0;
  let revDraws = 0;
  let revWinsA = 0;
  let revSumH = 0;
  let revSumA = 0;

  let sumHomeGoalsFor = 0;
  let sumAwayGoalsFor = 0;
  let sumTotalGoals = 0;
  let bttsHits = 0;
  let o15Hits = 0;
  let o25Hits = 0;
  let o35Hits = 0;

  let cornerN = 0;
  let sumCorners = 0;
  let wCornerSum = 0;
  let wCornerResSum = 0;
  let wCornerWeight = 0;

  let cardN = 0;
  let sumCards = 0;
  let wCardSum = 0;
  let wCardResSum = 0;
  let wCardWeight = 0;
  let refCardN = 0;
  let refCardSum = 0;

  let sumW = 0;
  let sumW2 = 0;
  let wGoalDiffSum = 0;
  let wTotalGoalsSum = 0;
  let wBttsSum = 0;
  let wO15Sum = 0;
  let wO25Sum = 0;
  let wO35Sum = 0;

  let wShareResSum = 0;
  let wGoalDiffResSum = 0;
  let wTotalGoalsResSum = 0;
  let wBttsResSum = 0;
  let wO15ResSum = 0;
  let wO25ResSum = 0;
  let wO35ResSum = 0;

  const targetRefNorm = ctx.referee ? ctx.referee.trim().toLowerCase() : '';

  validMeetings.forEach((m, idx) => {
    const isHomeForA =
      typeof m.isHomeForA === 'boolean'
        ? m.isHomeForA
        : normTeamName(m.homeTeam) === homeNorm;

    // Goals mapped into current fixture perspective (A = current home team, B = current away team)
    const goalsA = isHomeForA ? m.homeGoals : m.awayGoals;
    const goalsB = isHomeForA ? m.awayGoals : m.homeGoals;
    const diffA = goalsA - goalsB;
    const tot = goalsA + goalsB;

    sumHomeGoalsFor += goalsA;
    sumAwayGoalsFor += goalsB;
    sumTotalGoals += tot;

    if (goalsA > goalsB) {
      homeWins++;
      if (idx < 5) last5HomeWins++;
    } else if (goalsA === goalsB) {
      draws++;
      if (idx < 5) last5Draws++;
    } else {
      awayWins++;
      if (idx < 5) last5AwayWins++;
    }

    if (isHomeForA) {
      sameN++;
      sameSumH += goalsA;
      sameSumA += goalsB;
      if (goalsA > goalsB) sameWinsH++;
      else if (goalsA === goalsB) sameDraws++;
      else sameWinsA++;
    } else {
      revN++;
      revSumH += goalsA;
      revSumA += goalsB;
      if (goalsA > goalsB) revWinsH++;
      else if (goalsA === goalsB) revDraws++;
      else revWinsA++;
    }

    const isBtts = m.homeGoals >= 1 && m.awayGoals >= 1 ? 1 : 0;
    const isO15 = tot > 1.5 ? 1 : 0;
    const isO25 = tot > 2.5 ? 1 : 0;
    const isO35 = tot > 3.5 ? 1 : 0;

    bttsHits += isBtts;
    o15Hits += isO15;
    o25Hits += isO25;
    o35Hits += isO35;

    const w = computeMeetingWeight(m, isHomeForA, safeRefMs, ctx);
    sumW += w;
    sumW2 += w * w;

    wGoalDiffSum += w * diffA;
    wTotalGoalsSum += w * tot;
    wBttsSum += w * isBtts;
    wO15Sum += w * isO15;
    wO25Sum += w * isO25;
    wO35Sum += w * isO35;

    // Expectations oriented relative to current home team A
    let expShareA = fallbackExpHomeShare;
    let expDiffA = fallbackExpGoalDiff;
    if (
      m.expectedHomeWinProb !== undefined &&
      m.expectedDrawProb !== undefined &&
      m.expectedAwayWinProb !== undefined
    ) {
      expShareA = isHomeForA
        ? m.expectedHomeWinProb + 0.5 * m.expectedDrawProb
        : m.expectedAwayWinProb + 0.5 * m.expectedDrawProb;
    }
    if (m.expectedHomeGoals !== undefined && m.expectedAwayGoals !== undefined) {
      expDiffA = isHomeForA
        ? m.expectedHomeGoals - m.expectedAwayGoals
        : m.expectedAwayGoals - m.expectedHomeGoals;
    }

    const actualShareA = goalsA > goalsB ? 1 : goalsA === goalsB ? 0.5 : 0;
    const expTotal =
      m.expectedHomeGoals !== undefined && m.expectedAwayGoals !== undefined
        ? m.expectedHomeGoals + m.expectedAwayGoals
        : fallbackExpTotalGoals;
    const expBtts = m.expectedBttsProb ?? fallbackExpBtts;
    const expO15 = m.expectedOver15Prob ?? fallbackExpO15;
    const expO25 = m.expectedOver25Prob ?? fallbackExpO25;
    const expO35 = m.expectedOver35Prob ?? fallbackExpO35;

    wShareResSum += w * (actualShareA - expShareA);
    wGoalDiffResSum += w * (diffA - expDiffA);
    wTotalGoalsResSum += w * (tot - expTotal);
    wBttsResSum += w * (isBtts - expBtts);
    wO15ResSum += w * (isO15 - expO15);
    wO25ResSum += w * (isO25 - expO25);
    wO35ResSum += w * (isO35 - expO35);

    const totalCorners =
      m.totalCorners ??
      (m.homeCorners !== undefined && m.homeCorners !== null && m.awayCorners !== undefined && m.awayCorners !== null
        ? m.homeCorners + m.awayCorners
        : null);
    if (totalCorners !== null && isFinite(totalCorners)) {
      cornerN++;
      sumCorners += totalCorners;
      const expC = m.expectedCorners ?? fallbackExpCorners;
      wCornerSum += w * totalCorners;
      wCornerResSum += w * (totalCorners - expC);
      wCornerWeight += w;
    }

    const totalCards = m.totalCards ?? null;
    if (totalCards !== null && isFinite(totalCards)) {
      cardN++;
      sumCards += totalCards;
      const expCd = m.expectedCards ?? fallbackExpCards;
      wCardSum += w * totalCards;
      wCardResSum += w * (totalCards - expCd);
      wCardWeight += w;

      if (targetRefNorm && m.referee && m.referee.trim().toLowerCase() === targetRefNorm) {
        refCardN++;
        refCardSum += totalCards;
      }
    }
  });

  const kishNEff = sumW2 > 0 ? Math.min(n, (sumW * sumW) / sumW2) : 0;
  // Blend Kish effective N with sum of weights so downweighted old/reverse meetings count less than full recent same-venue meetings
  const effectiveSampleSize = Number((0.5 * kishNEff + 0.5 * Math.min(n, sumW)).toFixed(3));

  const homeWord = homeWins === 1 ? 'win' : 'wins';
  const drawWord = draws === 1 ? 'draw' : 'draws';
  const awayWord = awayWins === 1 ? 'win' : 'wins';
  const resultsSummaryText = cleanDisplayText(
    `${homeTeam} ${homeWins} ${homeWord}, ${draws} ${drawWord}, ${awayTeam} ${awayWins} ${awayWord}`
  );

  return {
    meetingsCount: n,
    filteredRecentCount: n,
    effectiveSampleSize,
    cornerMeetingsCount: cornerN,
    cardMeetingsCount: cardN,
    homeWins,
    draws,
    awayWins,
    last5HomeWins,
    last5Draws,
    last5AwayWins,
    last5Count,
    sameVenue: {
      n: sameN,
      winsHome: sameWinsH,
      draws: sameDraws,
      winsAway: sameWinsA,
      avgHomeGoals: sameN > 0 ? Number((sameSumH / sameN).toFixed(2)) : 0,
      avgAwayGoals: sameN > 0 ? Number((sameSumA / sameN).toFixed(2)) : 0,
      avgTotalGoals: sameN > 0 ? Number(((sameSumH + sameSumA) / sameN).toFixed(2)) : 0,
      avgGoalDiff: sameN > 0 ? Number(((sameSumH - sameSumA) / sameN).toFixed(2)) : 0,
    },
    reverseVenue: {
      n: revN,
      winsHome: revWinsH,
      draws: revDraws,
      winsAway: revWinsA,
      avgHomeGoals: revN > 0 ? Number((revSumH / revN).toFixed(2)) : 0,
      avgAwayGoals: revN > 0 ? Number((revSumA / revN).toFixed(2)) : 0,
      avgTotalGoals: revN > 0 ? Number(((revSumH + revSumA) / revN).toFixed(2)) : 0,
      avgGoalDiff: revN > 0 ? Number(((revSumH - revSumA) / revN).toFixed(2)) : 0,
    },
    avgHomeGoalsFor: Number((sumHomeGoalsFor / n).toFixed(2)),
    avgAwayGoalsFor: Number((sumAwayGoalsFor / n).toFixed(2)),
    avgGoalDifference: Number(((sumHomeGoalsFor - sumAwayGoalsFor) / n).toFixed(2)),
    weightedGoalDifference: sumW > 0 ? Number((wGoalDiffSum / sumW).toFixed(3)) : 0,
    avgTotalGoals: Number((sumTotalGoals / n).toFixed(2)),
    weightedTotalGoals: sumW > 0 ? Number((wTotalGoalsSum / sumW).toFixed(3)) : 0,
    bttsRate: Number((bttsHits / n).toFixed(3)),
    weightedBttsRate: sumW > 0 ? Number((wBttsSum / sumW).toFixed(3)) : null,
    over15Rate: Number((o15Hits / n).toFixed(3)),
    weightedOver15Rate: sumW > 0 ? Number((wO15Sum / sumW).toFixed(3)) : null,
    over25Rate: Number((o25Hits / n).toFixed(3)),
    weightedOver25Rate: sumW > 0 ? Number((wO25Sum / sumW).toFixed(3)) : null,
    over35Rate: Number((o35Hits / n).toFixed(3)),
    weightedOver35Rate: sumW > 0 ? Number((wO35Sum / sumW).toFixed(3)) : null,
    avgTotalCorners: cornerN > 0 ? Number((sumCorners / cornerN).toFixed(2)) : null,
    weightedTotalCorners: wCornerWeight > 0 ? Number((wCornerSum / wCornerWeight).toFixed(3)) : null,
    avgTotalCards: cardN > 0 ? Number((sumCards / cardN).toFixed(2)) : null,
    weightedTotalCards: wCardWeight > 0 ? Number((wCardSum / wCardWeight).toFixed(3)) : null,
    refereeMatchCount: refCardN,
    refereeH2HAvgCards: refCardN > 0 ? Number((refCardSum / refCardN).toFixed(2)) : null,
    resultShareResidual: sumW > 0 ? Number((wShareResSum / sumW).toFixed(4)) : 0,
    goalDiffResidual: sumW > 0 ? Number((wGoalDiffResSum / sumW).toFixed(4)) : 0,
    totalGoalsResidual: sumW > 0 ? Number((wTotalGoalsResSum / sumW).toFixed(4)) : 0,
    bttsResidual: sumW > 0 ? Number((wBttsResSum / sumW).toFixed(4)) : 0,
    over15Residual: sumW > 0 ? Number((wO15ResSum / sumW).toFixed(4)) : 0,
    over25Residual: sumW > 0 ? Number((wO25ResSum / sumW).toFixed(4)) : 0,
    over35Residual: sumW > 0 ? Number((wO35ResSum / sumW).toFixed(4)) : 0,
    cornersResidual: wCornerWeight > 0 ? Number((wCornerResSum / wCornerWeight).toFixed(4)) : 0,
    cardsResidual: wCardWeight > 0 ? Number((wCardResSum / wCardWeight).toFixed(4)) : 0,
    totalMeetingsWeight: Number(sumW.toFixed(3)),
    resultsSummaryText,
  };
}

/**
 * Legacy-compatible contextual H2H evaluation enriched with the full H2HFeatureBundle.
 */
export function evaluateContextualH2H(
  homeTeam: string,
  awayTeam: string,
  meetings: H2HMeetingRecord[],
  expectedModelGoalDiff: number = 0.0,
  ctx?: Partial<H2HEvaluationContext>
): H2HEvaluationResult {
  const fullCtx: H2HEvaluationContext = {
    kickoffTime: ctx?.kickoffTime,
    expectedHomeXg: ctx?.expectedHomeXg ?? Math.max(0.4, 1.35 + expectedModelGoalDiff * 0.5),
    expectedAwayXg: ctx?.expectedAwayXg ?? Math.max(0.4, 1.35 - expectedModelGoalDiff * 0.5),
    expectedHomeWinProb: ctx?.expectedHomeWinProb,
    expectedDrawProb: ctx?.expectedDrawProb,
    expectedAwayWinProb: ctx?.expectedAwayWinProb,
    expectedBttsProb: ctx?.expectedBttsProb,
    expectedOver15Prob: ctx?.expectedOver15Prob,
    expectedOver25Prob: ctx?.expectedOver25Prob,
    expectedOver35Prob: ctx?.expectedOver35Prob,
    expectedCorners: ctx?.expectedCorners,
    expectedCards: ctx?.expectedCards,
    referee: ctx?.referee,
    homeManagerAppointedDate: ctx?.homeManagerAppointedDate,
    awayManagerAppointedDate: ctx?.awayManagerAppointedDate,
    minMeetings: ctx?.minMeetings ?? DEFAULT_H2H_MIN_MEETINGS,
  };

  const bundle = buildH2HFeatureBundle(homeTeam, awayTeam, meetings, fullCtx);
  const n = bundle.filteredRecentCount;

  if (n === 0) {
    return {
      meetingsCount: 0,
      filteredRecentCount: 0,
      homeWins: 0,
      draws: 0,
      awayWins: 0,
      avgGoalDifference: 0.0,
      shrunkGoalDifference: 0.0,
      sampleWeight: 0.0,
      venueContradictionDetected: false,
      ablationStatus: 'retained_low_weight',
      summaryText: 'Not enough meetings to use H2H',
      bundle,
    };
  }

  const sampleWeight = bundle.effectiveSampleSize / (bundle.effectiveSampleSize + 10);
  const shrunkGoalDiff =
    sampleWeight * bundle.weightedGoalDifference + (1 - sampleWeight) * expectedModelGoalDiff;

  const venueContradiction =
    (expectedModelGoalDiff > 0.25 && bundle.last5Count >= 4 && bundle.last5AwayWins >= 3) ||
    (expectedModelGoalDiff < -0.25 && bundle.last5Count >= 4 && bundle.last5HomeWins >= 3);

  const meetingNoun = n === 1 ? 'meeting' : 'meetings';
  return {
    meetingsCount: n,
    filteredRecentCount: n,
    homeWins: bundle.homeWins,
    draws: bundle.draws,
    awayWins: bundle.awayWins,
    avgGoalDifference: bundle.avgGoalDifference,
    shrunkGoalDifference: Number(shrunkGoalDiff.toFixed(2)),
    sampleWeight: Number(sampleWeight.toFixed(3)),
    venueContradictionDetected: venueContradiction,
    ablationStatus: 'retained_low_weight',
    summaryText: cleanDisplayText(
      `H2H context: ${n} ${meetingNoun} (${bundle.homeWins}W ${bundle.draws}D ${bundle.awayWins}L), avg ${bundle.avgTotalGoals.toFixed(2)} goals, weight ${(sampleWeight * 100).toFixed(0)}%`
    ),
    bundle,
  };
}

export function mapMarketCodeToH2HFamily(marketCode: string): H2HMarketFamily | null {
  const code = (marketCode || '').toUpperCase();
  if (
    code.startsWith('1X2_') ||
    code.startsWith('DC_') ||
    code.startsWith('DNB_') ||
    code.startsWith('AH_') ||
    code.startsWith('EH_') ||
    code.startsWith('SECOND_HALF_')
  ) {
    return 'result';
  }
  if (code.startsWith('BTTS_')) {
    return 'btts';
  }
  if (code.startsWith('CORNERS_') || code.startsWith('TEAM_CORNERS_') || code.startsWith('CORNER_HC_')) {
    return 'corners';
  }
  if (code.startsWith('CARDS_') || code.startsWith('TEAM_BOOKINGS_') || code.startsWith('BOOKING_')) {
    return 'cards';
  }
  if (
    code.startsWith('TOTAL_GOALS_') ||
    code.startsWith('TEAM_GOALS_') ||
    code.startsWith('FH_GOALS_') ||
    code.startsWith('GOAL_BOUNDS_') ||
    code.includes('MULTI_GOALS') ||
    code.startsWith('GOAL_RUNS_') ||
    code === 'DRAW_OR_O25' ||
    code.startsWith('COMBO_')
  ) {
    return 'goal_totals';
  }
  return null;
}

export function classifyWeightStrength(weightApplied: number, conflictDetected: boolean): H2HWeightStrength {
  const w = Math.abs(weightApplied);
  if (w < 0.005 && !conflictDetected) return 'none';
  if (w >= 0.08 || (conflictDetected && w >= 0.04)) return 'strong';
  if (w >= 0.03) return 'moderate';
  return 'light';
}

function resolveMarketDirectionAndResidual(
  marketCode: string,
  bundle: H2HFeatureBundle,
  homeTeam: string,
  awayTeam: string
): {
  signedResidual: number;
  opposingWins: number;
  opposingCount: number;
  opposingTeamName: string;
  isResultSidePick: boolean;
  familyCount: number;
  residualScale: number;
} {
  const code = marketCode.toUpperCase();

  // Result / DC / DNB / AH markets
  if (code === '1X2_HOME' || code === 'DC_1X' || code === 'DNB_HOME' || code.startsWith('AH_HOME_')) {
    // Opponent wins in last 5 or all meetings
    const oppWinsL5 = bundle.last5AwayWins;
    const oppAll = bundle.awayWins;
    const scale = code === '1X2_HOME' ? 1.0 : code === 'DC_1X' ? 1.15 : 1.05;
    // Note: for DC_1X, if away won 4 of last 5, home_or_draw is directly opposed!
    return {
      signedResidual: 0.7 * bundle.resultShareResidual + 0.3 * clampNumber(bundle.goalDiffResidual / 2.2, -1, 1),
      opposingWins: oppWinsL5 > 0 ? oppWinsL5 : oppAll,
      opposingCount: oppWinsL5 > 0 ? bundle.last5Count : bundle.meetingsCount,
      opposingTeamName: awayTeam,
      isResultSidePick: true,
      familyCount: bundle.meetingsCount,
      residualScale: scale,
    };
  }

  if (code === '1X2_AWAY' || code === 'DC_X2' || code === 'DNB_AWAY' || code.startsWith('AH_AWAY_')) {
    const oppWinsL5 = bundle.last5HomeWins;
    const oppAll = bundle.homeWins;
    const scale = code === '1X2_AWAY' ? 1.0 : code === 'DC_X2' ? 1.15 : 1.05;
    return {
      signedResidual: -0.7 * bundle.resultShareResidual - 0.3 * clampNumber(bundle.goalDiffResidual / 2.2, -1, 1),
      opposingWins: oppWinsL5 > 0 ? oppWinsL5 : oppAll,
      opposingCount: oppWinsL5 > 0 ? bundle.last5Count : bundle.meetingsCount,
      opposingTeamName: homeTeam,
      isResultSidePick: true,
      familyCount: bundle.meetingsCount,
      residualScale: scale,
    };
  }

  if (code === '1X2_DRAW' || code === 'DC_12') {
    const drawRate = bundle.meetingsCount > 0 ? bundle.draws / bundle.meetingsCount : 0.27;
    const drawResidual = drawRate - 0.27;
    return {
      signedResidual: code === '1X2_DRAW' ? drawResidual : -drawResidual,
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: awayTeam,
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.85,
    };
  }

  // BTTS
  if (code === 'BTTS_YES' || code === 'BTTS_NO') {
    const sign = code === 'BTTS_YES' ? 1 : -1;
    return {
      signedResidual: sign * bundle.bttsResidual,
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 1.0,
    };
  }

  // Corners
  if (code.startsWith('CORNERS_O') || code.startsWith('CORNERS_U')) {
    const isOver = code.startsWith('CORNERS_O');
    const sign = isOver ? 1 : -1;
    // Convert corners count residual (~ +/- 3 corners) to bounded [-1, 1] scale
    return {
      signedResidual: sign * clampNumber(bundle.cornersResidual / 3.0, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.cornerMeetingsCount,
      residualScale: 1.0,
    };
  }

  // Cards
  if (code.startsWith('CARDS_O') || code.startsWith('CARDS_U')) {
    const isOver = code.startsWith('CARDS_O');
    const sign = isOver ? 1 : -1;
    return {
      signedResidual: sign * clampNumber(bundle.cardsResidual / 2.2, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.cardMeetingsCount,
      residualScale: 1.0,
    };
  }

  // Goal totals & sub-markets
  if (code === 'TOTAL_GOALS_O15' || code === 'TOTAL_GOALS_U15') {
    const sign = code === 'TOTAL_GOALS_O15' ? 1 : -1;
    return {
      signedResidual: sign * (0.6 * bundle.over15Residual + 0.4 * clampNumber(bundle.totalGoalsResidual / 1.5, -1, 1)),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 1.0,
    };
  }
  if (code === 'TOTAL_GOALS_O25' || code === 'TOTAL_GOALS_U25') {
    const sign = code === 'TOTAL_GOALS_O25' ? 1 : -1;
    return {
      signedResidual: sign * (0.65 * bundle.over25Residual + 0.35 * clampNumber(bundle.totalGoalsResidual / 1.5, -1, 1)),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 1.0,
    };
  }
  if (code === 'TOTAL_GOALS_O35' || code === 'TOTAL_GOALS_U35') {
    const sign = code === 'TOTAL_GOALS_O35' ? 1 : -1;
    return {
      signedResidual: sign * (0.65 * bundle.over35Residual + 0.35 * clampNumber(bundle.totalGoalsResidual / 1.5, -1, 1)),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 1.0,
    };
  }

  if (code.startsWith('TOTAL_GOALS_O') || code.startsWith('FH_GOALS_O') || code === 'GOAL_BOUNDS_2_PLUS' || code === 'GOAL_BOUNDS_3_PLUS') {
    return {
      signedResidual: clampNumber(bundle.totalGoalsResidual / 1.5, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.85,
    };
  }

  if (code.startsWith('TOTAL_GOALS_U') || code.startsWith('FH_GOALS_U') || code === 'GOAL_BOUNDS_0_1' || code === 'GOAL_BOUNDS_0_2') {
    return {
      signedResidual: -clampNumber(bundle.totalGoalsResidual / 1.5, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.85,
    };
  }

  if (code.startsWith('TEAM_GOALS_HOME_O')) {
    return {
      signedResidual: clampNumber((bundle.avgHomeGoalsFor - 1.35) / 1.2, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.8,
    };
  }
  if (code.startsWith('TEAM_GOALS_HOME_U')) {
    return {
      signedResidual: -clampNumber((bundle.avgHomeGoalsFor - 1.35) / 1.2, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.8,
    };
  }
  if (code.startsWith('TEAM_GOALS_AWAY_O')) {
    return {
      signedResidual: clampNumber((bundle.avgAwayGoalsFor - 1.1) / 1.2, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.8,
    };
  }
  if (code.startsWith('TEAM_GOALS_AWAY_U')) {
    return {
      signedResidual: -clampNumber((bundle.avgAwayGoalsFor - 1.1) / 1.2, -1, 1),
      opposingWins: 0,
      opposingCount: 0,
      opposingTeamName: '',
      isResultSidePick: false,
      familyCount: bundle.meetingsCount,
      residualScale: 0.8,
    };
  }

  return {
    signedResidual: 0,
    opposingWins: 0,
    opposingCount: 0,
    opposingTeamName: '',
    isResultSidePick: false,
    familyCount: bundle.meetingsCount,
    residualScale: 0.5,
  };
}

/**
 * Computes the calibrated H2H adjustment for a specific market candidate using shrunk residuals,
 * fitted weight, probability shift cap, and Conflict Rule detection.
 */
export function computeH2HMarketAdjustment(params: {
  marketCode: string;
  baselineProb: number;
  bundle: H2HFeatureBundle;
  homeTeam: string;
  awayTeam: string;
  familyParams: H2HFamilyParams;
  promotedForLeagueMarket: boolean;
}): H2HMarketAdjustmentResult {
  const {
    marketCode,
    baselineProb,
    bundle,
    homeTeam,
    awayTeam,
    familyParams,
    promotedForLeagueMarket,
  } = params;

  const minMeetings = familyParams.minMeetings ?? DEFAULT_H2H_MIN_MEETINGS;
  const dir = resolveMarketDirectionAndResidual(marketCode, bundle, homeTeam, awayTeam);

  if (dir.familyCount < minMeetings) {
    return {
      baselineProb,
      adjustedProb: baselineProb,
      delta: 0,
      shrinkage: 0,
      weightApplied: 0,
      weightStrength: 'none',
      supportScore: 0,
      conflictDetected: false,
      effectLine: 'Not enough meetings to use H2H',
      sufficientHistory: false,
    };
  }

  // Scale effective sample size proportionally for markets like corners/cards if fewer meetings have stats
  const ratio = bundle.meetingsCount > 0 ? dir.familyCount / bundle.meetingsCount : 1;
  const effectiveN = Math.min(dir.familyCount, bundle.effectiveSampleSize * ratio);
  const kappa = Math.max(0.5, familyParams.kappa);
  const shrinkage = effectiveN / (effectiveN + kappa);
  const shrunkResidual = shrinkage * dir.signedResidual;

  // Conflict rule detection (even if league-market wasn't promoted globally, conflict detection can flag risk!)
  const strongRecordConflict =
    dir.isResultSidePick &&
    ((dir.opposingCount >= 5 && dir.opposingWins >= 4) ||
      (dir.opposingCount >= 4 && dir.opposingWins >= dir.opposingCount - 1 && shrunkResidual <= -0.14));

  const sustainedResidualConflict =
    dir.isResultSidePick &&
    dir.familyCount >= 4 &&
    shrunkResidual <= -0.18;

  const conflictDetected = strongRecordConflict || sustainedResidualConflict;

  // Support score in [-1, +1]
  const supportScore = clampNumber(
    shrunkResidual * 2.2 - (conflictDetected ? 0.35 : 0),
    -1,
    1
  );

  // Apply residual shift if (league, market) was promoted by held-out backtest AND weight > 0;
  // independently allow the Conflict Rule penalty to fire whenever H2H strongly contradicts a result pick.
  const applyResidualShift = promotedForLeagueMarket && familyParams.weight > 0;

  if (!applyResidualShift && !conflictDetected) {
    return {
      baselineProb,
      adjustedProb: baselineProb,
      delta: 0,
      shrinkage: Number(shrinkage.toFixed(3)),
      weightApplied: 0,
      weightStrength: 'none',
      supportScore: Number(supportScore.toFixed(3)),
      conflictDetected: false,
      effectLine: cleanDisplayText(
        `H2H weight on this pick: none, kept at ${(baselineProb * 100).toFixed(1)}%`
      ),
      sufficientHistory: true,
    };
  }

  let logitShift = applyResidualShift
    ? familyParams.weight * shrunkResidual * dir.residualScale
    : 0;
  if (conflictDetected) {
    // Conflict penalty nudges opposing favored side downward proportionally to the excess H2H loss streak
    const streakShare = dir.opposingCount > 0 ? dir.opposingWins / dir.opposingCount : 0.75;
    const conflictScale = Math.max(0.68, familyParams.conflictPenaltyScale ?? 0.68);
    const extraConflictShift =
      -conflictScale * Math.max(0.42, streakShare - 0.15) * Math.max(0.65, shrinkage + 0.25);
    logitShift = Math.min(logitShift, logitShift + extraConflictShift);
  }

  const baseLogit = logitProb(baselineProb);
  const rawCandidate = sigmoidLogit(baseLogit + logitShift);
  const maxShift = Math.max(0.02, familyParams.maxProbShift);
  const rawDelta = rawCandidate - baselineProb;
  const clampedDelta = clampNumber(rawDelta, -maxShift, maxShift);
  const adjustedProb = Number(clampNumber(baselineProb + clampedDelta, 0.02, 0.96).toFixed(4));
  const finalDelta = Number((adjustedProb - baselineProb).toFixed(4));

  const effectiveWeight = applyResidualShift
    ? familyParams.weight * shrinkage
    : Math.abs(logitShift);
  const weightStrength = classifyWeightStrength(
    Math.max(Math.abs(finalDelta) * 1.6, effectiveWeight * 0.25),
    conflictDetected
  );

  const fromPct = `${(baselineProb * 100).toFixed(1)}%`;
  const toPct = `${(adjustedProb * 100).toFixed(1)}%`;

  let conflictRiskLine: string | undefined;
  if (conflictDetected) {
    const noun = dir.opposingCount === 1 ? 'meeting' : 'meetings';
    if (finalDelta < -0.002) {
      conflictRiskLine = cleanDisplayText(
        `${dir.opposingTeamName} won ${dir.opposingWins} of the last ${dir.opposingCount} ${noun}; H2H lowers this pick to ${toPct}`
      );
    } else {
      conflictRiskLine = cleanDisplayText(
        `${dir.opposingTeamName} won ${dir.opposingWins} of the last ${dir.opposingCount} ${noun}; strong H2H caution`
      );
    }
  }

  const effectLine =
    Math.abs(finalDelta) >= 0.002
      ? cleanDisplayText(
          `H2H weight on this pick: ${weightStrength}, moved ${fromPct} to ${toPct}`
        )
      : cleanDisplayText(
          `H2H weight on this pick: ${weightStrength}, kept at ${toPct}`
        );

  return {
    baselineProb,
    adjustedProb,
    delta: finalDelta,
    shrinkage: Number(shrinkage.toFixed(3)),
    weightApplied: Number(effectiveWeight.toFixed(4)),
    weightStrength,
    supportScore: Number(supportScore.toFixed(3)),
    conflictDetected,
    conflictRiskLine,
    effectLine,
    sufficientHistory: true,
  };
}
