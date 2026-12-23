// CALIBRALL: Basketball Causal Calibration (Platt, Beta & Isotonic PAV) & Walk-Forward Backtest
// Strictly chronological out-of-sample evaluation with time-ordered folds. Zero look-ahead leakage.

import { BasketballLeague, BasketballMarketCategory } from './markets';
import { StoredBbGame } from './store';
import {
  createLeagueState,
  projectBasketballGame,
  updateLeagueStateWithGame,
  getDistributionForCategory,
  computeNormalOverUnder,
  normCdf,
} from './model';

export type BasketballExtendedMarket = BasketballMarketCategory;
export type BasketballCalibratorType = 'platt' | 'beta' | 'isotonic' | 'raw';

export const MIN_CALIBRATION_GAMES = 1000;

export interface PlattParams {
  a: number;
  b: number;
}

export interface BetaParams {
  a: number;
  b: number;
  c: number;
}

export interface IsotonicPoint {
  pRaw: number;
  pCal: number;
  count: number;
}

export interface CalibrationBinRow {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
}

export interface CalibratorCandidateScore {
  logLoss: number;
  brier: number;
  ece: number;
  sampleSize: number;
}

export interface FamilyBacktestReport<M extends BasketballExtendedMarket = BasketballMarketCategory> {
  league: BasketballLeague;
  marketCategory: M;
  sampleSize: number;
  rawBrier: number;
  calibratedBrier: number;
  baselineBrier: number;
  brierDiffVsBaseline: number; // negative = model better
  rawLogLoss: number;
  calibratedLogLoss: number;
  baselineLogLoss: number;
  logLossDiffVsBaseline: number; // negative = model better
  rawEce?: number;
  ece: number;
  hitRateAt60: number | null;
  sampleAt60: number;
  passedBaseline: boolean;
  calibratorType: BasketballCalibratorType;
  calibratorVersion?: string;
  platt: PlattParams;
  beta?: BetaParams;
  isotonicCurve: IsotonicPoint[];
  calibrationTable: CalibrationBinRow[];
  rawCalibrationTable?: CalibrationBinRow[];
  candidateScores?: Record<BasketballCalibratorType, CalibratorCandidateScore>;
  gateAction: 'ALLOW_TIERS' | 'SPECULATIVE_ONLY' | 'EXPERIMENTAL';
}

export interface LeagueWalkForwardSummary {
  league: BasketballLeague;
  totalGamesAnalyzed: number;
  evaluatedGames: number;
  abstainedNeedsHistoryGames: number;
  h1EvaluatedGames: number;
  calibratorVersion?: string;
  empiricalLeagueStats: {
    regTeamMean: number;
    homeAdv: number;
    regVarH: number;
    regVarA: number;
    regCovHA: number;
    otMeanTotal: number;
    h1Share: number;
    h1CovHA: number;
  };
  families: FamilyBacktestReport<BasketballMarketCategory>[];
  extendedFamilies?: FamilyBacktestReport<'moneyline' | 'spread'>[];
}

export interface CalibratedBasketballParamsFile {
  generatedAt: string;
  modelVersion: string;
  calibratorVersion?: string;
  selectionMetric?: string;
  minGamesPerLeague?: number;
  totalsOnly: boolean;
  leagues: Record<BasketballLeague, LeagueWalkForwardSummary>;
}

const ALL_CATEGORIES: BasketballMarketCategory[] = [
  'moneyline',
  'spread',
  'game_total',
  'home_total',
  'away_total',
  'h1_moneyline',
  'h1_spread',
  'h1_game_total',
  'h1_team_total',
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logit(p: number): number {
  const cp = clamp(p, 0.002, 0.998);
  return Math.log(cp / (1 - cp));
}

function sigmoid(z: number): number {
  if (z > 30) return 1 - 1e-12;
  if (z < -30) return 1e-12;
  return 1 / (1 + Math.exp(-z));
}

function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildCalibratorVersion(
  league: BasketballLeague | 'ALL',
  dateIso: string,
  signature: string
): string {
  const day = dateIso.slice(0, 10).replace(/-/g, '');
  return `bb_cal_v2_${league.toLowerCase()}_${day}_${fnv1aHex(signature)}`;
}

export function computeBrier(p: number, y: 0 | 1): number {
  const diff = p - y;
  return diff * diff;
}

export function computeLogLoss(p: number, y: 0 | 1): number {
  const cp = clamp(p, 0.001, 0.999);
  return -(y * Math.log(cp) + (1 - y) * Math.log(1 - cp));
}

/**
 * Fits L2-regularized Platt logistic scaling: P_cal = sigmoid(a * logit(p) + b)
 */
export function fitPlattCalibrator(pairs: Array<{ p: number; y: 0 | 1 }>): PlattParams {
  if (pairs.length < 40) {
    return { a: 1, b: 0 };
  }
  let a = 1.0;
  let b = 0.0;
  const reg = 0.05;

  for (let iter = 0; iter < 25; iter++) {
    let g0 = reg * (a - 1.0);
    let g1 = reg * b;
    let h00 = reg;
    let h01 = 0;
    let h11 = reg;

    for (let i = 0; i < pairs.length; i++) {
      const x = logit(pairs[i].p);
      const y = pairs[i].y;
      const q = sigmoid(a * x + b);
      const w = Math.max(1e-8, q * (1 - q));
      const diff = q - y;
      g0 += diff * x;
      g1 += diff;
      h00 += w * x * x;
      h01 += w * x;
      h11 += w;
    }

    const det = h00 * h11 - h01 * h01;
    if (Math.abs(det) < 1e-10) break;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (-h01 * g0 + h00 * g1) / det;
    a = clamp(a - da, 0.15, 3.5);
    b = clamp(b - db, -2.0, 2.0);
    if (Math.abs(da) < 1e-5 && Math.abs(db) < 1e-5) break;
  }

  return {
    a: Math.round(a * 10000) / 10000,
    b: Math.round(b * 10000) / 10000,
  };
}

export function applyPlattCalibrator(p: number, params: PlattParams): number {
  return clamp(sigmoid(params.a * logit(p) + params.b), 0.005, 0.995);
}

/**
 * Fits L2-regularized Beta calibration (Kull et al., 2017):
 *   P_cal = sigmoid(a * ln(p) - b * ln(1 - p) + c)
 * Reduces to identity when a = 1, b = 1, c = 0. Enforces a, b >= 0.05 for monotonicity.
 */
export function fitBetaCalibrator(pairs: Array<{ p: number; y: 0 | 1 }>): BetaParams {
  if (pairs.length < 60) {
    return { a: 1, b: 1, c: 0 };
  }

  let a = 1.0;
  let b = 1.0;
  let c = 0.0;
  const regAB = 0.1;
  const regC = 0.05;

  const solve3x3 = (H: number[][], g: number[]): [number, number, number] | null => {
    const m = [
      [H[0][0], H[0][1], H[0][2], g[0]],
      [H[1][0], H[1][1], H[1][2], g[1]],
      [H[2][0], H[2][1], H[2][2], g[2]],
    ];
    for (let col = 0; col < 3; col++) {
      let pivot = col;
      for (let r = col + 1; r < 3; r++) {
        if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
      }
      if (Math.abs(m[pivot][col]) < 1e-10) return null;
      if (pivot !== col) {
        const tmp = m[col];
        m[col] = m[pivot];
        m[pivot] = tmp;
      }
      const div = m[col][col];
      for (let j = col; j < 4; j++) m[col][j] /= div;
      for (let r = 0; r < 3; r++) {
        if (r === col) continue;
        const factor = m[r][col];
        for (let j = col; j < 4; j++) m[r][j] -= factor * m[col][j];
      }
    }
    return [m[0][3], m[1][3], m[2][3]];
  };

  for (let iter = 0; iter < 30; iter++) {
    let g0 = regAB * (a - 1.0);
    let g1 = regAB * (b - 1.0);
    let g2 = regC * c;
    const H = [
      [regAB, 0, 0],
      [0, regAB, 0],
      [0, 0, regC],
    ];

    for (let i = 0; i < pairs.length; i++) {
      const cp = clamp(pairs[i].p, 0.002, 0.998);
      const x0 = Math.log(cp);
      const x1 = -Math.log(1 - cp);
      const y = pairs[i].y;
      const q = sigmoid(a * x0 + b * x1 + c);
      const w = Math.max(1e-8, q * (1 - q));
      const diff = q - y;

      g0 += diff * x0;
      g1 += diff * x1;
      g2 += diff;

      H[0][0] += w * x0 * x0;
      H[0][1] += w * x0 * x1;
      H[0][2] += w * x0;
      H[1][1] += w * x1 * x1;
      H[1][2] += w * x1;
      H[2][2] += w;
    }
    H[1][0] = H[0][1];
    H[2][0] = H[0][2];
    H[2][1] = H[1][2];

    const step = solve3x3(H, [g0, g1, g2]);
    if (!step) break;

    const nextA = clamp(a - step[0], 0.05, 4.0);
    const nextB = clamp(b - step[1], 0.05, 4.0);
    const nextC = clamp(c - step[2], -2.0, 2.0);
    const maxDelta = Math.max(Math.abs(nextA - a), Math.abs(nextB - b), Math.abs(nextC - c));
    a = nextA;
    b = nextB;
    c = nextC;
    if (maxDelta < 1e-5) break;
  }

  return {
    a: Math.round(a * 10000) / 10000,
    b: Math.round(b * 10000) / 10000,
    c: Math.round(c * 10000) / 10000,
  };
}

export function applyBetaCalibrator(p: number, params: BetaParams): number {
  const cp = clamp(p, 0.002, 0.998);
  const z = params.a * Math.log(cp) - params.b * Math.log(1 - cp) + params.c;
  return clamp(sigmoid(z), 0.005, 0.995);
}

/**
 * Fits causal Pool-Adjacent-Violators (PAV) Isotonic Regression over 2.5%-wide histogram bins.
 */
export function fitIsotonicCalibrator(pairs: Array<{ p: number; y: 0 | 1 }>): IsotonicPoint[] {
  if (pairs.length < 80) {
    return [
      { pRaw: 0.05, pCal: 0.05, count: 0 },
      { pRaw: 0.5, pCal: 0.5, count: 0 },
      { pRaw: 0.95, pCal: 0.95, count: 0 },
    ];
  }

  const numBins = 40;
  const binCounts = new Array<number>(numBins).fill(0);
  const binY = new Array<number>(numBins).fill(0);
  const binX = new Array<number>(numBins).fill(0);

  for (const row of pairs) {
    const p = clamp(row.p, 0.001, 0.999);
    const idx = Math.min(numBins - 1, Math.max(0, Math.floor(p * numBins)));
    binCounts[idx] += 1;
    binY[idx] += row.y;
    binX[idx] += p;
  }

  // Build non-empty PAV blocks with small Bayesian Laplace smoothing toward bin center
  const blocks: Array<{ xSum: number; ySum: number; w: number }> = [];
  for (let i = 0; i < numBins; i++) {
    if (binCounts[i] === 0) continue;
    const center = (i + 0.5) / numBins;
    const priorW = 2.0;
    blocks.push({
      xSum: binX[i] + priorW * center,
      ySum: binY[i] + priorW * center,
      w: binCounts[i] + priorW,
    });

    while (blocks.length >= 2) {
      const last = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (prev.ySum / prev.w > last.ySum / last.w) {
        prev.xSum += last.xSum;
        prev.ySum += last.ySum;
        prev.w += last.w;
        blocks.pop();
      } else {
        break;
      }
    }
  }

  return blocks.map((b) => ({
    pRaw: Math.round((b.xSum / b.w) * 10000) / 10000,
    pCal: Math.round(clamp(b.ySum / b.w, 0.01, 0.99) * 10000) / 10000,
    count: Math.max(0, Math.round(b.w - 2)),
  }));
}

export function applyIsotonicCalibrator(p: number, curve: IsotonicPoint[]): number {
  const cp = clamp(p, 0.005, 0.995);
  if (!curve || curve.length === 0) return cp;
  if (curve.length === 1) return clamp(curve[0].pCal, 0.01, 0.99);
  if (cp <= curve[0].pRaw) return clamp(curve[0].pCal, 0.01, 0.99);
  const last = curve[curve.length - 1];
  if (cp >= last.pRaw) return clamp(last.pCal, 0.01, 0.99);

  for (let i = 1; i < curve.length; i++) {
    if (cp <= curve[i].pRaw) {
      const left = curve[i - 1];
      const right = curve[i];
      const span = Math.max(1e-6, right.pRaw - left.pRaw);
      const t = (cp - left.pRaw) / span;
      return clamp(left.pCal + t * (right.pCal - left.pCal), 0.01, 0.99);
    }
  }
  return clamp(last.pCal, 0.01, 0.99);
}

export function applyCalibratorByType(
  p: number,
  calibratorType: BasketballCalibratorType,
  params: { platt: PlattParams; beta?: BetaParams; isotonicCurve: IsotonicPoint[] }
): number {
  if (calibratorType === 'platt') {
    return applyPlattCalibrator(p, params.platt);
  }
  if (calibratorType === 'beta' && params.beta) {
    return applyBetaCalibrator(p, params.beta);
  }
  if (calibratorType === 'isotonic' && params.isotonicCurve.length >= 2) {
    return applyIsotonicCalibrator(p, params.isotonicCurve);
  }
  return clamp(p, 0.005, 0.995);
}

export function buildCalibrationBuckets(
  samples: Array<{ prob: number; y: 0 | 1 }>
): { buckets: CalibrationBinRow[]; ece: number } {
  const bins: Array<{ pSum: number; ySum: number; n: number; low: number; high: number }> = [];
  for (let b = 0; b < 10; b++) {
    bins.push({ pSum: 0, ySum: 0, n: 0, low: b * 0.1, high: (b + 1) * 0.1 });
  }

  for (const s of samples) {
    const p = clamp(s.prob, 0.001, 0.999);
    const idx = Math.min(9, Math.max(0, Math.floor(p * 10)));
    bins[idx].pSum += p;
    bins[idx].ySum += s.y;
    bins[idx].n += 1;
  }

  let ece = 0;
  const total = Math.max(1, samples.length);
  const rows: CalibrationBinRow[] = [];

  for (const bin of bins) {
    const center = Math.round(((bin.low + bin.high) * 0.5) * 100) / 100;
    const pMean = bin.n > 0 ? bin.pSum / bin.n : center;
    const obsFreq = bin.n > 0 ? bin.ySum / bin.n : center;
    if (bin.n > 0) {
      ece += (bin.n / total) * Math.abs(pMean - obsFreq);
    }
    rows.push({
      binRange: `${bin.low.toFixed(1)} to ${bin.high.toFixed(1)}`,
      binCenter: center,
      predictedProbMean: Math.round(pMean * 10000) / 10000,
      observedFrequency: Math.round(obsFreq * 10000) / 10000,
      sampleCount: bin.n,
    });
  }

  return { buckets: rows, ece: Math.round(ece * 10000) / 10000 };
}

export interface TimeOrderedFoldEvaluation {
  chosenType: BasketballCalibratorType;
  candidateScores: Record<BasketballCalibratorType, CalibratorCandidateScore>;
  oofSamples: Record<BasketballCalibratorType, Array<{ prob: number; y: 0 | 1 }>>;
  finalPlatt: PlattParams;
  finalBeta: BetaParams;
  finalIsotonic: IsotonicPoint[];
}

/**
 * Evaluates raw, Platt, Beta, and Isotonic calibrators using strictly expanding
 * time-ordered chronological folds (calibrators never see any game they are scored on).
 * Selects the winner strictly by out-of-sample log loss (ties broken by Brier, then ECE).
 */
export function evaluateCalibratorsTimeOrdered(
  pairsChrono: Array<{ p: number; y: 0 | 1 }>,
  options?: { minTrain?: number; numFolds?: number }
): TimeOrderedFoldEvaluation {
  const n = pairsChrono.length;
  const minTrain = options?.minTrain ?? 200;
  const numFolds = options?.numFolds ?? 5;

  const emptyScores = (): Record<BasketballCalibratorType, CalibratorCandidateScore> => ({
    raw: { logLoss: 0.6931, brier: 0.25, ece: 0, sampleSize: 0 },
    platt: { logLoss: 0.6931, brier: 0.25, ece: 0, sampleSize: 0 },
    beta: { logLoss: 0.6931, brier: 0.25, ece: 0, sampleSize: 0 },
    isotonic: { logLoss: 0.6931, brier: 0.25, ece: 0, sampleSize: 0 },
  });

  const oofSamples: Record<BasketballCalibratorType, Array<{ prob: number; y: 0 | 1 }>> = {
    raw: [],
    platt: [],
    beta: [],
    isotonic: [],
  };

  if (n < Math.max(120, minTrain + 40)) {
    return {
      chosenType: 'raw',
      candidateScores: emptyScores(),
      oofSamples,
      finalPlatt: fitPlattCalibrator(pairsChrono),
      finalBeta: fitBetaCalibrator(pairsChrono),
      finalIsotonic: fitIsotonicCalibrator(pairsChrono),
    };
  }

  const warmupEnd = Math.min(Math.floor(n * 0.5), Math.max(minTrain, Math.floor(n * 0.2)));
  const remaining = n - warmupEnd;
  const folds = Math.max(2, Math.min(numFolds, Math.floor(remaining / 50)));
  const foldSize = Math.floor(remaining / folds);

  for (let f = 0; f < folds; f++) {
    const trainEnd = warmupEnd + f * foldSize;
    const testEnd = f === folds - 1 ? n : Math.min(n, trainEnd + foldSize);
    if (testEnd <= trainEnd) continue;

    const train = pairsChrono.slice(0, trainEnd);
    const test = pairsChrono.slice(trainEnd, testEnd);

    const platt = fitPlattCalibrator(train);
    const beta = fitBetaCalibrator(train);
    const iso = fitIsotonicCalibrator(train);

    for (const row of test) {
      oofSamples.raw.push({ prob: clamp(row.p, 0.005, 0.995), y: row.y });
      oofSamples.platt.push({ prob: applyPlattCalibrator(row.p, platt), y: row.y });
      oofSamples.beta.push({ prob: applyBetaCalibrator(row.p, beta), y: row.y });
      oofSamples.isotonic.push({ prob: applyIsotonicCalibrator(row.p, iso), y: row.y });
    }
  }

  const types: BasketballCalibratorType[] = ['raw', 'platt', 'beta', 'isotonic'];
  const candidateScores = emptyScores();

  for (const t of types) {
    const arr = oofSamples[t];
    const m = arr.length;
    if (m === 0) continue;
    let ll = 0;
    let br = 0;
    for (const s of arr) {
      ll += computeLogLoss(s.prob, s.y);
      br += computeBrier(s.prob, s.y);
    }
    const { ece } = buildCalibrationBuckets(arr);
    candidateScores[t] = {
      logLoss: Math.round((ll / m) * 10000) / 10000,
      brier: Math.round((br / m) * 10000) / 10000,
      ece,
      sampleSize: m,
    };
  }

  // Strictly pick by out-of-sample log loss (tie-break by Brier, then ECE)
  const ranked = [...types].sort((a, b) => {
    const sa = candidateScores[a];
    const sb = candidateScores[b];
    if (Math.abs(sa.logLoss - sb.logLoss) > 1e-6) return sa.logLoss - sb.logLoss;
    if (Math.abs(sa.brier - sb.brier) > 1e-6) return sa.brier - sb.brier;
    return sa.ece - sb.ece;
  });

  return {
    chosenType: ranked[0],
    candidateScores,
    oofSamples,
    finalPlatt: fitPlattCalibrator(pairsChrono),
    finalBeta: fitBetaCalibrator(pairsChrono),
    finalIsotonic: fitIsotonicCalibrator(pairsChrono),
  };
}

interface NaiveStatsTracker {
  mean: number;
  m2: number;
  n: number;
}

function createNaiveTracker(defaultMean: number, defaultStd: number): NaiveStatsTracker {
  return {
    mean: defaultMean,
    m2: defaultStd * defaultStd * 20,
    n: 20,
  };
}

function getNaiveMeanStd(t: NaiveStatsTracker): { mean: number; std: number } {
  return {
    mean: t.mean,
    std: Math.sqrt(Math.max(9, t.m2 / Math.max(1, t.n - 1))),
  };
}

function updateNaiveTracker(t: NaiveStatsTracker, val: number) {
  t.n += 1;
  const alpha = 1 / Math.min(400, t.n);
  const delta = val - t.mean;
  t.mean += alpha * delta;
  const oldVar = t.m2 / Math.max(1, t.n - 1);
  const newVar = (1 - alpha) * oldVar + alpha * delta * (val - t.mean);
  t.m2 = newVar * Math.max(1, t.n - 1);
}

function summarizeMarketObservations<M extends BasketballExtendedMarket>(params: {
  league: BasketballLeague;
  market: M;
  obs: Array<{ rawProb: number; naiveProb: number; y: 0 | 1 }>;
  generatedAt: string;
}): FamilyBacktestReport<M> {
  const { league, market, obs, generatedAt } = params;
  const n = obs.length;
  if (n === 0) {
    return {
      league,
      marketCategory: market,
      sampleSize: 0,
      rawBrier: 0.25,
      calibratedBrier: 0.25,
      baselineBrier: 0.25,
      brierDiffVsBaseline: 0,
      rawLogLoss: 0.6931,
      calibratedLogLoss: 0.6931,
      baselineLogLoss: 0.6931,
      logLossDiffVsBaseline: 0,
      rawEce: 0,
      ece: 0,
      hitRateAt60: null,
      sampleAt60: 0,
      passedBaseline: false,
      calibratorType: 'raw',
      calibratorVersion: buildCalibratorVersion(league, generatedAt, `${market}:empty`),
      platt: { a: 1, b: 0 },
      beta: { a: 1, b: 1, c: 0 },
      isotonicCurve: [],
      calibrationTable: [],
      gateAction: 'EXPERIMENTAL',
    };
  }

  const pairs = obs.map((r) => ({ p: r.rawProb, y: r.y }));
  const foldEval = evaluateCalibratorsTimeOrdered(pairs, { minTrain: 200, numFolds: 6 });
  const chosenType = foldEval.chosenType;
  const chosenOof = foldEval.oofSamples[chosenType];
  const rawOof = foldEval.oofSamples.raw;

  // Compute baseline metrics on the exact same held-out fold slice (last chosenOof.length samples)
  const oofOffset = obs.length - chosenOof.length;
  const baseSlice = oofOffset >= 0 && chosenOof.length > 0 ? obs.slice(oofOffset) : obs;

  let baseBrierSum = 0;
  let baseLlSum = 0;
  for (const r of baseSlice) {
    baseBrierSum += computeBrier(r.naiveProb, r.y);
    baseLlSum += computeLogLoss(r.naiveProb, r.y);
  }
  const baseBrier = baseBrierSum / Math.max(1, baseSlice.length);
  const baseLl = baseLlSum / Math.max(1, baseSlice.length);

  const chosenScore = foldEval.candidateScores[chosenType];
  const rawScore = foldEval.candidateScores.raw;

  const evalProbs =
    chosenOof.length > 0
      ? chosenOof
      : obs.map((r) => ({
          prob: applyCalibratorByType(r.rawProb, chosenType, {
            platt: foldEval.finalPlatt,
            beta: foldEval.finalBeta,
            isotonicCurve: foldEval.finalIsotonic,
          }),
          y: r.y,
        }));

  const rawEvalProbs =
    rawOof.length > 0 ? rawOof : obs.map((r) => ({ prob: r.rawProb, y: r.y }));

  let winsAt60 = 0;
  let nAt60 = 0;
  for (const s of evalProbs) {
    const pSide = Math.max(s.prob, 1 - s.prob);
    if (pSide >= 0.6) {
      nAt60 += 1;
      const pickedYes = s.prob >= 0.5;
      if ((pickedYes && s.y === 1) || (!pickedYes && s.y === 0)) {
        winsAt60 += 1;
      }
    }
  }

  const { buckets, ece } = buildCalibrationBuckets(evalProbs);
  const { buckets: rawBuckets, ece: rawEce } = buildCalibrationBuckets(rawEvalProbs);
  const passedBaseline =
    evalProbs.length >= 100 &&
    chosenScore.brier < baseBrier &&
    chosenScore.logLoss < baseLl &&
    ece <= 0.05 &&
    ece <= rawEce + 0.005;

  const versionSig = JSON.stringify({
    market,
    chosenType,
    n,
    platt: foldEval.finalPlatt,
    beta: foldEval.finalBeta,
    isoLen: foldEval.finalIsotonic.length,
  });

  return {
    league,
    marketCategory: market,
    sampleSize: n,
    rawBrier: rawScore.brier,
    calibratedBrier: chosenScore.brier,
    baselineBrier: Math.round(baseBrier * 10000) / 10000,
    brierDiffVsBaseline: Math.round((chosenScore.brier - baseBrier) * 10000) / 10000,
    rawLogLoss: rawScore.logLoss,
    calibratedLogLoss: chosenScore.logLoss,
    baselineLogLoss: Math.round(baseLl * 10000) / 10000,
    logLossDiffVsBaseline: Math.round((chosenScore.logLoss - baseLl) * 10000) / 10000,
    rawEce,
    ece,
    hitRateAt60: nAt60 > 0 ? Math.round((winsAt60 / nAt60) * 10000) / 10000 : null,
    sampleAt60: nAt60,
    passedBaseline,
    calibratorType: chosenType,
    calibratorVersion: buildCalibratorVersion(league, generatedAt, versionSig),
    platt: foldEval.finalPlatt,
    beta: foldEval.finalBeta,
    isotonicCurve: foldEval.finalIsotonic,
    calibrationTable: buckets,
    rawCalibrationTable: rawBuckets,
    candidateScores: foldEval.candidateScores,
    gateAction: passedBaseline ? 'ALLOW_TIERS' : 'EXPERIMENTAL',
  };
}

/**
 * Runs a strictly causal walk-forward backtest for one league across all 5 authorized totals/1H
 * market families plus extended moneyline and spread families.
 * Calibrators are chosen by out-of-sample log loss across expanding time-ordered folds.
 */
export function runLeagueWalkForwardBacktest(
  league: BasketballLeague,
  finishedGamesChrono: StoredBbGame[],
  options?: { generatedAt?: string }
): LeagueWalkForwardSummary {
  const generatedAt = options?.generatedAt || new Date().toISOString();
  const games = [...finishedGamesChrono]
    .filter((g) => g.league === league && g.status === 'FINISHED' && g.home_pts !== null && g.away_pts !== null)
    .sort(
      (a, b) =>
        a.game_date.localeCompare(b.game_date) ||
        (a.kickoff_utc || '').localeCompare(b.kickoff_utc || '') ||
        a.id.localeCompare(b.id)
    );

  const state = createLeagueState(league);

  const defaultTeamMean = league === 'NBA' ? 113 : league === 'EUROLEAGUE' ? 81 : 72;
  const defaultTeamStd = league === 'NBA' ? 12.5 : league === 'EUROLEAGUE' ? 11.0 : 11.2;
  const defaultHomeMargin = league === 'NBA' ? 2.4 : league === 'EUROLEAGUE' ? 3.2 : 3.4;

  const naiveTrackers: Record<
    'game_total' | 'home_total' | 'away_total' | 'h1_game_total' | 'h1_team_total',
    NaiveStatsTracker
  > = {
    game_total: createNaiveTracker(defaultTeamMean * 2, defaultTeamStd * 1.55),
    home_total: createNaiveTracker(defaultTeamMean + defaultHomeMargin * 0.5, defaultTeamStd),
    away_total: createNaiveTracker(defaultTeamMean - defaultHomeMargin * 0.5, defaultTeamStd),
    h1_game_total: createNaiveTracker(defaultTeamMean, defaultTeamStd * 1.05),
    h1_team_total: createNaiveTracker(defaultTeamMean * 0.5, defaultTeamStd * 0.72),
  };
  const naiveNonNeutralMargin = createNaiveTracker(defaultHomeMargin, 12.5);
  const naiveH1NonNeutralMargin = createNaiveTracker(defaultHomeMargin * 0.48, 8.8);
  let priorNonNeutralGames = 0;
  let priorHomeWins = 0;
  let priorH1NonNeutralGames = 0;
  let priorH1HomeWins = 0;

  interface EvalObs {
    rawProb: number;
    naiveProb: number;
    y: 0 | 1;
  }

  const obsByMarket: Record<BasketballMarketCategory, EvalObs[]> = {
    moneyline: [],
    spread: [],
    game_total: [],
    home_total: [],
    away_total: [],
    h1_moneyline: [],
    h1_spread: [],
    h1_game_total: [],
    h1_team_total: [],
  };

  let evaluatedGames = 0;
  let abstainedNeedsHistoryGames = 0;
  let h1EvaluatedGames = 0;

  for (const game of games) {
    const homePts = Number(game.home_pts);
    const awayPts = Number(game.away_pts);
    const hasH1 = game.h1_home !== null && game.h1_away !== null;
    const h1Home = hasH1 ? Number(game.h1_home) : null;
    const h1Away = hasH1 ? Number(game.h1_away) : null;

    // 1. Project purely from PRIOR state
    const proj = projectBasketballGame(state, game);

    if (proj.needsHistory) {
      abstainedNeedsHistoryGames += 1;
    } else {
      evaluatedGames += 1;
      if (hasH1 && !proj.needsH1History) {
        h1EvaluatedGames += 1;
      }

      const evalTotalEntry = (
        cat: 'game_total' | 'home_total' | 'away_total' | 'h1_game_total' | 'h1_team_total',
        side: 'game' | 'home' | 'away',
        actualValue: number
      ) => {
        const dist = getDistributionForCategory(proj, cat, side);
        if (dist.abstained) return;

        const naive = getNaiveMeanStd(naiveTrackers[cat]);
        const testLine = Math.round(naive.mean - 0.5) + 0.5;
        const y: 0 | 1 = actualValue > testLine ? 1 : 0;

        const modelOu = computeNormalOverUnder(dist.mean, dist.std, testLine);
        const naiveProb = clamp(1 - normCdf((testLine - naive.mean) / naive.std), 0.001, 0.999);
        obsByMarket[cat].push({ rawProb: modelOu.pOver, naiveProb, y });
      };

      evalTotalEntry('game_total', 'game', homePts + awayPts);
      evalTotalEntry('home_total', 'home', homePts);
      evalTotalEntry('away_total', 'away', awayPts);

      // Full-game moneyline & spread from joint margin distribution
      const marginDist = getDistributionForCategory(proj, 'moneyline', 'game');
      const priorHaStats = getNaiveMeanStd(naiveNonNeutralMargin);
      const naiveMarginMean = game.neutral ? 0 : priorHaStats.mean;
      const naiveWinProb = game.neutral
        ? 0.5
        : priorNonNeutralGames >= 20
        ? clamp(priorHomeWins / priorNonNeutralGames, 0.01, 0.99)
        : 0.62;

      if (homePts !== awayPts) {
        obsByMarket.moneyline.push({
          rawProb: clamp(normCdf(marginDist.mean / marginDist.std), 0.001, 0.999),
          naiveProb: naiveWinProb,
          y: homePts > awayPts ? 1 : 0,
        });
      }

      // Causal half-point spread benchmark centered on prior home-advantage margin
      const spreadThreshold = Math.round(naiveMarginMean - 0.5) + 0.5;
      const actualMargin = homePts - awayPts;
      obsByMarket.spread.push({
        rawProb: clamp(normCdf((marginDist.mean - spreadThreshold) / marginDist.std), 0.001, 0.999),
        naiveProb: clamp(normCdf((naiveMarginMean - spreadThreshold) / priorHaStats.std), 0.001, 0.999),
        y: actualMargin > spreadThreshold ? 1 : 0,
      });

      // 1st-half markets ONLY where real half scores exist
      if (hasH1 && h1Home !== null && h1Away !== null && !proj.needsH1History) {
        evalTotalEntry('h1_game_total', 'game', h1Home + h1Away);
        evalTotalEntry('h1_team_total', 'home', h1Home);
        evalTotalEntry('h1_team_total', 'away', h1Away);

        const h1MarginDist = getDistributionForCategory(proj, 'h1_moneyline', 'game');
        const priorH1Ha = getNaiveMeanStd(naiveH1NonNeutralMargin);
        const naiveH1MarginMean = game.neutral ? 0 : priorH1Ha.mean;
        const naiveH1WinProb = game.neutral
          ? 0.5
          : priorH1NonNeutralGames >= 20
          ? clamp(priorH1HomeWins / priorH1NonNeutralGames, 0.01, 0.99)
          : 0.57;

        if (h1Home !== h1Away) {
          obsByMarket.h1_moneyline.push({
            rawProb: clamp(normCdf(h1MarginDist.mean / h1MarginDist.std), 0.001, 0.999),
            naiveProb: naiveH1WinProb,
            y: h1Home > h1Away ? 1 : 0,
          });
        }

        const h1SpreadThreshold = Math.round(naiveH1MarginMean - 0.5) + 0.5;
        const actualH1Margin = h1Home - h1Away;
        obsByMarket.h1_spread.push({
          rawProb: clamp(normCdf((h1MarginDist.mean - h1SpreadThreshold) / h1MarginDist.std), 0.001, 0.999),
          naiveProb: clamp(normCdf((naiveH1MarginMean - h1SpreadThreshold) / priorH1Ha.std), 0.001, 0.999),
          y: actualH1Margin > h1SpreadThreshold ? 1 : 0,
        });
      }
    }

    // 2. Strictly AFTER prediction, update naive baselines & model state with true outcome
    updateNaiveTracker(naiveTrackers.game_total, homePts + awayPts);
    updateNaiveTracker(naiveTrackers.home_total, homePts);
    updateNaiveTracker(naiveTrackers.away_total, awayPts);
    if (!game.neutral && homePts !== awayPts) {
      priorNonNeutralGames += 1;
      if (homePts > awayPts) priorHomeWins += 1;
      updateNaiveTracker(naiveNonNeutralMargin, homePts - awayPts);
    }
    if (hasH1 && h1Home !== null && h1Away !== null) {
      updateNaiveTracker(naiveTrackers.h1_game_total, h1Home + h1Away);
      updateNaiveTracker(naiveTrackers.h1_team_total, h1Home);
      updateNaiveTracker(naiveTrackers.h1_team_total, h1Away);
      if (!game.neutral && h1Home !== h1Away) {
        priorH1NonNeutralGames += 1;
        if (h1Home > h1Away) priorH1HomeWins += 1;
        updateNaiveTracker(naiveH1NonNeutralMargin, h1Home - h1Away);
      }
    }

    updateLeagueStateWithGame(state, game, proj);
  }

  const families = ALL_CATEGORIES.map((cat) =>
    summarizeMarketObservations({
      league,
      market: cat,
      obs: obsByMarket[cat],
      generatedAt,
    })
  );

  const otMeanTotal =
    state.otGamesCount > 0 ? Math.round((state.otTotalPtsSum / state.otGamesCount) * 100) / 100 : 1.2;

  const leagueVersion = buildCalibratorVersion(
    league,
    generatedAt,
    families.map((f) => `${f.marketCategory}:${f.calibratorVersion}`).join('|')
  );

  return {
    league,
    totalGamesAnalyzed: games.length,
    evaluatedGames,
    abstainedNeedsHistoryGames,
    h1EvaluatedGames,
    calibratorVersion: leagueVersion,
    empiricalLeagueStats: {
      regTeamMean: Math.round(state.ewmaRegTeamMean * 100) / 100,
      homeAdv: Math.round(state.ewmaHomeAdv * 100) / 100,
      regVarH: Math.round(state.ewmaRegVarH * 100) / 100,
      regVarA: Math.round(state.ewmaRegVarA * 100) / 100,
      regCovHA: Math.round(state.ewmaRegCovHA * 100) / 100,
      otMeanTotal,
      h1Share: Math.round(state.ewmaH1Share * 10000) / 10000,
      h1CovHA: Math.round(state.ewmaH1CovHA * 100) / 100,
    },
    families,
  };
}
