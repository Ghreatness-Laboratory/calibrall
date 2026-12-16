import { getCanonicalLeagueKey, resolveLeagueGoalMeans } from './calibratedParams';

export const TOTAL_SHOTS_LINES = [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5, 30.5] as const;
export const TEAM_SHOTS_LINES = [7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5] as const;
export const TOTAL_SOT_LINES = [6.5, 7.5, 8.5, 9.5, 10.5, 11.5] as const;
export const TEAM_SOT_LINES = [2.5, 3.5, 4.5, 5.5, 6.5] as const;

export const SHOTS_COVERAGE_THRESHOLD = 0.85;

export const SHOTS_PLAIN_ENGLISH = 'Counts all shots by the team, including blocked ones';
export const SOT_PLAIN_ENGLISH = 'shots that hit the target or were saved, not blocked';

export type ShotsMarketFamilyKey = 'total_shots' | 'team_shots' | 'total_sot' | 'team_sot';

export const SHOTS_MARKET_FAMILIES: ShotsMarketFamilyKey[] = [
  'total_shots',
  'team_shots',
  'total_sot',
  'team_sot',
];

export interface ShotsPlattParams {
  a: number;
  b: number;
}

export interface ShotsLeagueStats {
  matches: number;
  avgHomeShots: number;
  avgAwayShots: number;
  avgHomeSot: number;
  avgAwaySot: number;
  avgHomeConv: number;
  avgAwayConv: number;
  alphaHomeShots: number;
  alphaAwayShots: number;
  alphaHomeSot: number;
  alphaAwaySot: number;
  shotsCorr: number;
  sotCorr: number;
}

export interface ShotsReliabilityBand {
  band: string;
  n: number;
  meanPredicted: number;
  actualRate: number;
  gap: number;
}

export interface ShotsWalkForwardFamilyReport {
  family: ShotsMarketFamilyKey;
  nMatches: number;
  nSamples: number;
  modelBrier: number;
  baselineBrier: number;
  brierGain: number;
  brierGainCi95: [number, number];
  bss: number;
  bssCi95: [number, number];
  modelLogLoss: number;
  baselineLogLoss: number;
  logLossGain: number;
  logLossGainCi95: [number, number];
  platt: ShotsPlattParams;
  reliabilityByBand: ShotsReliabilityBand[];
}

export interface ShotsLeagueSeasonCoverage {
  season: string;
  settledMatches: number;
  shotsRecorded: number;
  sotRecorded: number;
  bothRecorded: number;
  shotsShare: number;
  sotShare: number;
  bothShare: number;
}

export interface ShotsLeagueCoverage {
  league: string;
  seasons: ShotsLeagueSeasonCoverage[];
  last3Seasons: string[];
  last3Settled: number;
  last3BothRecorded: number;
  last3ShotsShare: number;
  last3SotShare: number;
  last3BothShare: number;
  enabled: boolean;
}

export interface ShotsArtifactData {
  generatedAt: string;
  coverageThreshold: number;
  enabledLeagues: string[];
  disabledLeagues: string[];
  coverageByLeague: Record<string, ShotsLeagueCoverage>;
  sotMethodComparison: {
    winner: 'direct' | 'conversion';
    fitLogLossDirect: number;
    fitLogLossConversion: number;
    oosLogLossDirectTotalSot: number;
    oosLogLossConversionTotalSot: number;
  };
  modelParams: {
    decayLambda: number;
    kShots: number;
    kSot: number;
    kConv: number;
    xgCovariateGammaShots: number;
    xgCovariateGammaSot: number;
    globalAlphaHomeShots: number;
    globalAlphaAwayShots: number;
    globalAlphaHomeSot: number;
    globalAlphaAwaySot: number;
    globalShotsCorr: number;
    globalSotCorr: number;
  };
  plattParams: Record<ShotsMarketFamilyKey, ShotsPlattParams>;
  lines: Record<ShotsMarketFamilyKey, number[]>;
  leagueStats: Record<string, ShotsLeagueStats>;
  walkForwardWindow: {
    totalMatches: number;
    fitMatches: number;
    oosMatches: number;
    oosStartDate: string | null;
    oosEndDate: string | null;
  };
  walkForwardByFamily: Record<ShotsMarketFamilyKey, ShotsWalkForwardFamilyReport>;
}

const DEFAULT_SHOTS_ARTIFACT: ShotsArtifactData = {
  generatedAt: '2026-01-01T00:00:00.000Z',
  coverageThreshold: 0.85,
  enabledLeagues: [],
  disabledLeagues: ['PL', 'PD', 'BL1', 'SA', 'FL1', 'ELC', 'CL', 'BSA'],
  coverageByLeague: {},
  sotMethodComparison: {
    winner: 'direct',
    fitLogLossDirect: 0.65,
    fitLogLossConversion: 0.66,
    oosLogLossDirectTotalSot: 0.655,
    oosLogLossConversionTotalSot: 0.665,
  },
  modelParams: {
    decayLambda: 0.006,
    kShots: 14,
    kSot: 14,
    kConv: 14,
    xgCovariateGammaShots: 0.15,
    xgCovariateGammaSot: 0.2,
    globalAlphaHomeShots: 0.08,
    globalAlphaAwayShots: 0.09,
    globalAlphaHomeSot: 0.1,
    globalAlphaAwaySot: 0.11,
    globalShotsCorr: 0.04,
    globalSotCorr: 0.05,
  },
  plattParams: {
    total_shots: { a: 1.0, b: 0.0 },
    team_shots: { a: 1.0, b: 0.0 },
    total_sot: { a: 1.0, b: 0.0 },
    team_sot: { a: 1.0, b: 0.0 },
  },
  lines: {
    total_shots: [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5, 30.5],
    team_shots: [7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5],
    total_sot: [6.5, 7.5, 8.5, 9.5, 10.5, 11.5],
    team_sot: [2.5, 3.5, 4.5, 5.5, 6.5],
  },
  leagueStats: {},
  walkForwardWindow: {
    totalMatches: 0,
    fitMatches: 0,
    oosMatches: 0,
    oosStartDate: null,
    oosEndDate: null,
  },
  walkForwardByFamily: {
    total_shots: {
      family: 'total_shots',
      nMatches: 0,
      nSamples: 0,
      modelBrier: 0.25,
      baselineBrier: 0.25,
      brierGain: 0,
      brierGainCi95: [0, 0],
      bss: 0,
      bssCi95: [0, 0],
      modelLogLoss: 0.693,
      baselineLogLoss: 0.693,
      logLossGain: 0,
      logLossGainCi95: [0, 0],
      platt: { a: 1.0, b: 0.0 },
      reliabilityByBand: [],
    },
    team_shots: {
      family: 'team_shots',
      nMatches: 0,
      nSamples: 0,
      modelBrier: 0.25,
      baselineBrier: 0.25,
      brierGain: 0,
      brierGainCi95: [0, 0],
      bss: 0,
      bssCi95: [0, 0],
      modelLogLoss: 0.693,
      baselineLogLoss: 0.693,
      logLossGain: 0,
      logLossGainCi95: [0, 0],
      platt: { a: 1.0, b: 0.0 },
      reliabilityByBand: [],
    },
    total_sot: {
      family: 'total_sot',
      nMatches: 0,
      nSamples: 0,
      modelBrier: 0.25,
      baselineBrier: 0.25,
      brierGain: 0,
      brierGainCi95: [0, 0],
      bss: 0,
      bssCi95: [0, 0],
      modelLogLoss: 0.693,
      baselineLogLoss: 0.693,
      logLossGain: 0,
      logLossGainCi95: [0, 0],
      platt: { a: 1.0, b: 0.0 },
      reliabilityByBand: [],
    },
    team_sot: {
      family: 'team_sot',
      nMatches: 0,
      nSamples: 0,
      modelBrier: 0.25,
      baselineBrier: 0.25,
      brierGain: 0,
      brierGainCi95: [0, 0],
      bss: 0,
      bssCi95: [0, 0],
      modelLogLoss: 0.693,
      baselineLogLoss: 0.693,
      logLossGain: 0,
      logLossGainCi95: [0, 0],
      platt: { a: 1.0, b: 0.0 },
      reliabilityByBand: [],
    },
  },
};

function loadShotsArtifact(): ShotsArtifactData {
  if (typeof window === 'undefined') {
    try {
      const fsMod = (process as any).getBuiltinModule?.('node:fs');
      const pathMod = (process as any).getBuiltinModule?.('node:path');
      if (fsMod && pathMod) {
        const artifactPath = pathMod.join(process.cwd(), 'src', 'lib', 'prediction', 'shotsArtifact.json');
        if (fsMod.existsSync(artifactPath)) {
          const parsed = JSON.parse(fsMod.readFileSync(artifactPath, 'utf8'));
          if (parsed && typeof parsed === 'object') {
            return parsed as ShotsArtifactData;
          }
        }
      }
    } catch {
      // Fall back to embedded default artifact
    }
  }
  return DEFAULT_SHOTS_ARTIFACT;
}

const ARTIFACT = loadShotsArtifact();
const ENABLED_LEAGUE_SET = new Set(ARTIFACT.enabledLeagues || []);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logit(p: number): number {
  const c = clamp(p, 1e-5, 1 - 1e-5);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

export function getShotsArtifact(): ShotsArtifactData {
  return ARTIFACT;
}

export function isLeagueShotsEnabled(compCode?: string | null): boolean {
  const canon = getCanonicalLeagueKey(compCode);
  if (!canon) return false;
  return ENABLED_LEAGUE_SET.has(canon);
}

export function getLeagueShotsCoverage(compCode?: string | null): ShotsLeagueCoverage | null {
  const canon = getCanonicalLeagueKey(compCode);
  if (!canon) return null;
  return ARTIFACT.coverageByLeague?.[canon] || null;
}

export function getLeagueShotsParams(compCode?: string | null): ShotsLeagueStats | null {
  const canon = getCanonicalLeagueKey(compCode);
  if (!canon || !ENABLED_LEAGUE_SET.has(canon)) return null;
  return ARTIFACT.leagueStats?.[canon] || null;
}

export function getShotsWalkForwardStats(
  family: ShotsMarketFamilyKey
): ShotsWalkForwardFamilyReport;
export function getShotsWalkForwardStats(): Record<
  ShotsMarketFamilyKey,
  ShotsWalkForwardFamilyReport
>;
export function getShotsWalkForwardStats(
  family?: ShotsMarketFamilyKey
): Record<ShotsMarketFamilyKey, ShotsWalkForwardFamilyReport> | ShotsWalkForwardFamilyReport {
  if (family) {
    return ARTIFACT.walkForwardByFamily[family];
  }
  return ARTIFACT.walkForwardByFamily;
}

export function getShotsModelMetadata() {
  return {
    generatedAt: ARTIFACT.generatedAt,
    coverageThreshold: ARTIFACT.coverageThreshold,
    enabledLeagues: ARTIFACT.enabledLeagues,
    disabledLeagues: ARTIFACT.disabledLeagues,
    sotMethodComparison: ARTIFACT.sotMethodComparison,
    modelParams: ARTIFACT.modelParams,
    plattParams: ARTIFACT.plattParams,
    walkForwardWindow: ARTIFACT.walkForwardWindow,
  };
}

export function negBinomialPmfArray(mu: number, alpha: number, maxK: number): number[] {
  const out = new Array<number>(maxK + 1).fill(0);
  const safeMu = Math.max(0.05, mu);
  if (alpha <= 0.0005) {
    let p = Math.exp(-safeMu);
    out[0] = p;
    for (let k = 1; k <= maxK; k++) {
      p *= safeMu / k;
      out[k] = p;
    }
  } else {
    const r = 1 / alpha;
    const p0 = r / (r + safeMu);
    const q = 1 - p0;
    let p = Math.pow(p0, r);
    out[0] = p;
    for (let k = 1; k <= maxK; k++) {
      p *= ((k - 1 + r) / k) * q;
      out[k] = p;
    }
  }
  const sum = out.reduce((s, v) => s + v, 0);
  if (sum > 0) {
    for (let k = 0; k <= maxK; k++) out[k] /= sum;
  } else {
    out[0] = 1;
  }
  return out;
}

export function computeNegBinomialOverProbs(
  mu: number,
  alpha: number,
  lines: readonly number[],
  maxSingle: number = 36
): Record<number, number> {
  const pmf = negBinomialPmfArray(mu, alpha, maxSingle);
  const res: Record<number, number> = {};
  for (const l of lines) {
    const cut = Math.floor(l);
    let under = 0;
    for (let k = 0; k <= cut && k < pmf.length; k++) {
      under += pmf[k];
    }
    res[l] = clamp(1 - under, 0.002, 0.998);
  }
  return res;
}

export function computeCorrelatedTotalOverProbs(
  muH: number,
  alphaH: number,
  muA: number,
  alphaA: number,
  corr: number,
  lines: readonly number[],
  maxSingle: number = 36
): Record<number, number> {
  const pH = negBinomialPmfArray(muH, alphaH, maxSingle);
  const pA = negBinomialPmfArray(muA, alphaA, maxSingle);
  const sdH = Math.sqrt(Math.max(0.1, muH + alphaH * muH * muH));
  const sdA = Math.sqrt(Math.max(0.1, muA + alphaA * muA * muA));

  const rawZH = new Array<number>(maxSingle + 1);
  const rawZA = new Array<number>(maxSingle + 1);
  let meanZH = 0;
  let meanZA = 0;
  for (let k = 0; k <= maxSingle; k++) {
    rawZH[k] = clamp((k - muH) / sdH, -2.5, 2.5);
    rawZA[k] = clamp((k - muA) / sdA, -2.5, 2.5);
    meanZH += pH[k] * rawZH[k];
    meanZA += pA[k] * rawZA[k];
  }
  let varZH = 0;
  let varZA = 0;
  for (let k = 0; k <= maxSingle; k++) {
    rawZH[k] -= meanZH;
    rawZA[k] -= meanZA;
    varZH += pH[k] * rawZH[k] * rawZH[k];
    varZA += pA[k] * rawZA[k] * rawZA[k];
  }
  const invStdZH = varZH > 1e-6 ? 1 / Math.sqrt(varZH) : 1;
  const invStdZA = varZA > 1e-6 ? 1 / Math.sqrt(varZA) : 1;

  const totalPmf = new Array<number>(maxSingle * 2 + 1).fill(0);
  let mass = 0;
  const safeOmega = clamp(corr, -0.25, 0.25);

  for (let h = 0; h <= maxSingle; h++) {
    const ph = pH[h];
    if (ph < 1e-9) continue;
    const zh = rawZH[h] * invStdZH;
    for (let a = 0; a <= maxSingle; a++) {
      const pa = pA[a];
      if (pa < 1e-9) continue;
      const za = rawZA[a] * invStdZA;
      const factor = Math.max(0.05, 1 + safeOmega * zh * za);
      const joint = ph * pa * factor;
      totalPmf[h + a] += joint;
      mass += joint;
    }
  }

  const res: Record<number, number> = {};
  for (const l of lines) {
    const cut = Math.floor(l);
    let under = 0;
    for (let k = 0; k <= cut && k < totalPmf.length; k++) {
      under += totalPmf[k];
    }
    const underNorm = mass > 0 ? under / mass : 0.5;
    res[l] = clamp(1 - underNorm, 0.002, 0.998);
  }
  return res;
}

export function applyShotsPlattCalibration(rawProb: number, family: ShotsMarketFamilyKey): number {
  const platt = ARTIFACT.plattParams?.[family] || { a: 1, b: 0 };
  return clamp(sigmoid(platt.a * logit(rawProb) + platt.b), 0.01, 0.99);
}

export interface ShotsEvaluationInput {
  competitionCode: string;
  homeXg: number;
  awayXg: number;
  homeShotsForRatio?: number;
  homeShotsAgainstRatio?: number;
  awayShotsForRatio?: number;
  awayShotsAgainstRatio?: number;
  homeSotForRatio?: number;
  homeSotAgainstRatio?: number;
  awaySotForRatio?: number;
  awaySotAgainstRatio?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
  shotsFactorMultiplier?: number;
  sotFactorMultiplier?: number;
}

export interface ShotsLineProbabilities {
  line: number;
  overRawProb: number;
  overProb: number;
  underProb: number;
  overBaselineProb: number;
  underBaselineProb: number;
}

export interface ShotsMarketEvaluationResult {
  enabled: boolean;
  competitionCode: string;
  sotMethod: 'direct' | 'conversion';
  expectedHomeShots: number;
  expectedAwayShots: number;
  expectedTotalShots: number;
  expectedHomeSot: number;
  expectedAwaySot: number;
  expectedTotalSot: number;
  leagueAvgHomeShots: number;
  leagueAvgAwayShots: number;
  leagueAvgHomeSot: number;
  leagueAvgAwaySot: number;
  shotsCorr: number;
  sotCorr: number;
  alphaHomeShots: number;
  alphaAwayShots: number;
  alphaHomeSot: number;
  alphaAwaySot: number;
  totalShots: ShotsLineProbabilities[];
  homeTeamShots: ShotsLineProbabilities[];
  awayTeamShots: ShotsLineProbabilities[];
  totalSot: ShotsLineProbabilities[];
  homeTeamSot: ShotsLineProbabilities[];
  awayTeamSot: ShotsLineProbabilities[];
}

export function evaluateShotsMarketsForFixture(
  input: ShotsEvaluationInput
): ShotsMarketEvaluationResult | null {
  const canon = getCanonicalLeagueKey(input.competitionCode);
  if (!canon || !ENABLED_LEAGUE_SET.has(canon)) return null;
  const lStats = ARTIFACT.leagueStats?.[canon];
  if (!lStats) return null;

  const hSamples = input.homeShotsSampleCount ?? 0;
  const aSamples = input.awayShotsSampleCount ?? 0;
  if (hSamples < 6 || aSamples < 6) return null;

  const goalMeans = resolveLeagueGoalMeans(canon);
  const mp = ARTIFACT.modelParams;
  const kShots = mp.kShots || 14;
  const kSot = mp.kSot || 14;

  const shrinkRatio = (raw: number | undefined, n: number, k: number) => {
    const safe = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1.0;
    return (n * safe + k * 1.0) / (n + k);
  };

  const hShotsFor = shrinkRatio(input.homeShotsForRatio, hSamples, kShots);
  const hShotsAg = shrinkRatio(input.homeShotsAgainstRatio, hSamples, kShots);
  const aShotsFor = shrinkRatio(input.awayShotsForRatio, aSamples, kShots);
  const aShotsAg = shrinkRatio(input.awayShotsAgainstRatio, aSamples, kShots);

  const hSotFor = shrinkRatio(input.homeSotForRatio, hSamples, kSot);
  const hSotAg = shrinkRatio(input.homeSotAgainstRatio, hSamples, kSot);
  const aSotFor = shrinkRatio(input.awaySotForRatio, aSamples, kSot);
  const aSotAg = shrinkRatio(input.awaySotAgainstRatio, aSamples, kSot);

  const shotsMult = clamp(input.shotsFactorMultiplier ?? 1.0, 0.85, 1.15);
  const sotMult = clamp(input.sotFactorMultiplier ?? 1.0, 0.85, 1.15);

  const gammaShots = mp.xgCovariateGammaShots ?? 0;
  const gammaSot = mp.xgCovariateGammaSot ?? 0;

  const xgHScaleShots = Math.pow(clamp(input.homeXg, 0.25, 4.5) / Math.max(0.4, goalMeans.avgHomeGoals), gammaShots);
  const xgAScaleShots = Math.pow(clamp(input.awayXg, 0.2, 4.0) / Math.max(0.4, goalMeans.avgAwayGoals), gammaShots);
  const xgHScaleSot = Math.pow(clamp(input.homeXg, 0.25, 4.5) / Math.max(0.4, goalMeans.avgHomeGoals), gammaSot);
  const xgAScaleSot = Math.pow(clamp(input.awayXg, 0.2, 4.0) / Math.max(0.4, goalMeans.avgAwayGoals), gammaSot);

  const expectedHomeShots = clamp(lStats.avgHomeShots * hShotsFor * aShotsAg * xgHScaleShots * shotsMult, 3.0, 28.0);
  const expectedAwayShots = clamp(lStats.avgAwayShots * aShotsFor * hShotsAg * xgAScaleShots * shotsMult, 2.5, 25.0);

  // Direct SOT NegBin won walk-forward log-loss comparison vs shots x conversion rate
  const sotMethod = ARTIFACT.sotMethodComparison?.winner === 'conversion' ? 'conversion' : 'direct';
  let expectedHomeSot: number;
  let expectedAwaySot: number;
  if (sotMethod === 'direct') {
    expectedHomeSot = clamp(lStats.avgHomeSot * hSotFor * aSotAg * xgHScaleSot * sotMult, 1.0, 14.0);
    expectedAwaySot = clamp(lStats.avgAwaySot * aSotFor * hSotAg * xgAScaleSot * sotMult, 0.8, 12.0);
  } else {
    expectedHomeSot = clamp(expectedHomeShots * lStats.avgHomeConv * sotMult, 1.0, 14.0);
    expectedAwaySot = clamp(expectedAwayShots * lStats.avgAwayConv * sotMult, 0.8, 12.0);
  }

  const rawTotalShots = computeCorrelatedTotalOverProbs(
    expectedHomeShots,
    lStats.alphaHomeShots,
    expectedAwayShots,
    lStats.alphaAwayShots,
    lStats.shotsCorr,
    TOTAL_SHOTS_LINES,
    36
  );
  const baseTotalShots = computeCorrelatedTotalOverProbs(
    lStats.avgHomeShots,
    lStats.alphaHomeShots,
    lStats.avgAwayShots,
    lStats.alphaAwayShots,
    lStats.shotsCorr,
    TOTAL_SHOTS_LINES,
    36
  );

  const rawHomeShots = computeNegBinomialOverProbs(expectedHomeShots, lStats.alphaHomeShots, TEAM_SHOTS_LINES, 36);
  const baseHomeShots = computeNegBinomialOverProbs(lStats.avgHomeShots, lStats.alphaHomeShots, TEAM_SHOTS_LINES, 36);
  const rawAwayShots = computeNegBinomialOverProbs(expectedAwayShots, lStats.alphaAwayShots, TEAM_SHOTS_LINES, 36);
  const baseAwayShots = computeNegBinomialOverProbs(lStats.avgAwayShots, lStats.alphaAwayShots, TEAM_SHOTS_LINES, 36);

  const rawTotalSot = computeCorrelatedTotalOverProbs(
    expectedHomeSot,
    lStats.alphaHomeSot,
    expectedAwaySot,
    lStats.alphaAwaySot,
    lStats.sotCorr,
    TOTAL_SOT_LINES,
    18
  );
  const baseTotalSot = computeCorrelatedTotalOverProbs(
    lStats.avgHomeSot,
    lStats.alphaHomeSot,
    lStats.avgAwaySot,
    lStats.alphaAwaySot,
    lStats.sotCorr,
    TOTAL_SOT_LINES,
    18
  );

  const rawHomeSot = computeNegBinomialOverProbs(expectedHomeSot, lStats.alphaHomeSot, TEAM_SOT_LINES, 18);
  const baseHomeSot = computeNegBinomialOverProbs(lStats.avgHomeSot, lStats.alphaHomeSot, TEAM_SOT_LINES, 18);
  const rawAwaySot = computeNegBinomialOverProbs(expectedAwaySot, lStats.alphaAwaySot, TEAM_SOT_LINES, 18);
  const baseAwaySot = computeNegBinomialOverProbs(lStats.avgAwaySot, lStats.alphaAwaySot, TEAM_SOT_LINES, 18);

  const mapLines = (
    lines: readonly number[],
    rawMap: Record<number, number>,
    baseMap: Record<number, number>,
    family: ShotsMarketFamilyKey
  ): ShotsLineProbabilities[] =>
    lines.map((line) => {
      const overRawProb = rawMap[line];
      const overProb = applyShotsPlattCalibration(overRawProb, family);
      const underProb = clamp(1 - overProb, 0.01, 0.99);
      const overBaselineProb = clamp(baseMap[line], 0.01, 0.99);
      const underBaselineProb = clamp(1 - overBaselineProb, 0.01, 0.99);
      return {
        line,
        overRawProb: Number(overRawProb.toFixed(4)),
        overProb: Number(overProb.toFixed(4)),
        underProb: Number(underProb.toFixed(4)),
        overBaselineProb: Number(overBaselineProb.toFixed(4)),
        underBaselineProb: Number(underBaselineProb.toFixed(4)),
      };
    });

  return {
    enabled: true,
    competitionCode: canon,
    sotMethod,
    expectedHomeShots: Number(expectedHomeShots.toFixed(2)),
    expectedAwayShots: Number(expectedAwayShots.toFixed(2)),
    expectedTotalShots: Number((expectedHomeShots + expectedAwayShots).toFixed(2)),
    expectedHomeSot: Number(expectedHomeSot.toFixed(2)),
    expectedAwaySot: Number(expectedAwaySot.toFixed(2)),
    expectedTotalSot: Number((expectedHomeSot + expectedAwaySot).toFixed(2)),
    leagueAvgHomeShots: lStats.avgHomeShots,
    leagueAvgAwayShots: lStats.avgAwayShots,
    leagueAvgHomeSot: lStats.avgHomeSot,
    leagueAvgAwaySot: lStats.avgAwaySot,
    shotsCorr: lStats.shotsCorr,
    sotCorr: lStats.sotCorr,
    alphaHomeShots: lStats.alphaHomeShots,
    alphaAwayShots: lStats.alphaAwayShots,
    alphaHomeSot: lStats.alphaHomeSot,
    alphaAwaySot: lStats.alphaAwaySot,
    totalShots: mapLines(TOTAL_SHOTS_LINES, rawTotalShots, baseTotalShots, 'total_shots'),
    homeTeamShots: mapLines(TEAM_SHOTS_LINES, rawHomeShots, baseHomeShots, 'team_shots'),
    awayTeamShots: mapLines(TEAM_SHOTS_LINES, rawAwayShots, baseAwayShots, 'team_shots'),
    totalSot: mapLines(TOTAL_SOT_LINES, rawTotalSot, baseTotalSot, 'total_sot'),
    homeTeamSot: mapLines(TEAM_SOT_LINES, rawHomeSot, baseHomeSot, 'team_sot'),
    awayTeamSot: mapLines(TEAM_SOT_LINES, rawAwaySot, baseAwaySot, 'team_sot'),
  };
}
