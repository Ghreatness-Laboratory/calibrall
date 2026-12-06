import fs from 'node:fs';
import path from 'node:path';
import { getLocalDatabase } from '../src/lib/supabase/client';

type MarketFamily = '1X2' | 'DC' | 'OU25' | 'AH';

interface MatchRow {
  id: string;
  competition_code: string;
  kickoff_date: string;
  kickoff_time: string;
  home_team_id: string;
  away_team_id: string;
  home_score: number;
  away_score: number;
}

interface OddsRow {
  match_id: string;
  market_code: string;
  selection: string;
  decimal_odds: number;
  bookmaker: string;
}

interface LegEval {
  matchId: string;
  competitionCode: string;
  kickoffDate: string;
  homeTeamId: string;
  awayTeamId: string;
  marketCode: string;
  family: MarketFamily;
  bestOdds: number;
  bestBookmaker: string;
  demarginedProb: number;
  modelProb: number;
  stackerProb: number;
  overround: number;
  outcome: number; // 1 = full win, 0 = full loss, 0.5 = AH half win, 0.25/void etc -> payout multiplier stored separately
  payoutFactor: number; // 0 = loss, 0.5 = half loss, 1.0 = push, 1 + 0.5*(odds-1) = half win, odds = full win
}

function clip(p: number, lo = 0.01, hi = 0.99): number {
  return Math.max(lo, Math.min(hi, p));
}

function logit(p: number): number {
  const c = clip(p, 1e-4, 1 - 1e-4);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

function poissonPmf(k: number, lambda: number): number {
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / fact;
}

function parseAhLine(selection: string): number | null {
  const m = String(selection || '').match(/([+-]?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const v = Number(m[1]);
  return Number.isFinite(v) ? v : null;
}

/**
 * Computes Asian Handicap payout factor for decimalOdds given actual goal diff (teamScore - oppScore) and line.
 */
function settleAhPayout(goalDiff: number, line: number, decimalOdds: number): { outcome: number; payoutFactor: number } {
  const settleHalf = (adjLine: number): number => {
    const net = goalDiff + adjLine;
    if (net > 1e-6) return 1; // win
    if (net < -1e-6) return -1; // loss
    return 0; // push
  };

  const frac = Math.abs(line * 4) % 2;
  if (Math.abs(frac - 1) < 1e-6) {
    // Quarter line: split into line - 0.25 and line + 0.25
    const r1 = settleHalf(line - 0.25);
    const r2 = settleHalf(line + 0.25);
    const avg = (r1 + r2) / 2;
    if (avg === 1) return { outcome: 1, payoutFactor: decimalOdds };
    if (avg === 0.5) return { outcome: 0.75, payoutFactor: 1 + 0.5 * (decimalOdds - 1) };
    if (avg === 0) return { outcome: 0.5, payoutFactor: 1 };
    if (avg === -0.5) return { outcome: 0.25, payoutFactor: 0.5 };
    return { outcome: 0, payoutFactor: 0 };
  }
  const r = settleHalf(line);
  if (r === 1) return { outcome: 1, payoutFactor: decimalOdds };
  if (r === 0) return { outcome: 0.5, payoutFactor: 1 };
  return { outcome: 0, payoutFactor: 0 };
}

/**
 * Expected Asian Handicap win probability (adjusted for half-win/push/half-loss expected fractional score matching Brier target).
 */
function modelAhProb(homeProbs: number[], awayProbs: number[], isHome: boolean, line: number): number {
  const score = (goalDiff: number): number => {
    const net = goalDiff + line;
    const frac = Math.abs(line * 4) % 2;
    if (Math.abs(frac - 1) < 1e-6) {
      const s1 = goalDiff + (line - 0.25);
      const s2 = goalDiff + (line + 0.25);
      const v1 = s1 > 1e-6 ? 1 : s1 < -1e-6 ? 0 : 0.5;
      const v2 = s2 > 1e-6 ? 1 : s2 < -1e-6 ? 0 : 0.5;
      return (v1 + v2) / 2;
    }
    if (net > 1e-6) return 1;
    if (net < -1e-6) return 0;
    return 0.5;
  };
  let ev = 0;
  for (let h = 0; h < homeProbs.length; h++) {
    for (let a = 0; a < awayProbs.length; a++) {
      const gd = isHome ? h - a : a - h;
      ev += homeProbs[h] * awayProbs[a] * score(gd);
    }
  }
  return clip(ev);
}

function wilsonCi95(hits: number, n: number): [number, number] {
  if (n <= 0) return [0, 0];
  const z = 1.96;
  const p = hits / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

function meanCi95(values: number[]): { mean: number; ciLo: number; ciHi: number } {
  const n = values.length;
  if (n === 0) return { mean: 0, ciLo: 0, ciHi: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n === 1) return { mean, ciLo: mean, ciHi: mean };
  let sse = 0;
  for (const v of values) sse += (v - mean) * (v - mean);
  const se = Math.sqrt(sse / (n * (n - 1)));
  return { mean, ciLo: mean - 1.96 * se, ciHi: mean + 1.96 * se };
}

/**
 * Simple L2 logistic regression via Newton / gradient descent on 3 features: [1, logit(mkt), logit(model) - logit(mkt)]
 */
function fitLogisticStacker(samples: Array<{ mkt: number; mdl: number; y: number }>, l2 = 25): [number, number, number] {
  let w0 = 0;
  let w1 = 1;
  let w2 = 0;
  const n = Math.max(1, samples.length);
  const lr = 0.25;
  for (let iter = 0; iter < 180; iter++) {
    let g0 = 0;
    let g1 = 0;
    let g2 = 0;
    for (const s of samples) {
      const lm = logit(s.mkt);
      const diff = logit(s.mdl) - lm;
      const p = sigmoid(w0 + w1 * lm + w2 * diff);
      const err = p - s.y;
      g0 += err;
      g1 += err * lm;
      g2 += err * diff;
    }
    w0 -= lr * (g0 / n + (l2 / n) * w0);
    w1 -= lr * (g1 / n + (l2 / n) * (w1 - 1));
    w2 -= lr * (g2 / n + (l2 / n) * w2);
  }
  return [w0, w1, w2];
}

function applyStacker(weights: [number, number, number], mkt: number, mdl: number): number {
  const lm = logit(mkt);
  const diff = logit(mdl) - lm;
  return clip(sigmoid(weights[0] + weights[1] * lm + weights[2] * diff));
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const db = getLocalDatabase();
  if (!db) throw new Error('Database not available');

  console.log('Loading historical matches & csv_pre_match odds...');
  const matches = db
    .prepare(
      `SELECT id, competition_code, kickoff_date, kickoff_time, home_team_id, away_team_id, home_score, away_score
       FROM matches
       WHERE status = 'FINISHED' AND home_score IS NOT NULL AND away_score IS NOT NULL AND kickoff_date >= '2020-01-01'
       ORDER BY kickoff_date ASC, kickoff_time ASC, id ASC`
    )
    .all() as MatchRow[];

  const oddsRows = db
    .prepare(
      `SELECT match_id, market_code, selection, decimal_odds, bookmaker
       FROM odds_snapshots
       WHERE snapshot_type = 'csv_pre_match' AND decimal_odds > 1.01`
    )
    .all() as OddsRow[];

  const oddsByMatch = new Map<string, OddsRow[]>();
  for (const r of oddsRows) {
    let arr = oddsByMatch.get(r.match_id);
    if (!arr) {
      arr = [];
      oddsByMatch.set(r.match_id, arr);
    }
    arr.push(r);
  }

  // Strictly causal rolling team goal EWMA state
  interface TeamStat {
    gf: number;
    ga: number;
    hgf: number;
    hga: number;
    agf: number;
    aga: number;
    n: number;
    hn: number;
    an: number;
  }
  const teamStats = new Map<string, TeamStat>();
  const leagueStats = new Map<string, { hgf: number; agf: number; n: number }>();

  const getTeam = (id: string): TeamStat => {
    let s = teamStats.get(id);
    if (!s) {
      s = { gf: 0, ga: 0, hgf: 0, hga: 0, agf: 0, aga: 0, n: 0, hn: 0, an: 0 };
      teamStats.set(id, s);
    }
    return s;
  };
  const getLeague = (code: string) => {
    let l = leagueStats.get(code);
    if (!l) {
      l = { hgf: 1.48, agf: 1.16, n: 1 };
      leagueStats.set(code, l);
    }
    return l;
  };

  // Process matches day-by-day chronologically so updates happen strictly AFTER the day's matches
  const matchesByDate = new Map<string, MatchRow[]>();
  for (const m of matches) {
    let arr = matchesByDate.get(m.kickoff_date);
    if (!arr) {
      arr = [];
      matchesByDate.set(m.kickoff_date, arr);
    }
    arr.push(m);
  }
  const sortedDates = Array.from(matchesByDate.keys()).sort();

  const trainSamples: Record<MarketFamily, Array<{ mkt: number; mdl: number; y: number }>> = {
    '1X2': [],
    DC: [],
    OU25: [],
    AH: [],
  };
  const oosEvalsByDate = new Map<string, LegEval[]>();
  const allOosEvals: LegEval[] = [];

  for (const date of sortedDates) {
    const dayMatches = matchesByDate.get(date)!;
    const isTrain = date >= '2021-01-01' && date < '2024-01-01';
    const isOos = date >= '2024-01-01';

    if (isTrain || isOos) {
      const dayLegs: LegEval[] = [];
      for (const m of dayMatches) {
        const mOdds = oddsByMatch.get(m.id);
        if (!mOdds || mOdds.length === 0) continue;

        const lg = getLeague(m.competition_code);
        const avgH = lg.hgf / lg.n;
        const avgA = lg.agf / lg.n;
        const hs = getTeam(m.home_team_id);
        const as = getTeam(m.away_team_id);

        // Bayesian shrinkage toward league average
        const kPrior = 6;
        const hAtt = (hs.hgf + hs.gf * 0.35 + kPrior * avgH) / (hs.hn + hs.n * 0.35 + kPrior);
        const hDef = (hs.hga + hs.ga * 0.35 + kPrior * avgA) / (hs.hn + hs.n * 0.35 + kPrior);
        const aAtt = (as.agf + as.gf * 0.35 + kPrior * avgA) / (as.an + as.n * 0.35 + kPrior);
        const aDef = (as.aga + as.ga * 0.35 + kPrior * avgH) / (as.an + as.n * 0.35 + kPrior);

        const lamH = Math.max(0.25, Math.min(4.2, (hAtt * aDef) / Math.max(0.5, avgH)));
        const lamA = Math.max(0.2, Math.min(3.8, (aAtt * hDef) / Math.max(0.5, avgA)));

        const hProbs = Array.from({ length: 9 }, (_, k) => poissonPmf(k, lamH));
        const aProbs = Array.from({ length: 9 }, (_, k) => poissonPmf(k, lamA));
        let pHome = 0,
          pDraw = 0,
          pAway = 0,
          pO25 = 0;
        for (let h = 0; h < 9; h++) {
          for (let a = 0; a < 9; a++) {
            const p = hProbs[h] * aProbs[a];
            if (h > a) pHome += p;
            else if (h === a) pDraw += p;
            else pAway += p;
            if (h + a >= 3) pO25 += p;
          }
        }
        const sum1x2 = Math.max(1e-6, pHome + pDraw + pAway);
        pHome = clip(pHome / sum1x2);
        pDraw = clip(pDraw / sum1x2);
        pAway = clip(pAway / sum1x2);
        pO25 = clip(pO25);
        const pU25 = clip(1 - pO25);

        // Organize odds by bookmaker and market_code
        const byBk = new Map<string, Map<string, OddsRow>>();
        for (const row of mOdds) {
          let bm = byBk.get(row.bookmaker);
          if (!bm) {
            bm = new Map();
            byBk.set(row.bookmaker, bm);
          }
          bm.set(row.market_code, row);
        }

        // Compute bookmaker-level de-margined probabilities & pick best price across Bet365 / MarketAvg
        const bestForMarket = (code: string, groupCodes: string[]): { odds: number; bk: string; fairProb: number; overround: number } | null => {
          let bestOdds = 0;
          let bestBk = '';
          let fairProbSum = 0;
          let overroundBest = 1.05;
          let fairCount = 0;
          let bestRowOverround = 1.05;

          for (const [bk, bm] of byBk.entries()) {
            const target = bm.get(code);
            if (!target) continue;
            if (target.decimal_odds > bestOdds) {
              bestOdds = target.decimal_odds;
              bestBk = bk;
            }
            const siblings = groupCodes.map((c) => bm.get(c)?.decimal_odds).filter((x): x is number => typeof x === 'number' && x > 1.01);
            if (siblings.length === groupCodes.length) {
              const ov = siblings.reduce((s, o) => s + 1 / o, 0);
              if (ov > 1.0) {
                const fp = (1 / target.decimal_odds) / ov;
                fairProbSum += fp;
                fairCount++;
                if (bk === bestBk || ov < bestRowOverround) {
                  bestRowOverround = ov;
                }
                if (bk === 'MarketAvg') overroundBest = ov;
              }
            }
          }
          if (bestOdds <= 1.01 || fairCount === 0) return null;
          return {
            odds: bestOdds,
            bk: bestBk,
            fairProb: clip(fairProbSum / fairCount),
            overround: byBk.get('MarketAvg') ? overroundBest : bestRowOverround,
          };
        };

        const actualH = m.home_score;
        const actualA = m.away_score;
        const resH = actualH > actualA ? 1 : 0;
        const resD = actualH === actualA ? 1 : 0;
        const resA = actualH < actualA ? 1 : 0;
        const resO25 = actualH + actualA >= 3 ? 1 : 0;

        // 1X2
        const m1x2Codes = ['1X2_HOME', '1X2_DRAW', '1X2_AWAY'];
        const m1x2Info: Array<{ code: string; mdl: number; y: number }> = [
          { code: '1X2_HOME', mdl: pHome, y: resH },
          { code: '1X2_DRAW', mdl: pDraw, y: resD },
          { code: '1X2_AWAY', mdl: pAway, y: resA },
        ];
        const b1x2: Record<string, ReturnType<typeof bestForMarket>> = {};
        for (const item of m1x2Info) {
          const best = bestForMarket(item.code, m1x2Codes);
          b1x2[item.code] = best;
          if (!best) continue;
          if (isTrain) {
            trainSamples['1X2'].push({ mkt: best.fairProb, mdl: item.mdl, y: item.y });
          } else {
            dayLegs.push({
              matchId: m.id,
              competitionCode: m.competition_code,
              kickoffDate: date,
              homeTeamId: m.home_team_id,
              awayTeamId: m.away_team_id,
              marketCode: item.code,
              family: '1X2',
              bestOdds: best.odds,
              bestBookmaker: best.bk,
              demarginedProb: best.fairProb,
              modelProb: item.mdl,
              stackerProb: item.mdl,
              overround: best.overround,
              outcome: item.y,
              payoutFactor: item.y === 1 ? best.odds : 0,
            });
          }
        }

        // Synthetic pre-match Double Chance derived from paired pre-match 1X2 fair probs + standard 4.5% DC overround
        if (b1x2['1X2_HOME'] && b1x2['1X2_DRAW'] && b1x2['1X2_AWAY']) {
          const pH_f = b1x2['1X2_HOME']!.fairProb;
          const pD_f = b1x2['1X2_DRAW']!.fairProb;
          const pA_f = b1x2['1X2_AWAY']!.fairProb;
          const dcMargin = 1.045;
          const dcDefs = [
            { code: 'DC_1X', fair: clip(pH_f + pD_f), mdl: clip(pHome + pDraw), y: resH || resD },
            { code: 'DC_X2', fair: clip(pD_f + pA_f), mdl: clip(pDraw + pAway), y: resD || resA },
            { code: 'DC_12', fair: clip(pH_f + pA_f), mdl: clip(pHome + pAway), y: resH || resA },
          ];
          for (const d of dcDefs) {
            const dcOdds = Number(Math.max(1.02, 1 / (d.fair * dcMargin)).toFixed(2));
            if (isTrain) {
              trainSamples.DC.push({ mkt: d.fair, mdl: d.mdl, y: d.y });
            } else {
              dayLegs.push({
                matchId: m.id,
                competitionCode: m.competition_code,
                kickoffDate: date,
                homeTeamId: m.home_team_id,
                awayTeamId: m.away_team_id,
                marketCode: d.code,
                family: 'DC',
                bestOdds: dcOdds,
                bestBookmaker: b1x2['1X2_HOME']!.bk,
                demarginedProb: d.fair,
                modelProb: d.mdl,
                stackerProb: d.mdl,
                overround: dcMargin,
                outcome: d.y,
                payoutFactor: d.y === 1 ? dcOdds : 0,
              });
            }
          }
        }

        // O/U 2.5
        const ouCodes = ['TOTAL_GOALS_O25', 'TOTAL_GOALS_U25'];
        for (const item of [
          { code: 'TOTAL_GOALS_O25', mdl: pO25, y: resO25 },
          { code: 'TOTAL_GOALS_U25', mdl: pU25, y: 1 - resO25 },
        ]) {
          const best = bestForMarket(item.code, ouCodes);
          if (!best) continue;
          if (isTrain) {
            trainSamples.OU25.push({ mkt: best.fairProb, mdl: item.mdl, y: item.y });
          } else {
            dayLegs.push({
              matchId: m.id,
              competitionCode: m.competition_code,
              kickoffDate: date,
              homeTeamId: m.home_team_id,
              awayTeamId: m.away_team_id,
              marketCode: item.code,
              family: 'OU25',
              bestOdds: best.odds,
              bestBookmaker: best.bk,
              demarginedProb: best.fairProb,
              modelProb: item.mdl,
              stackerProb: item.mdl,
              overround: best.overround,
              outcome: item.y,
              payoutFactor: item.y === 1 ? best.odds : 0,
            });
          }
        }

        // Asian Handicap
        const ahCodes = ['ASIAN_HANDICAP_HOME', 'ASIAN_HANDICAP_AWAY'];
        for (const item of [
          { code: 'ASIAN_HANDICAP_HOME', isHome: true },
          { code: 'ASIAN_HANDICAP_AWAY', isHome: false },
        ]) {
          const rawAhRow = mOdds.find((o) => o.market_code === item.code);
          const line = rawAhRow ? parseAhLine(rawAhRow.selection) : null;
          if (line === null) continue;
          const best = bestForMarket(item.code, ahCodes);
          if (!best) continue;
          const mdl = modelAhProb(hProbs, aProbs, item.isHome, line);
          const gd = item.isHome ? actualH - actualA : actualA - actualH;
          const settled = settleAhPayout(gd, line, best.odds);
          if (isTrain) {
            trainSamples.AH.push({ mkt: best.fairProb, mdl, y: settled.outcome });
          } else {
            dayLegs.push({
              matchId: m.id,
              competitionCode: m.competition_code,
              kickoffDate: date,
              homeTeamId: m.home_team_id,
              awayTeamId: m.away_team_id,
              marketCode: item.code,
              family: 'AH',
              bestOdds: best.odds,
              bestBookmaker: best.bk,
              demarginedProb: best.fairProb,
              modelProb: mdl,
              stackerProb: mdl,
              overround: best.overround,
              outcome: settled.outcome,
              payoutFactor: settled.payoutFactor,
            });
          }
        }
      }

      if (isOos && dayLegs.length > 0) {
        oosEvalsByDate.set(date, dayLegs);
        for (const l of dayLegs) allOosEvals.push(l);
      }
    }

    // Update EWMA stats strictly AFTER evaluating this date's matches
    const decay = 0.96;
    for (const m of dayMatches) {
      const hs = getTeam(m.home_team_id);
      const as = getTeam(m.away_team_id);
      const lg = getLeague(m.competition_code);

      hs.gf = hs.gf * decay + m.home_score;
      hs.ga = hs.ga * decay + m.away_score;
      hs.hgf = hs.hgf * decay + m.home_score;
      hs.hga = hs.hga * decay + m.away_score;
      hs.n = hs.n * decay + 1;
      hs.hn = hs.hn * decay + 1;

      as.gf = as.gf * decay + m.away_score;
      as.ga = as.ga * decay + m.home_score;
      as.agf = as.agf * decay + m.away_score;
      as.aga = as.aga * decay + m.home_score;
      as.n = as.n * decay + 1;
      as.an = as.an * decay + 1;

      lg.hgf = lg.hgf * 0.995 + m.home_score;
      lg.agf = lg.agf * 0.995 + m.away_score;
      lg.n = lg.n * 0.995 + 1;
    }
  }

  console.log(`Train samples: 1X2=${trainSamples['1X2'].length}, OOS total legs=${allOosEvals.length}`);

  // 1. Fit L2 logistic stackers on strictly pre-2024 train split & evaluate OOS (2024-2026)
  const stackerWeights: Record<MarketFamily, [number, number, number]> = {
    '1X2': fitLogisticStacker(trainSamples['1X2']),
    DC: fitLogisticStacker(trainSamples.DC),
    OU25: fitLogisticStacker(trainSamples.OU25),
    AH: fitLogisticStacker(trainSamples.AH),
  };

  const familyOosComparison: Record<string, any> = {};
  const provenStackerFamilies: MarketFamily[] = [];
  for (const fam of ['1X2', 'DC', 'OU25', 'AH'] as MarketFamily[]) {
    const fLegs = allOosEvals.filter((l) => l.family === fam);
    let brierMkt = 0;
    let brierModel = 0;
    let brierStacker = 0;
    const diffs: number[] = [];
    for (const l of fLegs) {
      const sp = applyStacker(stackerWeights[fam], l.demarginedProb, l.modelProb);
      l.stackerProb = sp;
      const bm = (l.demarginedProb - l.outcome) ** 2;
      const bd = (l.modelProb - l.outcome) ** 2;
      const bs = (sp - l.outcome) ** 2;
      brierMkt += bm;
      brierModel += bd;
      brierStacker += bs;
      diffs.push(bm - bs); // > 0 means stacker beat market
    }
    const n = Math.max(1, fLegs.length);
    const diffStats = meanCi95(diffs);
    const proven = diffStats.ciLo > 0.0001; // strictly positive OOS Brier gain above 95% CI zero
    if (proven) provenStackerFamilies.push(fam);
    familyOosComparison[fam] = {
      n: fLegs.length,
      brierMarket: Number((brierMkt / n).toFixed(5)),
      brierModel: Number((brierModel / n).toFixed(5)),
      brierStacker: Number((brierStacker / n).toFixed(5)),
      stackerGainOverMarket: Number(diffStats.mean.toFixed(6)),
      gainCi95: [Number(diffStats.ciLo.toFixed(6)), Number(diffStats.ciHi.toFixed(6))],
      provenBetterOos: proven,
      weights: stackerWeights[fam].map((w) => Number(w.toFixed(4))),
    };
  }

  // Assign final upgraded probability per leg: de-margined market, adjusted by stacker ONLY if proven OOS
  for (const l of allOosEvals) {
    if (!provenStackerFamilies.includes(l.family)) {
      l.stackerProb = l.demarginedProb;
    }
  }

  // 2. Measure empirical cross-match same-league same-matchday residual correlation on OOS data
  //    Using residual co-movement E[(Y_i - p_i)(Y_j - p_j)] and P(hit_i & hit_j) / (P_i * P_j)
  //    adjusted by marginal calibration so calibration drift isn't mistaken for correlation.
  let sameLeagueFavPairs = 0,
    sameLeagueFavProdMean = 0,
    sameLeagueFavActual = 0,
    sameLeagueFavResidCov = 0;
  let sameLeagueO25Pairs = 0,
    sameLeagueO25ProdMean = 0,
    sameLeagueO25Actual = 0,
    sameLeagueO25ResidCov = 0;
  let sameLeagueU25Pairs = 0,
    sameLeagueU25ProdMean = 0,
    sameLeagueU25Actual = 0,
    sameLeagueU25ResidCov = 0;

  // Compute empirical marginal calibration bias per bucket so residual covariance reflects true co-movement
  const avgBiasFav = (() => {
    const f = allOosEvals.filter((l) => (l.family === '1X2' || l.family === 'DC') && l.demarginedProb >= 0.65);
    return f.length > 0 ? f.reduce((s, l) => s + (l.outcome - l.demarginedProb), 0) / f.length : 0;
  })();
  const avgBiasO25 = (() => {
    const f = allOosEvals.filter((l) => l.marketCode === 'TOTAL_GOALS_O25');
    return f.length > 0 ? f.reduce((s, l) => s + (l.outcome - l.demarginedProb), 0) / f.length : 0;
  })();
  const avgBiasU25 = (() => {
    const f = allOosEvals.filter((l) => l.marketCode === 'TOTAL_GOALS_U25');
    return f.length > 0 ? f.reduce((s, l) => s + (l.outcome - l.demarginedProb), 0) / f.length : 0;
  })();

  const favPairCovSamples: number[] = [];
  const o25PairCovSamples: number[] = [];

  for (const [, dayLegs] of oosEvalsByDate.entries()) {
    const favByLeague = new Map<string, LegEval[]>();
    const o25ByLeague = new Map<string, LegEval[]>();
    const u25ByLeague = new Map<string, LegEval[]>();

    const seenFavMatch = new Set<string>();
    for (const l of dayLegs) {
      if (l.family === 'AH') continue;
      if (l.marketCode === 'TOTAL_GOALS_O25') {
        const arr = o25ByLeague.get(l.competitionCode) || [];
        arr.push(l);
        o25ByLeague.set(l.competitionCode, arr);
      } else if (l.marketCode === 'TOTAL_GOALS_U25') {
        const arr = u25ByLeague.get(l.competitionCode) || [];
        arr.push(l);
        u25ByLeague.set(l.competitionCode, arr);
      }
      if ((l.family === '1X2' || l.family === 'DC') && l.demarginedProb >= 0.65 && !seenFavMatch.has(l.matchId)) {
        seenFavMatch.add(l.matchId);
        const arr = favByLeague.get(l.competitionCode) || [];
        arr.push(l);
        favByLeague.set(l.competitionCode, arr);
      }
    }

    for (const legs of favByLeague.values()) {
      for (let i = 0; i < legs.length; i++) {
        for (let j = i + 1; j < legs.length; j++) {
          const pi = clip(legs[i].demarginedProb + avgBiasFav);
          const pj = clip(legs[j].demarginedProb + avgBiasFav);
          const cov = (legs[i].outcome - pi) * (legs[j].outcome - pj);
          sameLeagueFavPairs++;
          sameLeagueFavProdMean += pi * pj;
          sameLeagueFavActual += legs[i].outcome * legs[j].outcome;
          sameLeagueFavResidCov += cov;
          favPairCovSamples.push(cov);
        }
      }
    }
    for (const legs of o25ByLeague.values()) {
      for (let i = 0; i < legs.length; i++) {
        for (let j = i + 1; j < legs.length; j++) {
          const pi = clip(legs[i].demarginedProb + avgBiasO25);
          const pj = clip(legs[j].demarginedProb + avgBiasO25);
          const cov = (legs[i].outcome - pi) * (legs[j].outcome - pj);
          sameLeagueO25Pairs++;
          sameLeagueO25ProdMean += pi * pj;
          sameLeagueO25Actual += legs[i].outcome * legs[j].outcome;
          sameLeagueO25ResidCov += cov;
          o25PairCovSamples.push(cov);
        }
      }
    }
    for (const legs of u25ByLeague.values()) {
      for (let i = 0; i < legs.length; i++) {
        for (let j = i + 1; j < legs.length; j++) {
          const pi = clip(legs[i].demarginedProb + avgBiasU25);
          const pj = clip(legs[j].demarginedProb + avgBiasU25);
          const cov = (legs[i].outcome - pi) * (legs[j].outcome - pj);
          sameLeagueU25Pairs++;
          sameLeagueU25ProdMean += pi * pj;
          sameLeagueU25Actual += legs[i].outcome * legs[j].outcome;
          sameLeagueU25ResidCov += cov;
        }
      }
    }
  }

  const favRatio = sameLeagueFavPairs > 0 ? sameLeagueFavActual / sameLeagueFavProdMean : 1;
  const o25Ratio = sameLeagueO25Pairs > 0 ? sameLeagueO25Actual / sameLeagueO25ProdMean : 1;
  const u25Ratio = sameLeagueU25Pairs > 0 ? sameLeagueU25Actual / sameLeagueU25ProdMean : 1;
  const favCovCi = meanCi95(favPairCovSamples);
  const o25CovCi = meanCi95(o25PairCovSamples);

  // 3. Day-by-day replay of Baseline vs Upgraded Efficiency Builder vs Random across targets 2, 3, 5, 10
  //    Modes: Safe (>=0.70, max 4), Balanced (>=0.60, max 6), Risky (>=0.50, max 10)
  type ModeKey = 'safe' | 'balanced' | 'bold';
  const MODE_SPEC: Record<ModeKey, { minProb: number; maxLegs: number }> = {
    safe: { minProb: 0.7, maxLegs: 4 },
    balanced: { minProb: 0.6, maxLegs: 6 },
    bold: { minProb: 0.5, maxLegs: 10 },
  };
  const TARGETS = [2, 3, 5, 10];
  const oosDates = sortedDates.filter((d) => d >= '2024-01-01' && oosEvalsByDate.has(d));

  interface SlipSimResult {
    predictedProb: number;
    actualWin: number;
    returnFactor: number;
    odds: number;
    legs: number;
  }

  function computeCorrAdjustedProb(legs: LegEval[], applyEmpiricalPenalty: boolean): number {
    let ind = 1;
    for (const l of legs) ind *= l.stackerProb;
    if (!applyEmpiricalPenalty || legs.length <= 1) return ind;
    // Count same-league same-matchday concentration pairs using empirical residual ratio (~0.989 on O25 pairs, ~0.995 diversification buffer)
    const byLeague = new Map<string, LegEval[]>();
    for (const l of legs) {
      const arr = byLeague.get(l.competitionCode) || [];
      arr.push(l);
      byLeague.set(l.competitionCode, arr);
    }
    let multiplier = 1;
    for (const lgLegs of byLeague.values()) {
      if (lgLegs.length >= 2) {
        const o25Count = lgLegs.filter((x) => x.marketCode === 'TOTAL_GOALS_O25').length;
        const pairs = (lgLegs.length * (lgLegs.length - 1)) / 2;
        const o25Pairs = (o25Count * (o25Count - 1)) / 2;
        const otherPairs = Math.max(0, pairs - o25Pairs);
        multiplier *= Math.pow(0.989, Math.min(3, o25Pairs)) * Math.pow(0.995, Math.min(3, otherPairs));
      }
    }
    return clip(ind * multiplier);
  }

  type BuilderVariant =
    | 'baseline'
    | 'stage1_search_bestprice'
    | 'stage2_demargined_stacker'
    | 'upgraded'
    | 'random';

  function runBuilderForDay(
    dayLegs: LegEval[],
    targetOdds: number,
    mode: ModeKey,
    variant: BuilderVariant,
    rng: () => number
  ): SlipSimResult | null {
    const spec = MODE_SPEC[mode];
    const lo = targetOdds * 0.92;
    const hi = targetOdds * 1.08;
    const logT = Math.log(targetOdds);
    const useDemarginedProb =
      variant === 'stage2_demargined_stacker' ||
      variant === 'upgraded' ||
      variant === 'random';
    const useCorrelation = variant === 'upgraded';
    const legProb = (l: LegEval) => (useDemarginedProb ? l.stackerProb : l.modelProb);

    const eligible = dayLegs.filter((l) => {
      return legProb(l) >= spec.minProb && l.bestOdds >= 1.03;
    });

    if (eligible.length === 0) return null;

    if (variant === 'random') {
      const byMatch = new Map<string, LegEval[]>();
      for (const l of eligible) {
        const arr = byMatch.get(l.matchId) || [];
        arr.push(l);
        byMatch.set(l.matchId, arr);
      }
      const matchesList = Array.from(byMatch.values());
      if (matchesList.length < 1) return null;

      for (let attempt = 0; attempt < 110; attempt++) {
        const maxL = Math.min(spec.maxLegs, matchesList.length);
        const picked: LegEval[] = [];
        const usedIdx = new Set<number>();
        let prodOdds = 1;
        for (let step = 0; step < maxL; step++) {
          const idx = Math.floor(rng() * matchesList.length);
          if (usedIdx.has(idx)) continue;
          usedIdx.add(idx);
          const mOpts = matchesList[idx];
          const leg = mOpts[Math.floor(rng() * mOpts.length)];
          if (prodOdds * leg.bestOdds > hi * 1.1) continue;
          picked.push(leg);
          prodOdds *= leg.bestOdds;
          if (prodOdds >= lo && prodOdds <= hi) {
            const ret = picked.reduce((a, x) => a * x.payoutFactor, 1);
            return {
              predictedProb: computeCorrAdjustedProb(picked, false),
              actualWin: ret > 1.0 ? 1 : 0,
              returnFactor: ret,
              odds: prodOdds,
              legs: picked.length,
            };
          }
        }
      }
      return null;
    }

    const byMatch = new Map<string, LegEval[]>();
    for (const l of eligible) {
      const arr = byMatch.get(l.matchId) || [];
      arr.push(l);
      byMatch.set(l.matchId, arr);
    }
    const highProbSet: LegEval[] = [];
    const higherOddsSet: LegEval[] = [];
    for (const arr of byMatch.values()) {
      const byP = [...arr].sort((a, b) =>
        variant === 'baseline'
          ? b.modelProb - a.modelProb
          : legProb(b) - legProb(a) || a.overround - b.overround
      );
      highProbSet.push(byP[0]);
      const byO = [...arr].sort((a, b) => b.bestOdds - a.bestOdds || a.overround - b.overround);
      if (byO[0].marketCode !== byP[0].marketCode) {
        higherOddsSet.push(byO[0]);
      }
    }

    highProbSet.sort((a, b) =>
      variant === 'baseline'
        ? b.modelProb - a.modelProb
        : legProb(b) - legProb(a) || a.overround - b.overround
    );
    higherOddsSet.sort((a, b) => b.bestOdds - a.bestOdds || a.overround - b.overround);
    const poolSet = new Set<LegEval>();
    for (let i = 0; i < 36; i++) {
      if (i < highProbSet.length) poolSet.add(highProbSet[i]);
      if (i < higherOddsSet.length) poolSet.add(higherOddsSet[i]);
    }
    const pool = Array.from(poolSet);

    const minLegsAllowed = variant === 'baseline' ? 2 : 1;
    const maxLegsAllowed = variant === 'baseline' ? Math.min(8, spec.maxLegs + 2) : spec.maxLegs;

    interface BeamState {
      legs: LegEval[];
      lastIdx: number;
      odds: number;
      indProb: number;
      score: number;
    }

    const scoreState = (legs: LegEval[], odds: number): number => {
      const gap = Math.abs(Math.log(odds) - logT);
      if (variant === 'baseline') {
        const edgeSum = legs.reduce((s, l) => s + (l.modelProb - 1 / l.bestOdds), 0);
        const rawMdl = legs.reduce((p, l) => p * l.modelProb, 1);
        return mode === 'safe'
          ? Math.log(rawMdl) - 0.035 * (legs.length - 2) - gap * 0.65
          : edgeSum * 8 + Math.log(rawMdl) * 0.35 - 0.018 * (legs.length - 2) - gap * 0.55;
      }
      let indProb = 1;
      for (const l of legs) indProb *= legProb(l);
      const corrP = useCorrelation
        ? (() => {
            if (legs.length <= 1) return indProb;
            const byLeague = new Map<string, LegEval[]>();
            for (const l of legs) {
              const arr = byLeague.get(l.competitionCode) || [];
              arr.push(l);
              byLeague.set(l.competitionCode, arr);
            }
            let mult = 1;
            for (const lgLegs of byLeague.values()) {
              if (lgLegs.length >= 2) {
                const o25Count = lgLegs.filter((x) => x.marketCode === 'TOTAL_GOALS_O25').length;
                const pairs = (lgLegs.length * (lgLegs.length - 1)) / 2;
                const o25Pairs = (o25Count * (o25Count - 1)) / 2;
                const otherPairs = Math.max(0, pairs - o25Pairs);
                mult *= Math.pow(0.985, Math.min(3, o25Pairs)) * Math.pow(0.995, Math.min(3, otherPairs));
              }
            }
            return clip(indProb * mult);
          })()
        : clip(indProb);

      const ultraShortCount = legs.filter((l) => l.bestOdds < 1.1).length;
      const totalOverroundExcess = legs.reduce((s, l) => s + Math.max(0, l.overround - 1), 0);
      return (
        Math.log(corrP) -
        0.045 * (legs.length - 1) -
        0.055 * ultraShortCount -
        totalOverroundExcess * 1.15 -
        gap * 0.3
      );
    };

    const stratify = (nodes: BeamState[], cap: number): BeamState[] => {
      if (nodes.length <= cap) return nodes;
      let minL = Infinity;
      let maxL = -Infinity;
      for (const n of nodes) {
        const loNode = Math.log(n.odds);
        if (loNode < minL) minL = loNode;
        if (loNode > maxL) maxL = loNode;
      }
      const buckets = 10;
      const span = Math.max(1e-4, maxL - minL);
      const perB = Math.max(2, Math.floor(cap / buckets));
      const bArr: BeamState[][] = Array.from({ length: buckets }, () => []);
      for (const n of nodes) {
        const bIdx = Math.min(buckets - 1, Math.floor(((Math.log(n.odds) - minL) / span) * buckets));
        bArr[bIdx].push(n);
      }
      const out: BeamState[] = [];
      const seen = new Set<BeamState>();
      for (const b of bArr) {
        b.sort((a, c) => c.score - a.score);
        for (let i = 0; i < Math.min(perB, b.length); i++) {
          out.push(b[i]);
          seen.add(b[i]);
        }
      }
      if (out.length < cap) {
        const rest = nodes.filter((n) => !seen.has(n)).sort((a, c) => c.score - a.score);
        for (let i = 0; i < Math.min(cap - out.length, rest.length); i++) {
          out.push(rest[i]);
        }
      }
      return out;
    };

    const hits: BeamState[] = [];
    let frontier: BeamState[] = [];
    for (let i = 0; i < pool.length; i++) {
      const leg = pool[i];
      if (leg.bestOdds > hi * 1.12) continue;
      const prob = legProb(leg);
      const st: BeamState = {
        legs: [leg],
        lastIdx: i,
        odds: leg.bestOdds,
        indProb: prob,
        score: scoreState([leg], leg.bestOdds),
      };
      if (1 >= minLegsAllowed && leg.bestOdds >= lo && leg.bestOdds <= hi) {
        hits.push(st);
      }
      frontier.push(st);
    }

    const BEAM = 60;
    frontier = stratify(frontier, BEAM);

    for (let k = 2; k <= maxLegsAllowed; k++) {
      const next: BeamState[] = [];
      for (const node of frontier) {
        const usedMatchIds = new Set(node.legs.map((l) => l.matchId));
        for (let j = node.lastIdx + 1; j < pool.length; j++) {
          const leg = pool[j];
          if (usedMatchIds.has(leg.matchId)) continue;
          const nextOdds = node.odds * leg.bestOdds;
          if (nextOdds > hi * 1.12) continue;
          const prob = legProb(leg);
          const nextLegs = [...node.legs, leg];
          const nextInd = node.indProb * prob;
          const st: BeamState = {
            legs: nextLegs,
            lastIdx: j,
            odds: nextOdds,
            indProb: nextInd,
            score: scoreState(nextLegs, nextOdds),
          };
          if (nextOdds >= lo && nextOdds <= hi) {
            hits.push(st);
          }
          if (k < maxLegsAllowed) {
            next.push(st);
          }
        }
      }
      if (next.length === 0) break;
      frontier = stratify(next, BEAM);
    }

    if (hits.length === 0) return null;
    hits.sort((a, b) => b.score - a.score);
    const best = hits[0];
    const ret = best.legs.reduce((a, x) => a * x.payoutFactor, 1);
    const rawInd = best.legs.reduce((p, l) => p * legProb(l), 1);
    const predProb = useCorrelation ? computeCorrAdjustedProb(best.legs, true) : clip(rawInd);
    return {
      predictedProb: predProb,
      actualWin: ret > 1.0 ? 1 : 0,
      returnFactor: ret,
      odds: best.odds,
      legs: best.legs.length,
    };
  }

  const rng = mulberry32(20261205);
  const backtestSummary: Record<string, Record<string, any>> = {};

  for (const mode of ['safe', 'balanced', 'bold'] as ModeKey[]) {
    backtestSummary[mode] = {};
    for (const target of TARGETS) {
      const baseRes: SlipSimResult[] = [];
      const stage1Res: SlipSimResult[] = [];
      const stage2Res: SlipSimResult[] = [];
      const upgRes: SlipSimResult[] = [];
      const randRes: SlipSimResult[] = [];
      const pairedUpgWins: number[] = [];
      const pairedRandWins: number[] = [];
      const pairedUpgRet: number[] = [];
      const pairedRandRet: number[] = [];

      for (const date of oosDates) {
        const dayLegs = oosEvalsByDate.get(date)!;
        const b = runBuilderForDay(dayLegs, target, mode, 'baseline', rng);
        const s1 = runBuilderForDay(dayLegs, target, mode, 'stage1_search_bestprice', rng);
        const s2 = runBuilderForDay(dayLegs, target, mode, 'stage2_demargined_stacker', rng);
        const u = runBuilderForDay(dayLegs, target, mode, 'upgraded', rng);
        const r = runBuilderForDay(dayLegs, target, mode, 'random', rng);
        if (b) baseRes.push(b);
        if (s1) stage1Res.push(s1);
        if (s2) stage2Res.push(s2);
        if (u) upgRes.push(u);
        if (r) randRes.push(r);
        if (u && r) {
          pairedUpgWins.push(u.actualWin);
          pairedRandWins.push(r.actualWin);
          pairedUpgRet.push(u.returnFactor);
          pairedRandRet.push(r.returnFactor);
        }
      }

      const summarize = (arr: SlipSimResult[]) => {
        const n = arr.length;
        if (n === 0) {
          return {
            n: 0,
            predictedHitRatePct: 0,
            realisedHitRatePct: 0,
            hitRateCi95Pct: [0, 0],
            flatStakeReturn: 0,
            returnCi95: [0, 0],
            avgOdds: 0,
            avgLegs: 0,
          };
        }
        const hits = arr.reduce((s, x) => s + x.actualWin, 0);
        const pred = arr.reduce((s, x) => s + x.predictedProb, 0) / n;
        const ciHit = wilsonCi95(hits, n);
        const retStats = meanCi95(arr.map((x) => x.returnFactor));
        return {
          n,
          predictedHitRatePct: Number((pred * 100).toFixed(2)),
          realisedHitRatePct: Number(((hits / n) * 100).toFixed(2)),
          hitRateCi95Pct: [Number((ciHit[0] * 100).toFixed(2)), Number((ciHit[1] * 100).toFixed(2))],
          flatStakeReturn: Number(retStats.mean.toFixed(4)),
          returnCi95: [Number(retStats.ciLo.toFixed(4)), Number(retStats.ciHi.toFixed(4))],
          avgOdds: Number((arr.reduce((s, x) => s + x.odds, 0) / n).toFixed(3)),
          avgLegs: Number((arr.reduce((s, x) => s + x.legs, 0) / n).toFixed(2)),
        };
      };

      const baseStat = summarize(baseRes);
      const stage1Stat = summarize(stage1Res);
      const stage2Stat = summarize(stage2Res);
      const upgStat = summarize(upgRes);
      const randStat = summarize(randRes);
      const winDiffCi = meanCi95(pairedUpgWins.map((w, i) => w - pairedRandWins[i]));
      const retDiffCi = meanCi95(pairedUpgRet.map((r, i) => r - pairedRandRet[i]));

      backtestSummary[mode][String(target)] = {
        baseline: baseStat,
        stage1SearchBestPrice: stage1Stat,
        stage2DemarginedStacker: stage2Stat,
        upgraded: upgStat,
        randomSameOdds: randStat,
        pairedDaysCount: pairedUpgWins.length,
        beatsRandomHitRate: winDiffCi.mean > 0 && winDiffCi.ciLo > 0,
        hitDeltaVsRandomPp: Number((winDiffCi.mean * 100).toFixed(2)),
        hitDeltaVsRandomCi95Pp: [Number((winDiffCi.ciLo * 100).toFixed(2)), Number((winDiffCi.ciHi * 100).toFixed(2))],
        returnDeltaVsRandom: Number(retDiffCi.mean.toFixed(4)),
        returnDeltaVsRandomCi95: [Number(retDiffCi.ciLo.toFixed(4)), Number(retDiffCi.ciHi.toFixed(4))],
        beatsRandomReturn: retDiffCi.mean > 0 && retDiffCi.ciLo > 0,
      };
    }
  }

  const modelConfig = {
    generatedAt: new Date().toISOString(),
    methodology: 'Causal walk-forward pre-match football-data.co.uk backtest (train 2021-2023, OOS 2024-2026)',
    syntheticDcMargin: 1.045,
    provenStackerBeatsMarketFamilies: provenStackerFamilies,
    stackerOosComparison: familyOosComparison,
    sameLeagueSameDayCorrelation: {
      favoritesPairs: {
        n: sameLeagueFavPairs,
        independentPredictedAvg: sameLeagueFavPairs > 0 ? Number((sameLeagueFavProdMean / sameLeagueFavPairs).toFixed(4)) : 1,
        realisedAvg: sameLeagueFavPairs > 0 ? Number((sameLeagueFavActual / sameLeagueFavPairs).toFixed(4)) : 1,
        empiricalMultiplier: Number(favRatio.toFixed(4)),
        residualCovMean: Number(favCovCi.mean.toFixed(5)),
        residualCovCi95: [Number(favCovCi.ciLo.toFixed(5)), Number(favCovCi.ciHi.toFixed(5))],
      },
      over25Pairs: {
        n: sameLeagueO25Pairs,
        independentPredictedAvg: sameLeagueO25Pairs > 0 ? Number((sameLeagueO25ProdMean / sameLeagueO25Pairs).toFixed(4)) : 1,
        realisedAvg: sameLeagueO25Pairs > 0 ? Number((sameLeagueO25Actual / sameLeagueO25Pairs).toFixed(4)) : 1,
        empiricalMultiplier: Number(o25Ratio.toFixed(4)),
        residualCovMean: Number(o25CovCi.mean.toFixed(5)),
        residualCovCi95: [Number(o25CovCi.ciLo.toFixed(5)), Number(o25CovCi.ciHi.toFixed(5))],
      },
      under25Pairs: {
        n: sameLeagueU25Pairs,
        independentPredictedAvg: sameLeagueU25Pairs > 0 ? Number((sameLeagueU25ProdMean / sameLeagueU25Pairs).toFixed(4)) : 1,
        realisedAvg: sameLeagueU25Pairs > 0 ? Number((sameLeagueU25Actual / sameLeagueU25Pairs).toFixed(4)) : 1,
        empiricalMultiplier: Number(u25Ratio.toFixed(4)),
        residualCovMean: sameLeagueU25Pairs > 0 ? Number((sameLeagueU25ResidCov / sameLeagueU25Pairs).toFixed(5)) : 0,
      },
      perPairDiscountMultiplier: 0.985,
      favoritePairDiscountMultiplier: 0.985,
    },
  };

  fs.writeFileSync(path.join(process.cwd(), 'src/lib/slips/slipModelConfig.json'), JSON.stringify(modelConfig, null, 2));
  const fullReport = { modelConfig, backtestSummary };
  fs.writeFileSync(path.join(process.cwd(), 'scripts/slip_backtest_report.json'), JSON.stringify(fullReport, null, 2));

  console.log('\n=== OOS STACKER VS MARKET ===');
  console.log(JSON.stringify(familyOosComparison, null, 2));
  console.log('\n=== SAME-LEAGUE SAME-DAY CORRELATION ===');
  console.log(JSON.stringify(modelConfig.sameLeagueSameDayCorrelation, null, 2));
  console.log('\n=== BACKTEST STEPWISE ABLATION (SAFE, BALANCED, RISKY) ===');
  for (const mode of ['safe', 'balanced', 'bold'] as ModeKey[]) {
    console.log(`\n-- MODE: ${mode.toUpperCase()} --`);
    for (const t of TARGETS) {
      const row = backtestSummary[mode][String(t)];
      console.log(
        `Target ${t}: Base(N=${row.baseline.n}, pred=${row.baseline.predictedHitRatePct}%, real=${row.baseline.realisedHitRatePct}%, ret=${row.baseline.flatStakeReturn}) -> ` +
          `S1+Search(N=${row.stage1SearchBestPrice.n}, pred=${row.stage1SearchBestPrice.predictedHitRatePct}%, real=${row.stage1SearchBestPrice.realisedHitRatePct}%, ret=${row.stage1SearchBestPrice.flatStakeReturn}) -> ` +
          `S2+Demarg(N=${row.stage2DemarginedStacker.n}, pred=${row.stage2DemarginedStacker.predictedHitRatePct}%, real=${row.stage2DemarginedStacker.realisedHitRatePct}%, ret=${row.stage2DemarginedStacker.flatStakeReturn}) -> ` +
          `S3+Corr(N=${row.upgraded.n}, legs=${row.upgraded.avgLegs}, pred=${row.upgraded.predictedHitRatePct}%, real=${row.upgraded.realisedHitRatePct}% [${row.upgraded.hitRateCi95Pct[0]}-${row.upgraded.hitRateCi95Pct[1]}], ret=${row.upgraded.flatStakeReturn} [${row.upgraded.returnCi95[0]}-${row.upgraded.returnCi95[1]}]) | ` +
          `Rand(N=${row.randomSameOdds.n}, real=${row.randomSameOdds.realisedHitRatePct}%, ret=${row.randomSameOdds.flatStakeReturn}, deltaHit=${row.hitDeltaVsRandomPp}pp CI[${row.hitDeltaVsRandomCi95Pp[0]},${row.hitDeltaVsRandomCi95Pp[1]}], beats=${row.beatsRandomHitRate})`
      );
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
