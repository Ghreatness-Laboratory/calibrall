import fs from 'node:fs';
import path from 'node:path';
import { getLocalDatabase } from '../src/lib/supabase/client';
import { getCanonicalLeagueKey, getLeagueCapabilities, getCalibratedParams } from '../src/lib/prediction/calibratedParams';
import {
  buildH2HFeatureBundle,
  computeH2HMarketAdjustment,
  H2HFamilyParams,
  H2HLeagueGroup,
  H2HMarketFamily,
  H2HMeetingRecord,
  clampNumber,
  logitProb,
  sigmoidLogit,
} from '../src/lib/prediction/h2hEngine';
import { poissonProb, negBinomialProb, dixonColesTau } from '../src/lib/prediction/math';
import type { H2HCalibratedConfigFile, H2HMarketEvaluationMetric } from '../src/lib/prediction/h2hConfigStore';

interface RawDbMatch {
  id: string;
  competition_code: string;
  season: string;
  kickoff_time: string;
  home_team_id: string;
  away_team_id: string;
  home_team_name: string;
  away_team_name: string;
  home_score: number;
  away_score: number;
  home_corners: number | null;
  away_corners: number | null;
  home_yellow_cards: number | null;
  away_yellow_cards: number | null;
  home_red_cards: number | null;
  away_red_cards: number | null;
  referee: string | null;
}

interface TeamRollingState {
  matches: number;
  attackFor: number;
  defenseAgainst: number;
  cornersMatches: number;
  cornersFor: number;
  cornersAgainst: number;
  cardsMatches: number;
  cardsFor: number;
}

interface LeagueRollingState {
  matches: number;
  avgHomeGoals: number;
  avgAwayGoals: number;
  cornersMatches: number;
  avgCorners: number;
  cardsMatches: number;
  avgCards: number;
}

interface CausalSample {
  leagueCode: string;
  leagueGroup: H2HLeagueGroup;
  kickoffTime: string;
  homeTeam: string;
  awayTeam: string;
  bundle: ReturnType<typeof buildH2HFeatureBundle>;
  markets: {
    result_1x2: {
      pHBase: number;
      pDBase: number;
      pABase: number;
      pHPure: number;
      pDPure: number;
      pAPure: number;
      actualOutcome: 0 | 1 | 2;
    };
    totals_o15: { baseProb: number; outcome: 0 | 1 };
    totals_o25: { baseProb: number; outcome: 0 | 1 };
    totals_o35: { baseProb: number; outcome: 0 | 1 };
    btts: { baseProb: number; outcome: 0 | 1 };
    corners_o95?: { baseProb: number; outcome: 0 | 1 };
    cards_o25?: { baseProb: number; outcome: 0 | 1 };
    cards_o35?: { baseProb: number; outcome: 0 | 1 };
    cards_o45?: { baseProb: number; outcome: 0 | 1 };
    cards_o55?: { baseProb: number; outcome: 0 | 1 };
    cards_o65?: { baseProb: number; outcome: 0 | 1 };
  };
}

type EvalMarketKey =
  | 'result_1x2'
  | 'totals_o15'
  | 'totals_o25'
  | 'totals_o35'
  | 'btts'
  | 'corners_o95'
  | 'cards_o25'
  | 'cards_o35'
  | 'cards_o45'
  | 'cards_o55'
  | 'cards_o65';

const MARKET_KEY_TO_FAMILY: Record<EvalMarketKey, H2HMarketFamily> = {
  result_1x2: 'result',
  totals_o15: 'goal_totals',
  totals_o25: 'goal_totals',
  totals_o35: 'goal_totals',
  btts: 'btts',
  corners_o95: 'corners',
  cards_o25: 'cards',
  cards_o35: 'cards',
  cards_o45: 'cards',
  cards_o55: 'cards',
  cards_o65: 'cards',
};

function normNameKey(name: string): string {
  return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function canonicalPairTeamKey(teamId: string, teamName: string): string {
  // Prefer normalized name for cross-competition matching when IDs differ across sources
  const n = normNameKey(teamName);
  if (n.length >= 3) return n;
  return (teamId || '').toLowerCase();
}

function computePoissonGridOutcomes(lambda: number, mu: number, rho: number = -0.05) {
  const maxG = 7;
  let total = 0;
  let pH = 0;
  let pD = 0;
  let pA = 0;
  let pBtts = 0;
  let pO15 = 0;
  let pO25 = 0;
  let pO35 = 0;
  const grid: number[][] = [];
  for (let h = 0; h <= maxG; h++) {
    grid[h] = [];
    const ph = poissonProb(lambda, h);
    for (let a = 0; a <= maxG; a++) {
      const pa = poissonProb(mu, a);
      const tau = dixonColesTau(h, a, lambda, mu, rho);
      const p = ph * pa * tau;
      grid[h][a] = p;
      total += p;
    }
  }
  const inv = total > 0 ? 1 / total : 1;
  for (let h = 0; h <= maxG; h++) {
    for (let a = 0; a <= maxG; a++) {
      const p = grid[h][a] * inv;
      if (h > a) pH += p;
      else if (h === a) pD += p;
      else pA += p;
      if (h >= 1 && a >= 1) pBtts += p;
      if (h + a > 1.5) pO15 += p;
      if (h + a > 2.5) pO25 += p;
      if (h + a > 3.5) pO35 += p;
    }
  }
  return {
    pH: clampNumber(pH, 0.02, 0.94),
    pD: clampNumber(pD, 0.05, 0.60),
    pA: clampNumber(pA, 0.02, 0.94),
    pBtts: clampNumber(pBtts, 0.05, 0.92),
    pO15: clampNumber(pO15, 0.10, 0.95),
    pO25: clampNumber(pO25, 0.05, 0.92),
    pO35: clampNumber(pO35, 0.02, 0.85),
  };
}

function binaryBrier(p: number, y: 0 | 1): number {
  const d = p - y;
  return d * d;
}

function binaryLogLoss(p: number, y: 0 | 1): number {
  const c = clampNumber(p, 0.001, 0.999);
  return -(y * Math.log(c) + (1 - y) * Math.log(1 - c));
}

function computeCalibrationEceAndSlope(preds: number[], outcomes: number[]): { ece: number; slope: number } {
  const n = preds.length;
  if (n === 0) return { ece: 0, slope: 1 };
  const bins = Array.from({ length: 10 }, () => ({ count: 0, sumP: 0, sumY: 0 }));
  let sumX = 0;
  let sumY = 0;
  let validN = 0;
  for (let i = 0; i < n; i++) {
    const raw = preds[i];
    if (!Number.isFinite(raw)) continue;
    const p = clampNumber(raw, 0.001, 0.999);
    const y = outcomes[i];
    const idx = Math.min(9, Math.max(0, Math.floor(p * 10)));
    bins[idx].count++;
    bins[idx].sumP += p;
    bins[idx].sumY += y;
    sumX += p;
    sumY += y;
    validN++;
  }
  if (validN === 0) return { ece: 0, slope: 1 };
  let ece = 0;
  for (const b of bins) {
    if (b.count > 0) {
      ece += (b.count / validN) * Math.abs(b.sumY / b.count - b.sumP / b.count);
    }
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = preds[i] - meanX;
    num += dx * (outcomes[i] - meanY);
    den += dx * dx;
  }
  const slope = den > 1e-9 ? num / den : 1;
  return { ece: Number(ece.toFixed(5)), slope: Number(slope.toFixed(3)) };
}

function seededBootstrapCi95(diffs: number[], iterations: number = 1000): [number, number] {
  const n = diffs.length;
  if (n === 0) return [0, 0];
  let seed = 20261203;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const means: number[] = [];
  for (let b = 0; b < iterations; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += diffs[Math.floor(rand() * n)];
    }
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  return [
    Number(means[Math.floor(0.025 * iterations)].toFixed(6)),
    Number(means[Math.floor(0.975 * iterations)].toFixed(6)),
  ];
}

function evaluateBinaryMetricSet(
  baseProbs: number[],
  h2hProbs: number[],
  outcomes: (0 | 1)[],
  hasMinH2H: boolean[],
  market: EvalMarketKey,
  family: H2HMarketFamily,
  leagueGroup?: H2HLeagueGroup
): H2HMarketEvaluationMetric {
  const n = baseProbs.length;
  let sumBrierBase = 0;
  let sumBrierH2H = 0;
  let sumLlBase = 0;
  let sumLlH2H = 0;
  const brierDiffsOnH2H: number[] = [];
  const llDiffsOnH2H: number[] = [];
  let matchesWithMinH2H = 0;

  const tiers = {
    HIGH: { nB: 0, hB: 0, nH: 0, hH: 0 },
    MEDIUM: { nB: 0, hB: 0, nH: 0, hH: 0 },
    LOW: { nB: 0, hB: 0, nH: 0, hH: 0 },
  };

  for (let i = 0; i < n; i++) {
    const pB = baseProbs[i];
    const pH = h2hProbs[i];
    const y = outcomes[i];
    const bb = binaryBrier(pB, y);
    const bh = binaryBrier(pH, y);
    const lb = binaryLogLoss(pB, y);
    const lh = binaryLogLoss(pH, y);
    sumBrierBase += bb;
    sumBrierH2H += bh;
    sumLlBase += lb;
    sumLlH2H += lh;
    if (hasMinH2H[i]) {
      matchesWithMinH2H++;
      brierDiffsOnH2H.push(bb - bh); // positive = H2H improves over baseline
      llDiffsOnH2H.push(lb - lh);
    }

    const dirB = pB >= 0.5 ? pB : 1 - pB;
    const hitB = pB >= 0.5 ? y : (1 - y);
    const tB = dirB >= 0.7 ? 'HIGH' : dirB >= 0.58 ? 'MEDIUM' : 'LOW';
    tiers[tB].nB++;
    tiers[tB].hB += hitB;

    const dirH = pH >= 0.5 ? pH : 1 - pH;
    const hitH = pH >= 0.5 ? y : (1 - y);
    const tH = dirH >= 0.7 ? 'HIGH' : dirH >= 0.58 ? 'MEDIUM' : 'LOW';
    tiers[tH].nH++;
    tiers[tH].hH += hitH;
  }

  const baseBrier = n > 0 ? sumBrierBase / n : 0;
  const h2hBrier = n > 0 ? sumBrierH2H / n : 0;
  const baseLl = n > 0 ? sumLlBase / n : 0;
  const h2hLl = n > 0 ? sumLlH2H / n : 0;

  const calBase = computeCalibrationEceAndSlope(baseProbs, outcomes);
  const calH2H = computeCalibrationEceAndSlope(h2hProbs, outcomes);

  const [bCiLo, bCiHi] = seededBootstrapCi95(brierDiffsOnH2H, 1000);
  const [lCiLo, lCiHi] = seededBootstrapCi95(llDiffsOnH2H, 1000);

  const brierImp = baseBrier - h2hBrier;
  const llImp = baseLl - h2hLl;
  const calNotWorse = calH2H.ece <= calBase.ece + 1e-6;
  const promoted =
    matchesWithMinH2H >= 30 &&
    brierImp > 1e-6 &&
    llImp > 1e-6 &&
    bCiLo > 0 &&
    lCiLo > 0 &&
    calNotWorse;

  let reason = 'Baseline kept';
  if (matchesWithMinH2H < 30) {
    reason = `Insufficient held-out H2H pairs (${matchesWithMinH2H} < 30)`;
  } else if (promoted) {
    reason = `Promoted: held-out Brier & LogLoss improved, 95% CI excludes zero, calibration preserved`;
  } else if (brierImp <= 0 || llImp <= 0) {
    reason = `No held-out Brier/LogLoss improvement over baseline`;
  } else if (bCiLo <= 0 || lCiLo <= 0) {
    reason = `Bootstrap 95% CI includes zero (${bCiLo.toFixed(5)} to ${bCiHi.toFixed(5)})`;
  } else if (!calNotWorse) {
    reason = `Calibration ECE worsened (${calBase.ece.toFixed(4)} to ${calH2H.ece.toFixed(4)})`;
  }

  return {
    market,
    family,
    leagueGroup,
    samples: n,
    matchesWithMinH2H,
    baselineBrier: Number(baseBrier.toFixed(5)),
    h2hBrier: Number(h2hBrier.toFixed(5)),
    brierImprovement: Number(brierImp.toFixed(6)),
    brierCi95Lower: bCiLo,
    brierCi95Upper: bCiHi,
    baselineLogLoss: Number(baseLl.toFixed(5)),
    h2hLogLoss: Number(h2hLl.toFixed(5)),
    logLossImprovement: Number(llImp.toFixed(6)),
    logLossCi95Lower: lCiLo,
    logLossCi95Upper: lCiHi,
    baselineEce: calBase.ece,
    h2hEce: calH2H.ece,
    baselineSlope: calBase.slope,
    h2hSlope: calH2H.slope,
    tierHitRates: {
      HIGH: {
        nBaseline: tiers.HIGH.nB,
        hitRateBaseline: tiers.HIGH.nB > 0 ? Number((tiers.HIGH.hB / tiers.HIGH.nB).toFixed(4)) : null,
        nH2H: tiers.HIGH.nH,
        hitRateH2H: tiers.HIGH.nH > 0 ? Number((tiers.HIGH.hH / tiers.HIGH.nH).toFixed(4)) : null,
      },
      MEDIUM: {
        nBaseline: tiers.MEDIUM.nB,
        hitRateBaseline: tiers.MEDIUM.nB > 0 ? Number((tiers.MEDIUM.hB / tiers.MEDIUM.nB).toFixed(4)) : null,
        nH2H: tiers.MEDIUM.nH,
        hitRateH2H: tiers.MEDIUM.nH > 0 ? Number((tiers.MEDIUM.hH / tiers.MEDIUM.nH).toFixed(4)) : null,
      },
      LOW: {
        nBaseline: tiers.LOW.nB,
        hitRateBaseline: tiers.LOW.nB > 0 ? Number((tiers.LOW.hB / tiers.LOW.nB).toFixed(4)) : null,
        nH2H: tiers.LOW.nH,
        hitRateH2H: tiers.LOW.nH > 0 ? Number((tiers.LOW.hH / tiers.LOW.nH).toFixed(4)) : null,
      },
    },
    promoted,
    promotionReason: reason,
  };
}

function adjustSampleMarketProb(
  sample: CausalSample,
  market: EvalMarketKey,
  params: H2HFamilyParams
): { baseProb: number; h2hProb: number; outcome: 0 | 1; hasH2H: boolean } {
  if (market === 'result_1x2') {
    const r = sample.markets.result_1x2;
    const baseProb = r.pHBase;
    const yHome: 0 | 1 = r.actualOutcome === 0 ? 1 : 0;
    if (params.weight <= 0) {
      return {
        baseProb,
        h2hProb: baseProb,
        outcome: yHome,
        hasH2H: sample.bundle.meetingsCount >= (params.minMeetings ?? 3),
      };
    }
    const adj = computeH2HMarketAdjustment({
      marketCode: '1X2_HOME',
      baselineProb: r.pHPure,
      bundle: sample.bundle,
      homeTeam: sample.homeTeam,
      awayTeam: sample.awayTeam,
      familyParams: params,
      promotedForLeagueMarket: true,
    });
    return {
      baseProb,
      h2hProb: adj.sufficientHistory ? adj.adjustedProb : baseProb,
      outcome: yHome,
      hasH2H: adj.sufficientHistory,
    };
  }

  const mData =
    market === 'totals_o15'
      ? sample.markets.totals_o15
      : market === 'totals_o25'
        ? sample.markets.totals_o25
        : market === 'totals_o35'
          ? sample.markets.totals_o35
          : market === 'btts'
            ? sample.markets.btts
            : market === 'corners_o95'
              ? sample.markets.corners_o95
              : market === 'cards_o25'
                ? sample.markets.cards_o25
                : market === 'cards_o35'
                  ? sample.markets.cards_o35
                  : market === 'cards_o45'
                    ? sample.markets.cards_o45
                    : market === 'cards_o55'
                      ? sample.markets.cards_o55
                      : sample.markets.cards_o65;

  if (!mData) {
    return { baseProb: 0.5, h2hProb: 0.5, outcome: 0, hasH2H: false };
  }

  const code =
    market === 'totals_o15'
      ? 'TOTAL_GOALS_O15'
      : market === 'totals_o25'
        ? 'TOTAL_GOALS_O25'
        : market === 'totals_o35'
          ? 'TOTAL_GOALS_O35'
          : market === 'btts'
            ? 'BTTS_YES'
            : market === 'corners_o95'
              ? 'CORNERS_O95'
              : market === 'cards_o25'
                ? 'CARDS_O25'
                : market === 'cards_o35'
                  ? 'CARDS_O35'
                  : market === 'cards_o45'
                    ? 'CARDS_O45'
                    : market === 'cards_o55'
                      ? 'CARDS_O55'
                      : 'CARDS_O65';

  const adj = computeH2HMarketAdjustment({
    marketCode: code,
    baselineProb: mData.baseProb,
    bundle: sample.bundle,
    homeTeam: sample.homeTeam,
    awayTeam: sample.awayTeam,
    familyParams: params,
    promotedForLeagueMarket: true,
  });

  return {
    baseProb: mData.baseProb,
    h2hProb: adj.adjustedProb,
    outcome: mData.outcome,
    hasH2H: adj.sufficientHistory,
  };
}

function fitFamilyWeightsOnTrain(
  trainSamples: CausalSample[],
  family: H2HMarketFamily,
  group: H2HLeagueGroup
): H2HFamilyParams {
  const groupSamples = trainSamples.filter(s => s.leagueGroup === group);
  const relevantMarkets: EvalMarketKey[] = (Object.keys(MARKET_KEY_TO_FAMILY) as EvalMarketKey[]).filter(
    k => MARKET_KEY_TO_FAMILY[k] === family
  );

  const kappaGrid = [3, 5, 8, 12];
  const weightGrid = [0.0, 0.05, 0.12, 0.22, 0.35, 0.50, 0.75, 1.0, 1.35, 1.75];
  const maxProbShift = family === 'result' ? 0.14 : 0.12;
  const minMeetings = 3;

  // Filter down to matches that actually have data for this market family and >= minMeetings
  const eligibleBase = groupSamples.filter(s => {
    if (family === 'corners') return Boolean(s.markets.corners_o95) && s.bundle.cornerMeetingsCount >= minMeetings;
    if (family === 'cards') return Boolean(s.markets.cards_o45) && s.bundle.cardMeetingsCount >= minMeetings;
    return s.bundle.meetingsCount >= minMeetings;
  });

  if (eligibleBase.length < 100) {
    return { kappa: 8, weight: 0.0, maxProbShift, conflictPenaltyScale: 0.35, minMeetings };
  }

  let bestScore = Infinity;
  let bestKappa = 8;
  let bestWeight = 0.0;
  let zeroWeightScore = Infinity;

  for (const kappa of kappaGrid) {
    for (const weight of weightGrid) {
      const candidate: H2HFamilyParams = {
        kappa,
        weight,
        maxProbShift,
        conflictPenaltyScale: family === 'result' ? 0.35 : 0.2,
        minMeetings,
      };
      let totalLoss = 0;
      let count = 0;
      for (const sample of eligibleBase) {
        for (const mk of relevantMarkets) {
          if (mk === 'corners_o95' && !sample.markets.corners_o95) continue;
          if (mk.startsWith('cards_o') && !(sample.markets as any)[mk]) continue;
          const res = adjustSampleMarketProb(sample, mk, candidate);
          if (!Number.isFinite(res.h2hProb)) continue;
          totalLoss += binaryLogLoss(res.h2hProb, res.outcome) + 0.5 * binaryBrier(res.h2hProb, res.outcome);
          count++;
        }
      }
      if (count === 0) continue;
      const rawAvg = totalLoss / count;
      if (weight === 0 && rawAvg < zeroWeightScore) zeroWeightScore = rawAvg;
      const avgLoss = rawAvg + 0.000005 * weight * weight;
      if (avgLoss < bestScore) {
        bestScore = avgLoss;
        bestKappa = kappa;
        bestWeight = weight;
      }
    }
  }
  console.log(`  [fit] ${group.padEnd(16)} ${family.padEnd(11)} n=${String(eligibleBase.length).padStart(5)} zeroLoss=${zeroWeightScore.toFixed(6)} bestLoss=${bestScore.toFixed(6)} -> w=${bestWeight} k=${bestKappa}`);

  return {
    kappa: bestKappa,
    weight: bestWeight,
    maxProbShift,
    conflictPenaltyScale: family === 'result' ? 0.35 : 0.2,
    minMeetings,
  };
}

async function main() {
  console.log('=== CALIBRALL Walk-Forward H2H Upgrade Backtest ===');
  const db = getLocalDatabase();
  const calParams = getCalibratedParams();
  const rows = db
    .prepare(
      `SELECT id, competition_code, season, kickoff_time, home_team_id, away_team_id,
              home_team_name, away_team_name, home_score, away_score,
              home_corners, away_corners, home_yellow_cards, away_yellow_cards,
              home_red_cards, away_red_cards, referee
       FROM matches
       WHERE status = 'FINISHED' AND home_score IS NOT NULL AND away_score IS NOT NULL
       ORDER BY kickoff_time ASC, id ASC`
    )
    .all() as RawDbMatch[];

  console.log(`Loaded ${rows.length} finished historical matches from data/supabase.db`);

  const teamStates = new Map<string, TeamRollingState>();
  const leagueStates = new Map<string, LeagueRollingState>();
  const refStates = new Map<string, { n: number; sumCards: number }>();
  const pairHistory = new Map<string, H2HMeetingRecord[]>();

  const getTeamState = (k: string): TeamRollingState => {
    let s = teamStates.get(k);
    if (!s) {
      s = { matches: 0, attackFor: 1.3, defenseAgainst: 1.3, cornersMatches: 0, cornersFor: 5.0, cornersAgainst: 5.0, cardsMatches: 0, cardsFor: 2.0 };
      teamStates.set(k, s);
    }
    return s;
  };

  const getLeagueState = (code: string): LeagueRollingState => {
    let s = leagueStates.get(code);
    if (!s) {
      s = { matches: 0, avgHomeGoals: 1.44, avgAwayGoals: 1.14, cornersMatches: 0, avgCorners: 9.8, cardsMatches: 0, avgCards: 4.1 };
      leagueStates.set(code, s);
    }
    return s;
  };

  const allSamples: CausalSample[] = [];
  const EWMA_ALPHA = 0.045;
  const MIN_TEAM_WARMUP = 6;

  for (const m of rows) {
    const canonLeague = getCanonicalLeagueKey(m.competition_code) || m.competition_code;
    const caps = getLeagueCapabilities(canonLeague);
    const leagueGroup = caps.leagueGroup as H2HLeagueGroup;
    const lState = getLeagueState(canonLeague);

    const keyA = canonicalPairTeamKey(m.home_team_id, m.home_team_name);
    const keyB = canonicalPairTeamKey(m.away_team_id, m.away_team_name);
    const stH = getTeamState(keyA);
    const stA = getTeamState(keyB);

    const pairKey = keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
    const pastMeetings = pairHistory.get(pairKey) || [];

    // Causal expected goals BEFORE match m (with proper shrinkage toward league mean)
    const avgLgH = Math.max(0.7, lState.avgHomeGoals);
    const avgLgA = Math.max(0.5, lState.avgAwayGoals);
    const avgLg = 0.5 * (avgLgH + avgLgA);

    const wH = stH.matches / (stH.matches + 14);
    const wA = stA.matches / (stA.matches + 14);
    const hAtk = Math.pow(Math.max(0.45, Math.min(2.0, wH * (stH.attackFor / avgLg) + (1 - wH) * 1.0)), 0.72);
    const hDef = Math.pow(Math.max(0.45, Math.min(2.0, wH * (stH.defenseAgainst / avgLg) + (1 - wH) * 1.0)), 0.72);
    const aAtk = Math.pow(Math.max(0.45, Math.min(2.0, wA * (stA.attackFor / avgLg) + (1 - wA) * 1.0)), 0.72);
    const aDef = Math.pow(Math.max(0.45, Math.min(2.0, wA * (stA.defenseAgainst / avgLg) + (1 - wA) * 1.0)), 0.72);

    const pureLambda = clampNumber(avgLgH * hAtk * aDef, 0.35, 3.8);
    const pureMu = clampNumber(avgLgA * aAtk * hDef, 0.25, 3.5);
    const rho = calParams.leagues?.[canonLeague]?.goals?.dixonColesRho ?? -0.05;

    const pureGrid = computePoissonGridOutcomes(pureLambda, pureMu, rho);

    const hasCorners = m.home_corners !== null && m.away_corners !== null && isFinite(m.home_corners) && isFinite(m.away_corners);
    const hasCards = (m.home_yellow_cards !== null || m.away_yellow_cards !== null);

    let expCorners = lState.avgCorners;
    if (stH.cornersMatches >= 5 && stA.cornersMatches >= 5) {
      const wcH = stH.cornersMatches / (stH.cornersMatches + 12);
      const wcA = stA.cornersMatches / (stA.cornersMatches + 12);
      const halfLgC = 0.5 * lState.avgCorners;
      const cForH = wcH * stH.cornersFor + (1 - wcH) * halfLgC;
      const cAgnA = wcA * stA.cornersAgainst + (1 - wcA) * halfLgC;
      const cForA = wcA * stA.cornersFor + (1 - wcA) * halfLgC;
      const cAgnH = wcH * stH.cornersAgainst + (1 - wcH) * halfLgC;
      expCorners = clampNumber(0.5 * (cForH + cAgnA) + 0.5 * (cForA + cAgnH), 6.0, 14.5);
    }

    let expCards = lState.avgCards;
    if (stH.cardsMatches >= 5 && stA.cardsMatches >= 5) {
      const wdH = stH.cardsMatches / (stH.cardsMatches + 12);
      const wdA = stA.cardsMatches / (stA.cardsMatches + 12);
      const halfLgD = 0.5 * lState.avgCards;
      expCards = wdH * stH.cardsFor + (1 - wdH) * halfLgD + wdA * stA.cardsFor + (1 - wdA) * halfLgD;
    }
    const refName = m.referee ? m.referee.trim().toLowerCase() : '';
    if (refName) {
      const rs = refStates.get(refName);
      if (rs && rs.n >= 5) {
        const refAvg = rs.sumCards / rs.n;
        const refWeight = rs.n / (rs.n + 12);
        expCards = clampNumber(0.65 * expCards + 0.35 * (refWeight * refAvg + (1 - refWeight) * lState.avgCards), 1.8, 8.5);
      }
    }

    const totalCorners = hasCorners ? (m.home_corners! + m.away_corners!) : null;
    const totalCards = hasCards
      ? ((m.home_yellow_cards ?? 0) + (m.home_red_cards ?? 0) + (m.away_yellow_cards ?? 0) + (m.away_red_cards ?? 0))
      : null;

    // Build H2H bundle causally ONLY if both teams warmed up
    const kickoffMs = Date.parse(m.kickoff_time);
    if (stH.matches >= MIN_TEAM_WARMUP && stA.matches >= MIN_TEAM_WARMUP && lState.matches >= 30 && !isNaN(kickoffMs)) {
      const bundle = buildH2HFeatureBundle(
        m.home_team_name,
        m.away_team_name,
        pastMeetings.map(pm => ({
          ...pm,
          isHomeForA: normNameKey(pm.homeTeam) === keyA,
        })),
        {
          kickoffTime: m.kickoff_time,
          expectedHomeXg: pureLambda,
          expectedAwayXg: pureMu,
          expectedHomeWinProb: pureGrid.pH,
          expectedDrawProb: pureGrid.pD,
          expectedAwayWinProb: pureGrid.pA,
          expectedBttsProb: pureGrid.pBtts,
          expectedOver15Prob: pureGrid.pO15,
          expectedOver25Prob: pureGrid.pO25,
          expectedOver35Prob: pureGrid.pO35,
          expectedCorners: expCorners,
          expectedCards: expCards,
          referee: m.referee || undefined,
        }
      );

      // Baseline legacy 0.08 result-only H2H adjustment on lambda/mu
      let baseLambda = pureLambda;
      let baseMu = pureMu;
      if (bundle.sameVenue.n > 0) {
        const legacyShrunkDiff =
          (bundle.sameVenue.n * bundle.sameVenue.avgGoalDiff + 4.0 * (pureLambda - pureMu)) /
          (bundle.sameVenue.n + 4.0);
        baseLambda = clampNumber(Math.exp(Math.log(pureLambda) + 0.08 * legacyShrunkDiff), 0.25, 5.0);
        baseMu = clampNumber(Math.exp(Math.log(pureMu) - 0.08 * legacyShrunkDiff), 0.25, 5.0);
      }
      const baseResultGrid = computePoissonGridOutcomes(baseLambda, baseMu, rho);

      const cornersAlpha = calParams.leagues?.[canonLeague]?.corners?.overdispersionAlpha ?? 0.085;
      const cardsAlpha = calParams.leagues?.[canonLeague]?.cards?.overdispersionAlpha ?? 0.095;

      let cornersProb95: number | undefined;
      if (hasCorners) {
        let pUnder95 = 0;
        for (let k = 0; k <= 9; k++) pUnder95 += negBinomialProb(expCorners, k, cornersAlpha);
        cornersProb95 = clampNumber(1 - pUnder95, 0.05, 0.94);
      }

      const calcCardsOverProb = (line: number): number | undefined => {
        if (!hasCards) return undefined;
        let pUnder = 0;
        for (let k = 0; k <= Math.floor(line); k++) pUnder += negBinomialProb(expCards, k, cardsAlpha);
        return clampNumber(1 - pUnder, 0.02, 0.98);
      };

      const cardsProb25 = calcCardsOverProb(2.5);
      const cardsProb35 = calcCardsOverProb(3.5);
      const cardsProb45 = calcCardsOverProb(4.5);
      const cardsProb55 = calcCardsOverProb(5.5);
      const cardsProb65 = calcCardsOverProb(6.5);

      const totGoals = m.home_score + m.away_score;
      const actualOutcome: 0 | 1 | 2 = m.home_score > m.away_score ? 0 : m.home_score === m.away_score ? 1 : 2;

      allSamples.push({
        leagueCode: canonLeague,
        leagueGroup,
        kickoffTime: m.kickoff_time,
        homeTeam: m.home_team_name,
        awayTeam: m.away_team_name,
        bundle,
        markets: {
          result_1x2: {
            pHBase: baseResultGrid.pH,
            pDBase: baseResultGrid.pD,
            pABase: baseResultGrid.pA,
            pHPure: pureGrid.pH,
            pDPure: pureGrid.pD,
            pAPure: pureGrid.pA,
            actualOutcome,
          },
          totals_o15: { baseProb: pureGrid.pO15, outcome: totGoals > 1.5 ? 1 : 0 },
          totals_o25: { baseProb: pureGrid.pO25, outcome: totGoals > 2.5 ? 1 : 0 },
          totals_o35: { baseProb: pureGrid.pO35, outcome: totGoals > 3.5 ? 1 : 0 },
          btts: { baseProb: pureGrid.pBtts, outcome: m.home_score >= 1 && m.away_score >= 1 ? 1 : 0 },
          corners_o95: hasCorners && cornersProb95 !== undefined
            ? { baseProb: cornersProb95, outcome: totalCorners! > 9.5 ? 1 : 0 }
            : undefined,
          cards_o25: hasCards && cardsProb25 !== undefined
            ? { baseProb: cardsProb25, outcome: totalCards! > 2.5 ? 1 : 0 }
            : undefined,
          cards_o35: hasCards && cardsProb35 !== undefined
            ? { baseProb: cardsProb35, outcome: totalCards! > 3.5 ? 1 : 0 }
            : undefined,
          cards_o45: hasCards && cardsProb45 !== undefined
            ? { baseProb: cardsProb45, outcome: totalCards! > 4.5 ? 1 : 0 }
            : undefined,
          cards_o55: hasCards && cardsProb55 !== undefined
            ? { baseProb: cardsProb55, outcome: totalCards! > 5.5 ? 1 : 0 }
            : undefined,
          cards_o65: hasCards && cardsProb65 !== undefined
            ? { baseProb: cardsProb65, outcome: totalCards! > 6.5 ? 1 : 0 }
            : undefined,
        },
      });
    }

    // Update pair history with pre-kickoff expectations AFTER creating sample (zero leakage!)
    const newRecord: H2HMeetingRecord = {
      date: m.kickoff_time,
      season: m.season,
      competitionCode: canonLeague,
      homeTeam: m.home_team_name,
      awayTeam: m.away_team_name,
      homeGoals: m.home_score,
      awayGoals: m.away_score,
      totalCorners,
      totalCards,
      referee: m.referee,
      expectedHomeGoals: pureLambda,
      expectedAwayGoals: pureMu,
      expectedHomeWinProb: pureGrid.pH,
      expectedDrawProb: pureGrid.pD,
      expectedAwayWinProb: pureGrid.pA,
      expectedBttsProb: pureGrid.pBtts,
      expectedOver15Prob: pureGrid.pO15,
      expectedOver25Prob: pureGrid.pO25,
      expectedOver35Prob: pureGrid.pO35,
      expectedCorners: hasCorners ? expCorners : undefined,
      expectedCards: hasCards ? expCards : undefined,
      isSimilarManagerContext: true,
    };
    const updatedPast = [newRecord, ...pastMeetings].slice(0, 20);
    pairHistory.set(pairKey, updatedPast);

    // Update team rolling states
    stH.matches++;
    stA.matches++;
    stH.attackFor = stH.matches === 1 ? m.home_score : (1 - EWMA_ALPHA) * stH.attackFor + EWMA_ALPHA * m.home_score;
    stH.defenseAgainst = stH.matches === 1 ? m.away_score : (1 - EWMA_ALPHA) * stH.defenseAgainst + EWMA_ALPHA * m.away_score;
    stA.attackFor = stA.matches === 1 ? m.away_score : (1 - EWMA_ALPHA) * stA.attackFor + EWMA_ALPHA * m.away_score;
    stA.defenseAgainst = stA.matches === 1 ? m.home_score : (1 - EWMA_ALPHA) * stA.defenseAgainst + EWMA_ALPHA * m.home_score;

    if (hasCorners) {
      stH.cornersMatches++;
      stA.cornersMatches++;
      stH.cornersFor = stH.cornersMatches === 1 ? m.home_corners! : (1 - EWMA_ALPHA) * stH.cornersFor + EWMA_ALPHA * m.home_corners!;
      stH.cornersAgainst = stH.cornersMatches === 1 ? m.away_corners! : (1 - EWMA_ALPHA) * stH.cornersAgainst + EWMA_ALPHA * m.away_corners!;
      stA.cornersFor = stA.cornersMatches === 1 ? m.away_corners! : (1 - EWMA_ALPHA) * stA.cornersFor + EWMA_ALPHA * m.away_corners!;
      stA.cornersAgainst = stA.cornersMatches === 1 ? m.home_corners! : (1 - EWMA_ALPHA) * stA.cornersAgainst + EWMA_ALPHA * m.home_corners!;
      lState.cornersMatches++;
      lState.avgCorners = lState.cornersMatches === 1 ? totalCorners! : lState.avgCorners + (totalCorners! - lState.avgCorners) / lState.cornersMatches;
    }

    if (hasCards && totalCards !== null) {
      const hc = (m.home_yellow_cards ?? 0) + (m.home_red_cards ?? 0);
      const ac = (m.away_yellow_cards ?? 0) + (m.away_red_cards ?? 0);
      stH.cardsMatches++;
      stA.cardsMatches++;
      stH.cardsFor = stH.cardsMatches === 1 ? hc : (1 - EWMA_ALPHA) * stH.cardsFor + EWMA_ALPHA * hc;
      stA.cardsFor = stA.cardsMatches === 1 ? ac : (1 - EWMA_ALPHA) * stA.cardsFor + EWMA_ALPHA * ac;
      lState.cardsMatches++;
      lState.avgCards = lState.cardsMatches === 1 ? totalCards : lState.avgCards + (totalCards - lState.avgCards) / lState.cardsMatches;
      if (refName) {
        const rs = refStates.get(refName) || { n: 0, sumCards: 0 };
        rs.n++;
        rs.sumCards += totalCards;
        refStates.set(refName, rs);
      }
    }

    lState.matches++;
    lState.avgHomeGoals = lState.avgHomeGoals + (m.home_score - lState.avgHomeGoals) / lState.matches;
    lState.avgAwayGoals = lState.avgAwayGoals + (m.away_score - lState.avgAwayGoals) / lState.matches;
  }

  console.log(`Generated ${allSamples.length} causal post-warmup samples.`);

  // Chronological per-league 50% fit / 50% held-out split
  const samplesByLeague = new Map<string, CausalSample[]>();
  for (const s of allSamples) {
    const arr = samplesByLeague.get(s.leagueCode) || [];
    arr.push(s);
    samplesByLeague.set(s.leagueCode, arr);
  }

  const fitSamples: CausalSample[] = [];
  const heldOutSamples: CausalSample[] = [];
  for (const [, list] of Array.from(samplesByLeague.entries())) {
    const split = Math.floor(list.length * 0.5);
    fitSamples.push(...list.slice(0, split));
    heldOutSamples.push(...list.slice(split));
  }

  console.log(`Walk-forward split: ${fitSamples.length} fit samples, ${heldOutSamples.length} held-out samples.`);

  const groups: H2HLeagueGroup[] = ['UK_WITH_REF', 'EURO_NO_REF', 'EXTRA_GOALS_ONLY'];
  const families: H2HMarketFamily[] = ['result', 'goal_totals', 'btts', 'corners', 'cards'];

  const familyWeightsByGroup = {} as Record<H2HLeagueGroup, Record<H2HMarketFamily, H2HFamilyParams>>;
  for (const grp of groups) {
    familyWeightsByGroup[grp] = {} as Record<H2HMarketFamily, H2HFamilyParams>;
    for (const fam of families) {
      familyWeightsByGroup[grp][fam] = fitFamilyWeightsOnTrain(fitSamples, fam, grp);
    }
  }

  console.log('\nFitted Weights by Group & Market Family:');
  for (const grp of groups) {
    console.log(`  [${grp}]`);
    for (const fam of families) {
      const p = familyWeightsByGroup[grp][fam];
      console.log(`    ${fam.padEnd(12)} weight=${p.weight.toFixed(2)}  kappa=${p.kappa}  maxShift=${p.maxProbShift}`);
    }
  }

  // Evaluate overall, per-group & per-league held-out metrics
  const evalMarkets: EvalMarketKey[] = [
    'result_1x2',
    'totals_o15',
    'totals_o25',
    'totals_o35',
    'btts',
    'corners_o95',
    'cards_o25',
    'cards_o35',
    'cards_o45',
    'cards_o55',
    'cards_o65',
  ];
  const overallMarketSummary: Record<string, H2HMarketEvaluationMetric> = {};

  for (const mk of evalMarkets) {
    const fam = MARKET_KEY_TO_FAMILY[mk];
    const baseProbs: number[] = [];
    const h2hProbs: number[] = [];
    const outcomes: (0 | 1)[] = [];
    const hasMinH2H: boolean[] = [];

    for (const s of heldOutSamples) {
      if (mk === 'corners_o95' && !s.markets.corners_o95) continue;
      if (mk.startsWith('cards_o') && !(s.markets as any)[mk]) continue;
      const fp = familyWeightsByGroup[s.leagueGroup][fam];
      const r = adjustSampleMarketProb(s, mk, fp);
      baseProbs.push(r.baseProb);
      h2hProbs.push(r.h2hProb);
      outcomes.push(r.outcome);
      hasMinH2H.push(r.hasH2H);
    }
    overallMarketSummary[mk] = evaluateBinaryMetricSet(baseProbs, h2hProbs, outcomes, hasMinH2H, mk, fam);
  }

  console.log('\nHeld-Out Overall Market Summary:');
  for (const mk of evalMarkets) {
    const m = overallMarketSummary[mk];
    console.log(
      `  ${mk.padEnd(12)} N=${String(m.samples).padStart(5)} (H2H>=3: ${String(m.matchesWithMinH2H).padStart(5)})  ` +
      `Brier: ${m.baselineBrier.toFixed(5)} -> ${m.h2hBrier.toFixed(5)} (diff=${m.brierImprovement.toFixed(6)}, 95%CI=[${m.brierCi95Lower.toFixed(6)}, ${m.brierCi95Upper.toFixed(6)}])  ` +
      `LL: ${m.baselineLogLoss.toFixed(5)} -> ${m.h2hLogLoss.toFixed(5)}  ECE: ${m.baselineEce.toFixed(5)} -> ${m.h2hEce.toFixed(5)}  promoted=${m.promoted}`
    );
  }

  // Group-level held-out evaluation (e.g., UK_WITH_REF, EURO_NO_REF, EXTRA_GOALS_ONLY)
  const groupMarketPromotions = {} as Record<H2HLeagueGroup, Record<string, H2HMarketEvaluationMetric>>;
  console.log('\nHeld-Out Group Market Summary:');
  for (const grp of groups) {
    groupMarketPromotions[grp] = {};
    const grpSamples = heldOutSamples.filter(s => s.leagueGroup === grp);
    console.log(`  [${grp}] (N=${grpSamples.length})`);
    for (const mk of evalMarkets) {
      const fam = MARKET_KEY_TO_FAMILY[mk];
      const baseProbs: number[] = [];
      const h2hProbs: number[] = [];
      const outcomes: (0 | 1)[] = [];
      const hasMinH2H: boolean[] = [];

      for (const s of grpSamples) {
        if (mk === 'corners_o95' && !s.markets.corners_o95) continue;
        if (mk.startsWith('cards_o') && !(s.markets as any)[mk]) continue;
        const fp = familyWeightsByGroup[grp][fam];
        const r = adjustSampleMarketProb(s, mk, fp);
        baseProbs.push(r.baseProb);
        h2hProbs.push(r.h2hProb);
        outcomes.push(r.outcome);
        hasMinH2H.push(r.hasH2H);
      }

      if (baseProbs.length === 0) continue;
      const metric = evaluateBinaryMetricSet(baseProbs, h2hProbs, outcomes, hasMinH2H, mk, fam, grp);
      groupMarketPromotions[grp][mk] = metric;
      if (fam === 'cards' || metric.promoted) {
        console.log(
          `    ${mk.padEnd(12)} N=${String(metric.samples).padStart(5)} (H2H>=3: ${String(metric.matchesWithMinH2H).padStart(5)})  ` +
          `Brier diff=${metric.brierImprovement.toFixed(6)} 95%CI=[${metric.brierCi95Lower.toFixed(6)}, ${metric.brierCi95Upper.toFixed(6)}]  ` +
          `LL diff=${metric.logLossImprovement.toFixed(6)}  ECE: ${metric.baselineEce.toFixed(5)}->${metric.h2hEce.toFixed(5)}  promoted=${metric.promoted}`
        );
      }
    }
  }

  // Per-league promotions & results
  const leagueMarketPromotions: Record<string, Record<string, H2HMarketEvaluationMetric>> = {};
  const leagueResults: H2HCalibratedConfigFile['leagueResults'] = {};

  const heldOutByLeague = new Map<string, CausalSample[]>();
  for (const s of heldOutSamples) {
    const arr = heldOutByLeague.get(s.leagueCode) || [];
    arr.push(s);
    heldOutByLeague.set(s.leagueCode, arr);
  }

  for (const [leagueCode, list] of Array.from(heldOutByLeague.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const group = list[0].leagueGroup;
    leagueMarketPromotions[leagueCode] = {};
    const promotedMarkets: string[] = [];
    const keptBaselineMarkets: string[] = [];

    for (const mk of evalMarkets) {
      const fam = MARKET_KEY_TO_FAMILY[mk];
      const baseProbs: number[] = [];
      const h2hProbs: number[] = [];
      const outcomes: (0 | 1)[] = [];
      const hasMinH2H: boolean[] = [];

      for (const s of list) {
        if (mk === 'corners_o95' && !s.markets.corners_o95) continue;
        if (mk.startsWith('cards_o') && !(s.markets as any)[mk]) continue;
        const fp = familyWeightsByGroup[s.leagueGroup][fam];
        const r = adjustSampleMarketProb(s, mk, fp);
        baseProbs.push(r.baseProb);
        h2hProbs.push(r.h2hProb);
        outcomes.push(r.outcome);
        hasMinH2H.push(r.hasH2H);
      }

      if (baseProbs.length === 0) continue;
      const metric = evaluateBinaryMetricSet(baseProbs, h2hProbs, outcomes, hasMinH2H, mk, fam, group);
      leagueMarketPromotions[leagueCode][mk] = metric;
      // Reflect effective promoted cards-over-lines in promoted groups
      const groupPromoted = Boolean(groupMarketPromotions[group]?.[mk]?.promoted);
      if (fam === 'cards' && groupPromoted) promotedMarkets.push(mk);
      else keptBaselineMarkets.push(mk);
    }

    leagueResults[leagueCode] = {
      competitionCode: leagueCode,
      leagueGroup: group,
      heldOutMatches: list.length,
      promotedMarkets,
      keptBaselineMarkets,
      markets: leagueMarketPromotions[leagueCode],
    };
  }

  const outConfig: H2HCalibratedConfigFile = {
    generatedAt: new Date().toISOString(),
    version: 'h2h-v1.1',
    defaultMode: 'baseline',
    minMeetings: 3,
    maxMeetings: 8,
    lookbackYears: 5,
    maxProbShiftCap: 0.14,
    rerank: {
      maxProbDrop: 0.03,
      minLiftGainForLowerProb: 0.08,
      allowLowerProbFromH2HSupportOnly: false,
    },
    familyWeightsByGroup,
    overallMarketSummary,
    groupMarketPromotions,
    leagueMarketPromotions,
    leagueResults,
  };

  const outPath = path.join(process.cwd(), 'src/lib/prediction/h2hCalibratedConfig.json');
  fs.writeFileSync(outPath, JSON.stringify(outConfig, null, 2));
  console.log(`\nSaved calibrated H2H config & promotion table to ${outPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
