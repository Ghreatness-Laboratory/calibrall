import type { Fixture, FixtureContext } from '@/types';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';
import { poissonProb, dixonColesTau } from '@/lib/prediction/math';
import { DixonColesV25Engine } from '@/lib/prediction/v25/dixonColesV25';
import { FeatureLayerEngine } from '@/lib/prediction/v25/featureLayer';
import {
  getLeagueCalibratedConfig,
  resolveLeagueGoalMeans,
} from '@/lib/prediction/calibratedParams';
import {
  getLeagueH2HModeSync,
  getH2HFamilyParams,
  isH2HPromotedForLeagueMarket,
} from '@/lib/prediction/h2hConfigStore';
import {
  getFixtureStatistics,
  buildFixtureContextFromStats,
} from '@/lib/data/fixtureStatistics';
import { matchesStore } from '@/lib/data/matchesStore';
import {
  loadStoredFootballPicksBatch,
  type StoredFootballPickBundle,
} from '@/lib/prediction/footballPickPersistence';
import {
  CANONICAL_COMPETITIONS_CATALOG,
  getFixtureCanonicalCompetitionId,
} from '@/lib/data/competitionSearch';
import {
  loadUpcomingWindowFootballFixtures,
  type MarketFinderDay,
  type MarketFinderLeagueOption,
} from './marketFinderService';
import { serverCache } from '@/lib/cache/serverCache';
import {
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
  supabase,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';

export type CorrectScoreSort = 'kickoff' | 'top_score';

export interface CorrectScoreOutcome {
  key: string; // e.g. '1-1' or 'ANY_OTHER'
  label: string; // e.g. '1-1' or 'Any other score'
  homeGoals: number | null;
  awayGoals: number | null;
  isAnyOther: boolean;
  probability: number;
}

export interface CorrectScoreMatrixSummary {
  lambda: number;
  mu: number;
  rho: number;
  top3: CorrectScoreOutcome[];
  top6: CorrectScoreOutcome[];
  top1Probability: number;
  oneInN: number;
  impliedResult: {
    homeWin: number;
    draw: number;
    awayWin: number;
    mostLikelyLabel: 'Home win' | 'Draw' | 'Away win';
    mostLikelyProbability: number;
  };
  impliedTotalGoals: {
    expectedTotal: number;
    mostLikelyTotal: number;
    mostLikelyTotalLabel: string;
    mostLikelyTotalProbability: number;
    over25Probability: number;
    under25Probability: number;
  };
  expectedGoals: {
    home: number;
    away: number;
  };
  plainSummaryLine: string;
  matrixSumCheck: number;
  correctionApplied: boolean;
}

export interface CorrectScoreMatchRow {
  fixtureId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeTeamAbbr?: string;
  awayTeamAbbr?: string;
  homeCrestUrl?: string;
  awayCrestUrl?: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  top3: CorrectScoreOutcome[];
  top6: CorrectScoreOutcome[];
  top1Probability: number;
  oneInN: number;
  impliedResult: CorrectScoreMatrixSummary['impliedResult'];
  impliedTotalGoals: CorrectScoreMatrixSummary['impliedTotalGoals'];
  expectedGoals: CorrectScoreMatrixSummary['expectedGoals'];
  plainSummaryLine: string;
  correctionApplied: boolean;
}

export interface CorrectScoreScorecard {
  minSampleRequired: number;
  settledCount: number;
  hasSufficientSample: boolean;
  top1Hits: number | null;
  top1Rate: number | null;
  top1Ci95: [number, number] | null;
  top3Hits: number | null;
  top3Rate: number | null;
  top3Ci95: [number, number] | null;
  settlementBasis: string;
}

export interface CorrectScoreCalibrationCell {
  key: '0-0' | '1-1' | '1-0' | '0-1' | 'DRAW';
  label: string;
  n: number;
  predictedMean: number;
  observedRate: number;
  diffPp: number;
}

export interface CorrectScoreBackgroundAudit {
  generatedAt: string;
  status: 'ready' | 'insufficient_history';
  sampleSize: number;
  leaguesEvaluated: number;
  modelLogLoss: number | null;
  leagueEmpiricalLogLoss: number | null;
  logLossAdvantageVsBaseline: number | null;
  logLossAdvantageCi95: [number, number] | null;
  lowScoreCalibration: CorrectScoreCalibrationCell[];
  correctionEval: {
    holdoutSampleSize: number;
    baseMatrixLogLoss: number | null;
    correctedMatrixLogLoss: number | null;
    logLossImprovement: number | null;
    improvementCi95: [number, number] | null;
    applied: boolean;
    reason: string;
    multipliers: Record<'0-0' | '1-1' | '1-0' | '0-1', number>;
  };
}

export interface CorrectScoreResponse {
  query: {
    day: MarketFinderDay;
    league: string;
    sort: CorrectScoreSort;
    q: string;
  };
  availableLeagues: MarketFinderLeagueOption[];
  counts: {
    windowFixtures: number;
    shownMatches: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalRows: number;
    totalPages: number;
  };
  scorecard: CorrectScoreScorecard;
  summaryLine: string;
  rows: CorrectScoreMatchRow[];
  emptyMessage: string | null;
  generatedAt: string;
}

export interface DrawLowScoreCorrection {
  applied: boolean;
  multipliers: Record<'0-0' | '1-1' | '1-0' | '0-1', number>;
}

const IDENTITY_CORRECTION: DrawLowScoreCorrection = {
  applied: false,
  multipliers: { '0-0': 1, '1-1': 1, '1-0': 1, '0-1': 1 },
};

const MAX_SCORE_GRID = 6; // 0..6 for both home and away (49 cells) + Any other score = 50 outcomes
const TAIL_EXPANSION_MAX = 12; // Truncate tail past 12 goals where probability mass < 1e-8
const LOW_SCORE_KEYS = ['0-0', '1-1', '1-0', '0-1'] as const;
const SCORECARD_MIN_SAMPLE = 30;
const CORRECT_SCORE_CACHE_TTL_SEC = 120;
const AUDIT_CACHE_TTL_SEC = 3600;
const AUDIT_MIN_OOS_MATCHES = 200;

export function wilsonCi95(hits: number, n: number): [number, number] | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  const clampedHits = Math.max(0, Math.min(n, hits));
  const z = 1.959963984540054;
  const p = clampedHits / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const halfWidth = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return [
    Math.max(0, Number((center - halfWidth).toFixed(4))),
    Math.min(1, Number((center + halfWidth).toFixed(4))),
  ];
}

export function formatActualScoreOutcomeKey(homeGoals: number, awayGoals: number): string {
  if (homeGoals >= 0 && homeGoals <= MAX_SCORE_GRID && awayGoals >= 0 && awayGoals <= MAX_SCORE_GRID) {
    return `${homeGoals}-${awayGoals}`;
  }
  return 'ANY_OTHER';
}

/**
 * Builds the 50-outcome joint score distribution (home 0..6, away 0..6, plus Any other score)
 * using the exact Dixon-Coles bivariate Poisson + tau formula used by Calibrall goals markets.
 * All 50 probabilities strictly sum to 1.
 */
export function computeCorrectScoreMatrix(params: {
  lambda: number;
  mu: number;
  rho?: number;
  correction?: DrawLowScoreCorrection;
}): CorrectScoreMatrixSummary {
  const lambda = Math.max(0.15, Math.min(6.0, Number(params.lambda) || 1.35));
  const mu = Math.max(0.15, Math.min(6.0, Number(params.mu) || 1.15));
  const rho = Number.isFinite(params.rho) ? Number(params.rho) : -0.05;
  const corr = params.correction?.applied ? params.correction : IDENTITY_CORRECTION;

  const rawGrid: number[][] = [];
  let rawTotal = 0;

  for (let h = 0; h <= TAIL_EXPANSION_MAX; h++) {
    rawGrid[h] = [];
    const pH = poissonProb(lambda, h);
    for (let a = 0; a <= TAIL_EXPANSION_MAX; a++) {
      const pA = poissonProb(mu, a);
      const tau = dixonColesTau(h, a, lambda, mu, rho);
      let p = Math.max(0, pH * pA * tau);
      if (corr.applied) {
        if (h === 0 && a === 0) p *= corr.multipliers['0-0'];
        else if (h === 1 && a === 1) p *= corr.multipliers['1-1'];
        else if (h === 1 && a === 0) p *= corr.multipliers['1-0'];
        else if (h === 0 && a === 1) p *= corr.multipliers['0-1'];
      }
      rawGrid[h][a] = p;
      rawTotal += p;
    }
  }

  const norm = rawTotal > 0 ? rawTotal : 1;
  const outcomes: CorrectScoreOutcome[] = [];
  let namedGridMass = 0;
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over25 = 0;
  let expectedTotalFromMatrix = 0;
  const totalGoalProbs = new Map<number, number>();

  for (let h = 0; h <= TAIL_EXPANSION_MAX; h++) {
    for (let a = 0; a <= TAIL_EXPANSION_MAX; a++) {
      const p = rawGrid[h][a] / norm;
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;

      const tg = h + a;
      if (tg >= 3) over25 += p;
      expectedTotalFromMatrix += tg * p;
      totalGoalProbs.set(tg, (totalGoalProbs.get(tg) ?? 0) + p);

      if (h <= MAX_SCORE_GRID && a <= MAX_SCORE_GRID) {
        namedGridMass += p;
        outcomes.push({
          key: `${h}-${a}`,
          label: `${h}-${a}`,
          homeGoals: h,
          awayGoals: a,
          isAnyOther: false,
          probability: p,
        });
      }
    }
  }

  const anyOtherProb = Math.max(0, 1 - namedGridMass);
  outcomes.push({
    key: 'ANY_OTHER',
    label: 'Any other score',
    homeGoals: null,
    awayGoals: null,
    isAnyOther: true,
    probability: anyOtherProb,
  });

  // Sort descending by probability; deterministic tie-breaks
  outcomes.sort((a, b) => {
    if (Math.abs(b.probability - a.probability) > 1e-12) {
      return b.probability - a.probability;
    }
    if (a.isAnyOther !== b.isAnyOther) return a.isAnyOther ? 1 : -1;
    const totA = (a.homeGoals ?? 99) + (a.awayGoals ?? 99);
    const totB = (b.homeGoals ?? 99) + (b.awayGoals ?? 99);
    if (totA !== totB) return totA - totB;
    return (b.homeGoals ?? 0) - (a.homeGoals ?? 0);
  });

  const matrixSumCheck = outcomes.reduce((acc, o) => acc + o.probability, 0);
  const top3 = outcomes.slice(0, 3);
  const top6 = outcomes.slice(0, 6);
  const top1Probability = top3[0]?.probability ?? 0;
  const oneInN =
    top1Probability > 0 ? Math.max(1, Math.round(1 / top1Probability)) : 99;

  // Most likely result implied by the matrix
  const resultCandidates: Array<{ label: 'Home win' | 'Draw' | 'Away win'; probability: number }> = [
    { label: 'Home win', probability: homeWin },
    { label: 'Draw', probability: draw },
    { label: 'Away win', probability: awayWin },
  ];
  resultCandidates.sort((a, b) => b.probability - a.probability);
  const mostLikelyRes = resultCandidates[0];

  // Most likely total goals count implied by the matrix
  let bestTotalGoals = 2;
  let bestTotalProb = -1;
  for (const [goals, prob] of totalGoalProbs.entries()) {
    if (prob > bestTotalProb) {
      bestTotalProb = prob;
      bestTotalGoals = goals;
    }
  }

  return {
    lambda: Number(lambda.toFixed(3)),
    mu: Number(mu.toFixed(3)),
    rho,
    top3,
    top6,
    top1Probability,
    oneInN,
    impliedResult: {
      homeWin: Number(homeWin.toFixed(4)),
      draw: Number(draw.toFixed(4)),
      awayWin: Number(awayWin.toFixed(4)),
      mostLikelyLabel: mostLikelyRes.label,
      mostLikelyProbability: Number(mostLikelyRes.probability.toFixed(4)),
    },
    impliedTotalGoals: {
      expectedTotal: Number(expectedTotalFromMatrix.toFixed(2)),
      mostLikelyTotal: bestTotalGoals,
      mostLikelyTotalLabel: `${bestTotalGoals} ${bestTotalGoals === 1 ? 'goal' : 'goals'}`,
      mostLikelyTotalProbability: Number(Math.max(0, bestTotalProb).toFixed(4)),
      over25Probability: Number(over25.toFixed(4)),
      under25Probability: Number(Math.max(0, 1 - over25).toFixed(4)),
    },
    expectedGoals: {
      home: Number(lambda.toFixed(2)),
      away: Number(mu.toFixed(2)),
    },
    plainSummaryLine: `These are the model's most likely scores. Even the top one usually lands about 1 time in ${oneInN}.`,
    matrixSumCheck: Number(matrixSumCheck.toFixed(8)),
    correctionApplied: Boolean(corr.applied),
  };
}

function safeParseJson<T = any>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') return raw as T;
  return fallback;
}

function extractStoredXgFromBundle(
  bundle?: StoredFootballPickBundle
): { homeXg: number; awayXg: number } | null {
  if (!bundle) return null;
  const reasoning = (bundle.writtenExplanation?.reasoning || {}) as Record<string, any>;
  const topGoalRuns = reasoning?.topPick?.goalRunsMeta;
  const serverStats = bundle.serverStats || reasoning?._meta?.serverStats;

  const hCandidates = [topGoalRuns?.homeXg, reasoning?.homeXg, serverStats?.homeXg];
  const aCandidates = [topGoalRuns?.awayXg, reasoning?.awayXg, serverStats?.awayXg];

  for (let i = 0; i < hCandidates.length; i++) {
    const h = Number(hCandidates[i]);
    const a = Number(aCandidates[i]);
    if (Number.isFinite(h) && Number.isFinite(a) && h > 0.05 && a > 0.05) {
      return { homeXg: h, awayXg: a };
    }
  }
  return null;
}

/**
 * Resolves exact (lambda, mu, rho) for an upcoming fixture using the model's
 * Dixon-Coles v2.5 covariate pipeline without any confidence, tier, or abstain gate.
 * Returns null only if the match genuinely has no score matrix (no stored team strength or xG).
 */
function resolveUpcomingFixtureMatrixParams(
  fixture: Fixture,
  bundle?: StoredFootballPickBundle
): { lambda: number; mu: number; rho: number } | null {
  const compCode = String(
    fixture.competition?.code || getFixtureCanonicalCompetitionId(fixture).toUpperCase()
  ).trim();
  const leagueCfg = getLeagueCalibratedConfig(compCode);
  const rho = leagueCfg?.goals?.dixonColesRho ?? -0.05;

  // 1. Live stats via matchesStore (exact same covariate engine as v25Evaluator)
  const stats = getFixtureStatistics(fixture);
  let baseHomeXg = stats.homeXg;
  let baseAwayXg = stats.awayXg;
  let context: FixtureContext | null = null;

  if (baseHomeXg > 0.05 && baseAwayXg > 0.05) {
    context = buildFixtureContextFromStats(fixture, stats);
  } else {
    // Bypass 21-day staleness abstain rule if teams DO have stored match history
    const homeDb = matchesStore.getTeamStatsSync(fixture.homeTeam, fixture.kickoffTime, compCode);
    const awayDb = matchesStore.getTeamStatsSync(fixture.awayTeam, fixture.kickoffTime, compCode);
    if (homeDb.storedMatchCount > 0 && awayDb.storedMatchCount > 0) {
      const goalMeans = resolveLeagueGoalMeans(compCode);
      const isHomeLow = homeDb.storedMatchCount < 10;
      const isAwayLow = awayDb.storedMatchCount < 10;
      const hAtt = isHomeLow ? 1.0 : homeDb.attackRating;
      const hDef = isHomeLow ? 1.0 : homeDb.defenseRating;
      const aAtt = isAwayLow ? 1.0 : awayDb.attackRating;
      const aDef = isAwayLow ? 1.0 : awayDb.defenseRating;
      baseHomeXg = Number((hAtt * aDef * goalMeans.avgHomeGoals).toFixed(2));
      baseAwayXg = Number((aAtt * hDef * goalMeans.avgAwayGoals).toFixed(2));
      context = buildFixtureContextFromStats(fixture, {
        ...stats,
        homeXg: baseHomeXg,
        awayXg: baseAwayXg,
        hasRealTeamStrength: true,
        insufficientData: false,
      });
    }
  }

  if (context && baseHomeXg > 0.05 && baseAwayXg > 0.05) {
    const features = FeatureLayerEngine.computeFixtureFeatures(context);
    const activeH2HMode = getLeagueH2HModeSync(compCode);
    const h2hMeetings = features.h2hContext?.bundle?.meetingsCount ?? 0;
    const skipLegacyH2H =
      activeH2HMode === 'h2h' &&
      h2hMeetings >= 3 &&
      isH2HPromotedForLeagueMarket(compCode, '1X2_HOME', 'result') &&
      getH2HFamilyParams(compCode, 'result').weight > 0;
    const { lambda, mu } = DixonColesV25Engine.computeCovariateRates(
      baseHomeXg,
      baseAwayXg,
      features,
      skipLegacyH2H
    );
    return { lambda, mu, rho };
  }

  // 2. Stored pre-kickoff reasoning / serverStats fallback
  const fromBundle = extractStoredXgFromBundle(bundle);
  if (fromBundle) {
    return {
      lambda: fromBundle.homeXg,
      mu: fromBundle.awayXg,
      rho,
    };
  }

  // 3. Explicit fixture serverStats fallback
  if (
    fixture.serverStats &&
    typeof fixture.serverStats.homeXg === 'number' &&
    typeof fixture.serverStats.awayXg === 'number' &&
    fixture.serverStats.homeXg > 0.05 &&
    fixture.serverStats.awayXg > 0.05
  ) {
    return {
      lambda: fixture.serverStats.homeXg,
      mu: fixture.serverStats.awayXg,
      rho,
    };
  }

  return null;
}

/**
 * Computes Correct score Scorecard across settled matches strictly using pre-kickoff
 * model expectations and full-time 90-minute scores.
 * Hides hit rates when settledCount < 30.
 */
export async function loadCorrectScoreScorecard(
  correction?: DrawLowScoreCorrection
): Promise<CorrectScoreScorecard> {
  const cacheKey = `correct_score:scorecard:v1:${correction?.applied ? 'corr' : 'base'}`;
  const cached = await serverCache.get<CorrectScoreScorecard>(cacheKey);
  if (cached) return cached;

  let pickRows: Array<{
    fixture_id: string;
    competition_code: string | null;
    kickoff_time: string | null;
    reasoning_json: unknown;
    recorded_at: string | null;
    is_hidden?: number | boolean | null;
    voided_reason?: string | null;
  }> = [];
  const fixturesById = new Map<
    string,
    {
      id: string;
      competition_code: string | null;
      kickoff_time: string | null;
      status: string | null;
      home_score: number | null;
      away_score: number | null;
    }
  >();

  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { fetchAllRows, chunkArray } = await import('@/lib/supabase/pagination');
      const { data: picks } = await fetchAllRows<any>((from, to) =>
        serviceClient
          .from('football_picks')
          .select('fixture_id, competition_code, kickoff_time, reasoning_json, recorded_at, is_hidden, voided_reason')
          .order('kickoff_time', { ascending: false })
          .range(from, to)
      );
      pickRows = Array.isArray(picks) ? picks : [];
      const ids = Array.from(new Set(pickRows.map((p) => String(p.fixture_id)).filter(Boolean)));
      for (const chunk of chunkArray(ids, 200)) {
        const { data: fx } = await serviceClient
          .from('fixtures')
          .select('id, competition_code, kickoff_time, status, home_score, away_score')
          .in('id', chunk)
          .eq('status', 'FINISHED');
        for (const row of fx || []) {
          fixturesById.set(String(row.id), row);
        }
      }
    } else if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        pickRows = db
          .prepare(
            `SELECT p.fixture_id, p.competition_code, p.kickoff_time, p.reasoning_json, p.recorded_at, p.is_hidden, p.voided_reason
             FROM football_picks p
             JOIN fixtures f ON f.id = p.fixture_id
             WHERE f.status = 'FINISHED'
               AND f.home_score IS NOT NULL
               AND f.away_score IS NOT NULL
             ORDER BY p.kickoff_time DESC`
          )
          .all() as any[];
        const fxRows = db
          .prepare(
            `SELECT id, competition_code, kickoff_time, status, home_score, away_score
             FROM fixtures
             WHERE status = 'FINISHED' AND home_score IS NOT NULL AND away_score IS NOT NULL`
          )
          .all() as any[];
        for (const row of fxRows) {
          fixturesById.set(String(row.id), row);
        }
      }
    }
  } catch {
    // Non-fatal fallback to empty scorecard
  }

  let settledCount = 0;
  let top1Hits = 0;
  let top3Hits = 0;

  for (const row of pickRows) {
    if (row.is_hidden === 1 || row.is_hidden === true || row.voided_reason) continue;
    const fx = fixturesById.get(String(row.fixture_id));
    if (!fx || String(fx.status || '').toUpperCase() !== 'FINISHED') continue;
    if (fx.home_score === null || fx.away_score === null) continue;
    const homeScore = Number(fx.home_score);
    const awayScore = Number(fx.away_score);
    if (!Number.isInteger(homeScore) || !Number.isInteger(awayScore) || homeScore < 0 || awayScore < 0) {
      continue;
    }

    const kickoffMs = Date.parse(String(fx.kickoff_time || row.kickoff_time || ''));
    const recordedMs = Date.parse(String(row.recorded_at || ''));
    if (!Number.isFinite(kickoffMs) || !Number.isFinite(recordedMs) || recordedMs >= kickoffMs) {
      continue;
    }

    const reasoning = safeParseJson<Record<string, any>>(row.reasoning_json, {});
    const metaStats = reasoning?._meta?.serverStats;
    const hXg = Number(reasoning?.topPick?.goalRunsMeta?.homeXg ?? reasoning?.homeXg ?? metaStats?.homeXg);
    const aXg = Number(reasoning?.topPick?.goalRunsMeta?.awayXg ?? reasoning?.awayXg ?? metaStats?.awayXg);
    if (!Number.isFinite(hXg) || !Number.isFinite(aXg) || hXg <= 0.05 || aXg <= 0.05) {
      continue;
    }

    const compCode = String(fx.competition_code || row.competition_code || '');
    const rho = getLeagueCalibratedConfig(compCode)?.goals?.dixonColesRho ?? -0.05;
    const matrix = computeCorrectScoreMatrix({
      lambda: hXg,
      mu: aXg,
      rho,
      correction,
    });

    const actualKey = formatActualScoreOutcomeKey(homeScore, awayScore);
    settledCount += 1;
    if (matrix.top3[0]?.key === actualKey) {
      top1Hits += 1;
    }
    if (matrix.top3.some((o) => o.key === actualKey)) {
      top3Hits += 1;
    }
  }

  const hasSufficientSample = settledCount >= SCORECARD_MIN_SAMPLE;
  const scorecard: CorrectScoreScorecard = {
    minSampleRequired: SCORECARD_MIN_SAMPLE,
    settledCount,
    hasSufficientSample,
    top1Hits: hasSufficientSample ? top1Hits : null,
    top1Rate: hasSufficientSample ? Number((top1Hits / settledCount).toFixed(4)) : null,
    top1Ci95: hasSufficientSample ? wilsonCi95(top1Hits, settledCount) : null,
    top3Hits: hasSufficientSample ? top3Hits : null,
    top3Rate: hasSufficientSample ? Number((top3Hits / settledCount).toFixed(4)) : null,
    top3Ci95: hasSufficientSample ? wilsonCi95(top3Hits, settledCount) : null,
    settlementBasis: 'Regular time 90m score only',
  };

  await serverCache.set(cacheKey, scorecard, CORRECT_SCORE_CACHE_TTL_SEC);
  return scorecard;
}

interface HistoricalScoreMatchRow {
  competition_code: string;
  home_team_id: string;
  away_team_id: string;
  kickoff_time: string;
  home_score: number;
  away_score: number;
}

/**
 * Background audit for /admin (information only) and draw/low-score correction gating.
 * Evaluates Correct score matrix log loss vs a league empirical score-frequency baseline,
 * plus 0-0, 1-1, 1-0, 0-1 calibration, and applies a draw/low-score multiplier correction
 * ONLY if historical out-of-sample evaluation proves a log-loss improvement with 95% CI > 0.
 */
export async function computeCorrectScoreBackgroundAudit(): Promise<CorrectScoreBackgroundAudit> {
  const cacheKey = 'correct_score:background_audit:v1';
  const cached = await serverCache.get<CorrectScoreBackgroundAudit>(cacheKey);
  if (cached) return cached;

  let rawMatches: HistoricalScoreMatchRow[] = [];
  try {
    const isRemote = persistenceBackendInfo().isRemoteSupabase;
    if (isRemote && supabase) {
      const { data, error } = await supabase
        .from('matches')
        .select('competition_code, home_team_id, away_team_id, kickoff_time, home_score, away_score')
        .eq('status', 'FINISHED')
        .not('home_score', 'is', null)
        .not('away_score', 'is', null)
        .order('kickoff_time', { ascending: false })
        .limit(3000);
      if (!error && Array.isArray(data)) {
        rawMatches = data as HistoricalScoreMatchRow[];
      }
    } else if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        rawMatches = db
          .prepare(
            `SELECT competition_code, home_team_id, away_team_id, kickoff_time, home_score, away_score
             FROM matches
             WHERE status = 'FINISHED' AND home_score IS NOT NULL AND away_score IS NOT NULL
             ORDER BY kickoff_time DESC
             LIMIT 3000`
          )
          .all() as HistoricalScoreMatchRow[];
      }
    }
  } catch {
    rawMatches = [];
  }

  const validChrono = rawMatches
    .filter(
      (m) =>
        m.competition_code &&
        m.home_team_id &&
        m.away_team_id &&
        Number.isInteger(Number(m.home_score)) &&
        Number.isInteger(Number(m.away_score)) &&
        Number(m.home_score) >= 0 &&
        Number(m.away_score) >= 0 &&
        Number.isFinite(Date.parse(String(m.kickoff_time || '')))
    )
    .map((m) => ({
      competitionCode: String(m.competition_code),
      homeTeamId: String(m.home_team_id),
      awayTeamId: String(m.away_team_id),
      kickoffMs: Date.parse(String(m.kickoff_time)),
      homeScore: Number(m.home_score),
      awayScore: Number(m.away_score),
    }))
    .sort((a, b) => a.kickoffMs - b.kickoffMs);

  const emptyCells = (): CorrectScoreCalibrationCell[] => [
    { key: '0-0', label: '0-0', n: 0, predictedMean: 0, observedRate: 0, diffPp: 0 },
    { key: '1-1', label: '1-1', n: 0, predictedMean: 0, observedRate: 0, diffPp: 0 },
    { key: '1-0', label: '1-0', n: 0, predictedMean: 0, observedRate: 0, diffPp: 0 },
    { key: '0-1', label: '0-1', n: 0, predictedMean: 0, observedRate: 0, diffPp: 0 },
    { key: 'DRAW', label: 'Any draw', n: 0, predictedMean: 0, observedRate: 0, diffPp: 0 },
  ];

  if (validChrono.length < 120) {
    const emptyAudit: CorrectScoreBackgroundAudit = {
      generatedAt: new Date().toISOString(),
      status: 'insufficient_history',
      sampleSize: validChrono.length,
      leaguesEvaluated: new Set(validChrono.map((m) => m.competitionCode)).size,
      modelLogLoss: null,
      leagueEmpiricalLogLoss: null,
      logLossAdvantageVsBaseline: null,
      logLossAdvantageCi95: null,
      lowScoreCalibration: emptyCells(),
      correctionEval: {
        holdoutSampleSize: 0,
        baseMatrixLogLoss: null,
        correctedMatrixLogLoss: null,
        logLossImprovement: null,
        improvementCi95: null,
        applied: false,
        reason: `Insufficient finished matches in store (${validChrono.length}; need at least 120 chronological matches for out-of-sample check).`,
        multipliers: { '0-0': 1, '1-1': 1, '1-0': 1, '0-1': 1 },
      },
    };
    await serverCache.set(cacheKey, emptyAudit, AUDIT_CACHE_TTL_SEC);
    return emptyAudit;
  }

  // Chronological walk-forward state (zero future leakage)
  type TeamAccum = {
    gfHome: number;
    gaHome: number;
    nHome: number;
    gfAway: number;
    gaAway: number;
    nAway: number;
  };
  const teamState = new Map<string, TeamAccum>();
  const leagueScoreCounts = new Map<string, Map<string, number>>();
  const leagueTotals = new Map<string, { n: number; homeGoals: number; awayGoals: number }>();

  const getTeam = (id: string): TeamAccum => {
    let t = teamState.get(id);
    if (!t) {
      t = { gfHome: 0, gaHome: 0, nHome: 0, gfAway: 0, gaAway: 0, nAway: 0 };
      teamState.set(id, t);
    }
    return t;
  };

  interface EvalRecord {
    lambda: number;
    mu: number;
    rho: number;
    actualKey: string;
    modelOutcomeProb: number;
    baseLogLoss: number;
    empLogLoss: number;
    p00: number;
    p11: number;
    p10: number;
    p01: number;
    pDraw: number;
    isDraw: boolean;
  }

  const oosRecords: EvalRecord[] = [];
  const PRIOR_K = 10;
  const EMPIRICAL_ALPHA = 0.5;
  const OUTCOME_SPACE = 50; // 49 cells + ANY_OTHER

  for (const m of validChrono) {
    const comp = m.competitionCode;
    const hTeam = getTeam(m.homeTeamId);
    const aTeam = getTeam(m.awayTeamId);
    const lgTot = leagueTotals.get(comp) ?? { n: 0, homeGoals: 0, awayGoals: 0 };
    const lgCfg = getLeagueCalibratedConfig(comp);

    const avgHome =
      lgTot.n >= 20 ? lgTot.homeGoals / lgTot.n : lgCfg?.goals?.avgHomeGoals ?? 1.45;
    const avgAway =
      lgTot.n >= 20 ? lgTot.awayGoals / lgTot.n : lgCfg?.goals?.avgAwayGoals ?? 1.18;
    const rho = lgCfg?.goals?.dixonColesRho ?? -0.05;

    const homeTotalMatches = hTeam.nHome + hTeam.nAway;
    const awayTotalMatches = aTeam.nHome + aTeam.nAway;

    if (lgTot.n >= 25 && homeTotalMatches >= 5 && awayTotalMatches >= 5) {
      const hAtt =
        (hTeam.gfHome + hTeam.gfAway + PRIOR_K * ((avgHome + avgAway) / 2)) /
        (homeTotalMatches + PRIOR_K) /
        Math.max(0.4, (avgHome + avgAway) / 2);
      const hDef =
        (hTeam.gaHome + hTeam.gaAway + PRIOR_K * ((avgHome + avgAway) / 2)) /
        (homeTotalMatches + PRIOR_K) /
        Math.max(0.4, (avgHome + avgAway) / 2);
      const aAtt =
        (aTeam.gfHome + aTeam.gfAway + PRIOR_K * ((avgHome + avgAway) / 2)) /
        (awayTotalMatches + PRIOR_K) /
        Math.max(0.4, (avgHome + avgAway) / 2);
      const aDef =
        (aTeam.gaHome + aTeam.gaAway + PRIOR_K * ((avgHome + avgAway) / 2)) /
        (awayTotalMatches + PRIOR_K) /
        Math.max(0.4, (avgHome + avgAway) / 2);

      const lambda = Math.max(0.25, Math.min(4.5, hAtt * aDef * avgHome));
      const mu = Math.max(0.25, Math.min(4.5, aAtt * hDef * avgAway));

      const actualKey = formatActualScoreOutcomeKey(m.homeScore, m.awayScore);
      const matrixSummary = computeCorrectScoreMatrix({
        lambda,
        mu,
        rho,
        correction: IDENTITY_CORRECTION,
      });

      const outcomeMap = new Map<string, number>();
      // Compute full 50-outcome probabilities cleanly from matrixSummary?
      // Re-compute quick exact lookup for the actualKey + 4 low-score keys using the same norm:
      const pOutcome = (() => {
        let total = 0;
        let targetRaw = 0;
        let raw00 = 0;
        let raw11 = 0;
        let raw10 = 0;
        let raw01 = 0;
        let rawAnyOther = 0;
        for (let h = 0; h <= TAIL_EXPANSION_MAX; h++) {
          const pH = poissonProb(lambda, h);
          for (let a = 0; a <= TAIL_EXPANSION_MAX; a++) {
            const pA = poissonProb(mu, a);
            const p = Math.max(0, pH * pA * dixonColesTau(h, a, lambda, mu, rho));
            total += p;
            if (h === 0 && a === 0) raw00 = p;
            if (h === 1 && a === 1) raw11 = p;
            if (h === 1 && a === 0) raw10 = p;
            if (h === 0 && a === 1) raw01 = p;
            if (h > MAX_SCORE_GRID || a > MAX_SCORE_GRID) {
              rawAnyOther += p;
            } else if (`${h}-${a}` === actualKey) {
              targetRaw = p;
            }
          }
        }
        const n = total > 0 ? total : 1;
        const actualRaw = actualKey === 'ANY_OTHER' ? rawAnyOther : targetRaw;
        return {
          actualProb: Math.max(1e-9, actualRaw / n),
          p00: raw00 / n,
          p11: raw11 / n,
          p10: raw10 / n,
          p01: raw01 / n,
        };
      })();

      const countsMap = leagueScoreCounts.get(comp);
      const priorObs = countsMap?.get(actualKey) ?? 0;
      const empProb = Math.max(
        1e-9,
        (priorObs + EMPIRICAL_ALPHA) / (lgTot.n + OUTCOME_SPACE * EMPIRICAL_ALPHA)
      );

      oosRecords.push({
        lambda,
        mu,
        rho,
        actualKey,
        modelOutcomeProb: pOutcome.actualProb,
        baseLogLoss: -Math.log(pOutcome.actualProb),
        empLogLoss: -Math.log(empProb),
        p00: pOutcome.p00,
        p11: pOutcome.p11,
        p10: pOutcome.p10,
        p01: pOutcome.p01,
        pDraw: matrixSummary.impliedResult.draw,
        isDraw: m.homeScore === m.awayScore,
      });
    }

    // Update chronological state strictly AFTER evaluating match m
    hTeam.gfHome += m.homeScore;
    hTeam.gaHome += m.awayScore;
    hTeam.nHome += 1;
    aTeam.gfAway += m.awayScore;
    aTeam.gaAway += m.homeScore;
    aTeam.nAway += 1;

    lgTot.n += 1;
    lgTot.homeGoals += m.homeScore;
    lgTot.awayGoals += m.awayScore;
    leagueTotals.set(comp, lgTot);

    let scMap = leagueScoreCounts.get(comp);
    if (!scMap) {
      scMap = new Map<string, number>();
      leagueScoreCounts.set(comp, scMap);
    }
    const key = formatActualScoreOutcomeKey(m.homeScore, m.awayScore);
    scMap.set(key, (scMap.get(key) ?? 0) + 1);
  }

  const n = oosRecords.length;
  if (n < 50) {
    const sparseAudit: CorrectScoreBackgroundAudit = {
      generatedAt: new Date().toISOString(),
      status: 'insufficient_history',
      sampleSize: n,
      leaguesEvaluated: new Set(validChrono.map((m) => m.competitionCode)).size,
      modelLogLoss: null,
      leagueEmpiricalLogLoss: null,
      logLossAdvantageVsBaseline: null,
      logLossAdvantageCi95: null,
      lowScoreCalibration: emptyCells(),
      correctionEval: {
        holdoutSampleSize: 0,
        baseMatrixLogLoss: null,
        correctedMatrixLogLoss: null,
        logLossImprovement: null,
        improvementCi95: null,
        applied: false,
        reason: `Fewer than 50 out-of-sample matches after warm-up (${n}).`,
        multipliers: { '0-0': 1, '1-1': 1, '1-0': 1, '0-1': 1 },
      },
    };
    await serverCache.set(cacheKey, sparseAudit, AUDIT_CACHE_TTL_SEC);
    return sparseAudit;
  }

  const meanModelLL = oosRecords.reduce((s, r) => s + r.baseLogLoss, 0) / n;
  const meanEmpLL = oosRecords.reduce((s, r) => s + r.empLogLoss, 0) / n;
  const advDiffs = oosRecords.map((r) => r.empLogLoss - r.baseLogLoss);
  const meanAdv = advDiffs.reduce((s, d) => s + d, 0) / n;
  const advVar = advDiffs.reduce((s, d) => s + (d - meanAdv) ** 2, 0) / Math.max(1, n - 1);
  const advSe = Math.sqrt(advVar / n);
  const advCi95: [number, number] = [
    Number((meanAdv - 1.96 * advSe).toFixed(4)),
    Number((meanAdv + 1.96 * advSe).toFixed(4)),
  ];

  // Calibration for 0-0, 1-1, 1-0, 0-1, DRAW
  const calAgg: Record<'0-0' | '1-1' | '1-0' | '0-1' | 'DRAW', { pred: number; obs: number }> = {
    '0-0': { pred: 0, obs: 0 },
    '1-1': { pred: 0, obs: 0 },
    '1-0': { pred: 0, obs: 0 },
    '0-1': { pred: 0, obs: 0 },
    DRAW: { pred: 0, obs: 0 },
  };
  for (const r of oosRecords) {
    calAgg['0-0'].pred += r.p00;
    calAgg['0-0'].obs += r.actualKey === '0-0' ? 1 : 0;
    calAgg['1-1'].pred += r.p11;
    calAgg['1-1'].obs += r.actualKey === '1-1' ? 1 : 0;
    calAgg['1-0'].pred += r.p10;
    calAgg['1-0'].obs += r.actualKey === '1-0' ? 1 : 0;
    calAgg['0-1'].pred += r.p01;
    calAgg['0-1'].obs += r.actualKey === '0-1' ? 1 : 0;
    calAgg.DRAW.pred += r.pDraw;
    calAgg.DRAW.obs += r.isDraw ? 1 : 0;
  }

  const lowScoreCalibration: CorrectScoreCalibrationCell[] = (
    [
      { key: '0-0', label: '0-0' },
      { key: '1-1', label: '1-1' },
      { key: '1-0', label: '1-0' },
      { key: '0-1', label: '0-1' },
      { key: 'DRAW', label: 'Any draw' },
    ] as const
  ).map(({ key, label }) => {
    const predMean = calAgg[key].pred / n;
    const obsMean = calAgg[key].obs / n;
    return {
      key,
      label,
      n,
      predictedMean: Number(predMean.toFixed(4)),
      observedRate: Number(obsMean.toFixed(4)),
      diffPp: Number(((obsMean - predMean) * 100).toFixed(2)),
    };
  });

  // Fit draw/low-score multipliers strictly on first 50% of OOS records (shrunk toward 1.0)
  // and test on held-out second 50% (require holdoutN >= 200 and CI95 lower > 0 to promote).
  const splitIdx = Math.floor(n * 0.5);
  const fitSplit = oosRecords.slice(0, splitIdx);
  const testSplit = oosRecords.slice(splitIdx);

  const fittedMultipliers: Record<'0-0' | '1-1' | '1-0' | '0-1', number> = {
    '0-0': 1,
    '1-1': 1,
    '1-0': 1,
    '0-1': 1,
  };
  if (fitSplit.length >= 100) {
    const fitAgg = {
      '0-0': { pred: 0, obs: 0 },
      '1-1': { pred: 0, obs: 0 },
      '1-0': { pred: 0, obs: 0 },
      '0-1': { pred: 0, obs: 0 },
    };
    for (const r of fitSplit) {
      fitAgg['0-0'].pred += r.p00;
      fitAgg['0-0'].obs += r.actualKey === '0-0' ? 1 : 0;
      fitAgg['1-1'].pred += r.p11;
      fitAgg['1-1'].obs += r.actualKey === '1-1' ? 1 : 0;
      fitAgg['1-0'].pred += r.p10;
      fitAgg['1-0'].obs += r.actualKey === '1-0' ? 1 : 0;
      fitAgg['0-1'].pred += r.p01;
      fitAgg['0-1'].obs += r.actualKey === '0-1' ? 1 : 0;
    }
    const SHRINK_PRIOR_SUM = 20; // Empirical Bayes shrinkage toward multiplier 1.0
    for (const k of LOW_SCORE_KEYS) {
      const predSum = fitAgg[k].pred;
      const obsSum = fitAgg[k].obs;
      const ratio = (obsSum + SHRINK_PRIOR_SUM * 0.1) / (predSum + SHRINK_PRIOR_SUM * 0.1);
      fittedMultipliers[k] = Number(Math.max(0.85, Math.min(1.15, ratio)).toFixed(4));
    }
  }

  let corrApplied = false;
  let holdoutBaseLL: number | null = null;
  let holdoutCorrLL: number | null = null;
  let corrDiffMean: number | null = null;
  let corrDiffCi95: [number, number] | null = null;
  let corrReason = `Holdout sample too small (${testSplit.length}; need at least ${AUDIT_MIN_OOS_MATCHES} matches).`;

  if (testSplit.length >= AUDIT_MIN_OOS_MATCHES) {
    const diffs: number[] = [];
    let sumBase = 0;
    let sumCorr = 0;
    for (const r of testSplit) {
      const denomCorr =
        1 +
        r.p00 * (fittedMultipliers['0-0'] - 1) +
        r.p11 * (fittedMultipliers['1-1'] - 1) +
        r.p10 * (fittedMultipliers['1-0'] - 1) +
        r.p01 * (fittedMultipliers['0-1'] - 1);
      const cellMult =
        r.actualKey === '0-0' || r.actualKey === '1-1' || r.actualKey === '1-0' || r.actualKey === '0-1'
          ? fittedMultipliers[r.actualKey]
          : 1;
      const corrProb = Math.max(1e-9, (r.modelOutcomeProb * cellMult) / Math.max(0.25, denomCorr));
      const corrLL = -Math.log(corrProb);
      sumBase += r.baseLogLoss;
      sumCorr += corrLL;
      diffs.push(r.baseLogLoss - corrLL); // > 0 means correction reduced log loss
    }
    const mN = testSplit.length;
    holdoutBaseLL = Number((sumBase / mN).toFixed(4));
    holdoutCorrLL = Number((sumCorr / mN).toFixed(4));
    const meanD = diffs.reduce((s, d) => s + d, 0) / mN;
    const varD = diffs.reduce((s, d) => s + (d - meanD) ** 2, 0) / Math.max(1, mN - 1);
    const seD = Math.sqrt(varD / mN);
    const lo = Number((meanD - 1.96 * seD).toFixed(5));
    const hi = Number((meanD + 1.96 * seD).toFixed(5));
    corrDiffMean = Number(meanD.toFixed(5));
    corrDiffCi95 = [lo, hi];
    if (lo > 0) {
      corrApplied = true;
      corrReason = `Applied: out-of-sample log-loss improvement +${corrDiffMean.toFixed(5)} with 95% CI [${lo.toFixed(5)}, ${hi.toFixed(5)}] > 0.`;
    } else {
      corrApplied = false;
      corrReason = `Not applied: 95% CI lower bound (${lo.toFixed(5)}) is not strictly > 0; base Dixon-Coles matrix kept.`;
    }
  }

  const audit: CorrectScoreBackgroundAudit = {
    generatedAt: new Date().toISOString(),
    status: 'ready',
    sampleSize: n,
    leaguesEvaluated: leagueTotals.size,
    modelLogLoss: Number(meanModelLL.toFixed(4)),
    leagueEmpiricalLogLoss: Number(meanEmpLL.toFixed(4)),
    logLossAdvantageVsBaseline: Number(meanAdv.toFixed(4)),
    logLossAdvantageCi95: advCi95,
    lowScoreCalibration,
    correctionEval: {
      holdoutSampleSize: testSplit.length,
      baseMatrixLogLoss: holdoutBaseLL,
      correctedMatrixLogLoss: holdoutCorrLL,
      logLossImprovement: corrDiffMean,
      improvementCi95: corrDiffCi95,
      applied: corrApplied,
      reason: corrReason,
      multipliers: corrApplied
        ? fittedMultipliers
        : { '0-0': 1, '1-1': 1, '1-0': 1, '0-1': 1 },
    },
  };

  await serverCache.set(cacheKey, audit, AUDIT_CACHE_TTL_SEC);
  return audit;
}

export async function getActiveDrawLowScoreCorrection(): Promise<DrawLowScoreCorrection> {
  try {
    const audit = await computeCorrectScoreBackgroundAudit();
    if (audit.correctionEval.applied) {
      return {
        applied: true,
        multipliers: audit.correctionEval.multipliers,
      };
    }
  } catch {
    // Non-fatal fallback to identity Dixon-Coles matrix
  }
  return IDENTITY_CORRECTION;
}

/**
 * Pure slate evaluator (also directly unit-testable with synthetic fixtures/stats).
 */
export function evaluateCorrectScoreSlate(params: {
  fixtures: Fixture[];
  pickBundles: Map<string, StoredFootballPickBundle>;
  correction?: DrawLowScoreCorrection;
  day: MarketFinderDay;
  league?: string;
  sort?: CorrectScoreSort;
  q?: string;
  page?: number;
  pageSize?: number;
  scorecard: CorrectScoreScorecard;
  nowMs?: number;
}): CorrectScoreResponse {
  const nowMs = params.nowMs ?? Date.now();
  const day = params.day;
  const requestedLeague = String(params.league || 'ALL').trim();
  const leagueFilterLower =
    requestedLeague && requestedLeague.toUpperCase() !== 'ALL'
      ? requestedLeague.toLowerCase()
      : 'ALL';
  const sort: CorrectScoreSort = params.sort === 'top_score' ? 'top_score' : 'kickoff';
  const searchQuery = String(params.q || '').trim();
  const qLower = searchQuery.toLowerCase();
  const pageSize = Math.max(1, Math.min(50, Math.floor(params.pageSize || 20)));
  const rawPage = Math.max(1, Math.floor(params.page || 1));

  // Build matrices for every upcoming fixture that has a valid score matrix (zero gating)
  const allRows: CorrectScoreMatchRow[] = [];
  const leagueMap = new Map<string, MarketFinderLeagueOption>();

  for (const fixture of params.fixtures) {
    const bundle = params.pickBundles.get(fixture.id);
    if (bundle?.isHidden || bundle?.voidedReason) continue;

    const matrixParams = resolveUpcomingFixtureMatrixParams(fixture, bundle);
    if (!matrixParams) continue;

    const summary = computeCorrectScoreMatrix({
      lambda: matrixParams.lambda,
      mu: matrixParams.mu,
      rho: matrixParams.rho,
      correction: params.correction,
    });

    const compId = getFixtureCanonicalCompetitionId(fixture).toLowerCase();
    const compCode = cleanDisplayText(fixture.competition?.code || compId.toUpperCase());
    const compName = cleanDisplayText(
      CANONICAL_COMPETITIONS_CATALOG[compId]?.name || fixture.competition?.name || compCode
    );
    const homeClean = cleanDisplayText(displayName(fixture.homeTeam));
    const awayClean = cleanDisplayText(displayName(fixture.awayTeam));

    const existingLg = leagueMap.get(compId);
    if (existingLg) existingLg.fixtureCount += 1;
    else leagueMap.set(compId, { id: compId, code: compCode, name: compName, fixtureCount: 1 });

    allRows.push({
      fixtureId: fixture.id,
      homeTeamId: fixture.homeTeam.id,
      awayTeamId: fixture.awayTeam.id,
      homeTeamName: homeClean,
      awayTeamName: awayClean,
      homeTeamAbbr: fixture.homeTeam.shortName || fixture.homeTeam.tla,
      awayTeamAbbr: fixture.awayTeam.shortName || fixture.awayTeam.tla,
      homeCrestUrl: fixture.homeTeam.crestUrl,
      awayCrestUrl: fixture.awayTeam.crestUrl,
      competitionId: compId,
      competitionCode: compCode,
      competitionName: compName,
      kickoffTime: fixture.kickoffTime,
      top3: summary.top3,
      top6: summary.top6,
      top1Probability: summary.top1Probability,
      oneInN: summary.oneInN,
      impliedResult: summary.impliedResult,
      impliedTotalGoals: summary.impliedTotalGoals,
      expectedGoals: summary.expectedGoals,
      plainSummaryLine: summary.plainSummaryLine,
      correctionApplied: summary.correctionApplied,
    });
  }

  const availableLeagues = Array.from(leagueMap.values()).sort(
    (a, b) => b.fixtureCount - a.fixtureCount || a.name.localeCompare(b.name)
  );

  // Apply League & Search filters (NO tier, threshold, abstain, or per-league caps)
  const filtered = allRows.filter((row) => {
    if (
      leagueFilterLower !== 'ALL' &&
      row.competitionId !== leagueFilterLower &&
      row.competitionCode.toLowerCase() !== leagueFilterLower
    ) {
      return false;
    }
    if (qLower) {
      const matchesQuery = [
        row.homeTeamName,
        row.awayTeamName,
        row.homeTeamAbbr || '',
        row.awayTeamAbbr || '',
        row.competitionName,
        row.competitionCode,
      ].some((v) => v.toLowerCase().includes(qLower));
      if (!matchesQuery) return false;
    }
    return true;
  });

  // Sort: kickoff ascending by default, or top_score descending
  filtered.sort((a, b) => {
    if (sort === 'top_score') {
      if (Math.abs(b.top1Probability - a.top1Probability) > 1e-9) {
        return b.top1Probability - a.top1Probability;
      }
      return Date.parse(a.kickoffTime) - Date.parse(b.kickoffTime);
    }
    const ka = Date.parse(a.kickoffTime);
    const kb = Date.parse(b.kickoffTime);
    if (ka !== kb) return ka - kb;
    return b.top1Probability - a.top1Probability;
  });

  const totalRows = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.max(1, Math.min(rawPage, totalPages));
  const start = (page - 1) * pageSize;
  const pagedRows = filtered.slice(start, start + pageSize);

  const dayLabel =
    day === 'tomorrow' ? 'tomorrow' : day === 'next7' ? 'in the next 7 days' : 'today';
  const summaryLine = `${allRows.length} ${
    allRows.length === 1 ? 'match' : 'matches'
  } ${dayLabel} with score matrices${
    totalRows !== allRows.length ? `, ${totalRows} matching filters` : ''
  }`;

  const emptyMessage =
    totalRows === 0
      ? qLower
        ? `No matches match "${searchQuery}". Try clearing your search or switching day.`
        : `No upcoming matches with a score matrix ${dayLabel}.`
      : null;

  return {
    query: {
      day,
      league: leagueFilterLower === 'ALL' ? 'ALL' : requestedLeague,
      sort,
      q: searchQuery,
    },
    availableLeagues,
    counts: {
      windowFixtures: allRows.length,
      shownMatches: totalRows,
    },
    pagination: {
      page,
      pageSize,
      totalRows,
      totalPages,
    },
    scorecard: params.scorecard,
    summaryLine,
    rows: pagedRows,
    emptyMessage,
    generatedAt: new Date(nowMs).toISOString(),
  };
}

export async function queryCorrectScoreMarkets(params: {
  day?: MarketFinderDay;
  league?: string;
  sort?: CorrectScoreSort;
  q?: string;
  page?: number;
  pageSize?: number;
  nowMs?: number;
}): Promise<CorrectScoreResponse> {
  const nowMs = params.nowMs ?? Date.now();
  const day: MarketFinderDay =
    params.day === 'tomorrow'
      ? 'tomorrow'
      : params.day === 'next7'
      ? 'next7'
      : 'today';
  const sort: CorrectScoreSort = params.sort === 'top_score' ? 'top_score' : 'kickoff';
  const league = String(params.league || 'ALL').trim();
  const q = String(params.q || '').trim();
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.pageSize) || 20)));

  const cacheKey = [
    'correct_score',
    'v1',
    day,
    league.toLowerCase(),
    sort,
    q.toLowerCase(),
    page,
    pageSize,
  ].join(':');
  const cached = await serverCache.get<CorrectScoreResponse>(cacheKey);
  if (cached) return cached;

  const [upcomingFixtures, correction] = await Promise.all([
    loadUpcomingWindowFootballFixtures(day, nowMs),
    getActiveDrawLowScoreCorrection(),
  ]);

  const fixtureIds = upcomingFixtures.map((f) => f.id);
  const [pickBundles, scorecard] = await Promise.all([
    fixtureIds.length > 0
      ? loadStoredFootballPicksBatch(fixtureIds)
      : Promise.resolve(new Map<string, StoredFootballPickBundle>()),
    loadCorrectScoreScorecard(correction),
  ]);

  // Preload historical matches for fixtures in this window so getFixtureStatistics has full team strength
  if (upcomingFixtures.length > 0) {
    try {
      await matchesStore.preloadForFixtures(upcomingFixtures);
    } catch {
      // Non-fatal; resolveUpcomingFixtureMatrixParams falls back to stored bundle/serverStats
    }
  }

  const response = evaluateCorrectScoreSlate({
    fixtures: upcomingFixtures,
    pickBundles,
    correction,
    day,
    league,
    sort,
    q,
    page,
    pageSize,
    scorecard,
    nowMs,
  });

  if (upcomingFixtures.length > 0) {
    await serverCache.set(cacheKey, response, CORRECT_SCORE_CACHE_TTL_SEC);
  }
  return response;
}
