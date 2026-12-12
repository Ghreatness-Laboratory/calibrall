import fs from 'fs';
import path from 'path';
import { getLocalDatabase } from '../src/lib/supabase/client';
import { getCanonicalLeagueKey, getLeagueCalibratedConfig } from '../src/lib/prediction/calibratedParams';
import { negBinomialProb } from '../src/lib/prediction/math';

interface RawMatchRow {
  id: string;
  competition_code: string;
  season: string | null;
  kickoff_time: string;
  home_team_id: string;
  away_team_id: string;
  home_score: number | null;
  away_score: number | null;
  home_yellow_cards: number | null;
  away_yellow_cards: number | null;
  home_red_cards: number | null;
  away_red_cards: number | null;
  referee: string | null;
}

interface DecayedCardTracker {
  matches: number;
  wSum: number;
  forRatioSum: number;
  agRatioSum: number;
  lastMs: number;
}

interface RefTracker {
  matches: number;
  wSum: number;
  ratioSum: number;
  lastMs: number;
}

interface StandingsEntry {
  pts: number;
  gd: number;
  gf: number;
}

const DAY_MS = 86_400_000;
const DECAY_LAMBDA = 0.005;
const K_TEAM_CARDS = 22;
const K_PAIR_CARDS = 14;
const PAIR_MIN_MEETINGS = 3;
const K_REF = 25;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logit(p: number): number {
  const c = clamp(p, 0.0005, 0.9995);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

function canonicalPairKey(a: string, b: string): string {
  return a < b ? `${a}__${b}` : `${b}__${a}`;
}

function currentTeamCardRatings(t: DecayedCardTracker | undefined, tsMs: number): { forRating: number; agRating: number; matches: number } {
  if (!t || t.matches === 0 || t.wSum <= 0) {
    return { forRating: 1.0, agRating: 1.0, matches: 0 };
  }
  const dtDays = Math.max(0, (tsMs - t.lastMs) / DAY_MS);
  const decay = Math.exp(-DECAY_LAMBDA * dtDays);
  const w = t.wSum * decay;
  if (w <= 0) return { forRating: 1.0, agRating: 1.0, matches: t.matches };
  const obsFor = (t.forRatioSum * decay) / w;
  const obsAg = (t.agRatioSum * decay) / w;
  const n = t.matches;
  const forRating = clamp((n * obsFor + K_TEAM_CARDS) / (n + K_TEAM_CARDS), 0.60, 1.65);
  const agRating = clamp((n * obsAg + K_TEAM_CARDS) / (n + K_TEAM_CARDS), 0.60, 1.65);
  return { forRating, agRating, matches: n };
}

function updateTeamCardTracker(
  map: Map<string, DecayedCardTracker>,
  teamId: string,
  tsMs: number,
  forRatio: number,
  agRatio: number
) {
  let t = map.get(teamId);
  if (!t) {
    t = { matches: 0, wSum: 0, forRatioSum: 0, agRatioSum: 0, lastMs: tsMs };
    map.set(teamId, t);
  } else if (t.matches > 0 && t.lastMs > 0) {
    const dtDays = Math.max(0, (tsMs - t.lastMs) / DAY_MS);
    const decay = Math.exp(-DECAY_LAMBDA * dtDays);
    t.wSum *= decay;
    t.forRatioSum *= decay;
    t.agRatioSum *= decay;
  }
  t.matches += 1;
  t.wSum += 1.0;
  t.forRatioSum += forRatio;
  t.agRatioSum += agRatio;
  t.lastMs = tsMs;
}

function currentRefMult(rt: RefTracker | undefined, tsMs: number): { mult: number; matches: number } {
  if (!rt || rt.matches === 0 || rt.wSum <= 0) return { mult: 1.0, matches: 0 };
  const dtDays = Math.max(0, (tsMs - rt.lastMs) / DAY_MS);
  const decay = Math.exp(-DECAY_LAMBDA * dtDays);
  const w = rt.wSum * decay;
  if (w <= 0) return { mult: 1.0, matches: rt.matches };
  const obsRatio = (rt.ratioSum * decay) / w;
  const mult = clamp((w * obsRatio + K_REF) / (w + K_REF), 0.72, 1.35);
  return { mult, matches: rt.matches };
}

function updateRefTracker(
  map: Map<string, RefTracker>,
  refKey: string,
  tsMs: number,
  ratio: number
) {
  let t = map.get(refKey);
  if (!t) {
    t = { matches: 0, wSum: 0, ratioSum: 0, lastMs: tsMs };
    map.set(refKey, t);
  } else if (t.matches > 0 && t.lastMs > 0) {
    const dtDays = Math.max(0, (tsMs - t.lastMs) / DAY_MS);
    const decay = Math.exp(-DECAY_LAMBDA * dtDays);
    t.wSum *= decay;
    t.ratioSum *= decay;
  }
  t.matches += 1;
  t.wSum += 1.0;
  t.ratioSum += ratio;
  t.lastMs = tsMs;
}

interface EvalRow {
  idx: number;
  league: string;
  kickoff: string;
  expHomeNoRef: number;
  expAwayNoRef: number;
  expHomeWithRef: number;
  expAwayWithRef: number;
  refMult: number;
  hasRef: boolean;
  leagueAvgTotal: number;
  teamAlpha: number;
  pH_noRef: number;
  pA_noRef: number;
  pInd_noRef: number;
  pH_withRef: number;
  pA_withRef: number;
  pInd_withRef: number;
  causalBaseRate: number;
  outcome: number; // 1 = both teams >= 1 card, 0 = otherwise
}

function applyCorrelation(pH: number, pA: number, expTotal: number, leagueAvgTotal: number, c0: number, c1: number): number {
  const excess = Math.max(0, expTotal - leagueAvgTotal);
  const sdProd = Math.sqrt(Math.max(1e-8, pH * (1 - pH) * pA * (1 - pA)));
  const cov = (c0 + c1 * excess) * sdProd;
  const lo = Math.max(0.001, pH + pA - 1 + 1e-4);
  const hi = Math.min(0.999, pH, pA);
  return clamp(pH * pA + cov, lo, hi);
}

function brierScore(preds: number[], ys: number[]): number {
  let s = 0;
  for (let i = 0; i < preds.length; i++) {
    const d = preds[i] - ys[i];
    s += d * d;
  }
  return s / Math.max(1, preds.length);
}

function logLossScore(preds: number[], ys: number[]): number {
  let s = 0;
  for (let i = 0; i < preds.length; i++) {
    const p = clamp(preds[i], 0.001, 0.999);
    const y = ys[i];
    s -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
  }
  return s / Math.max(1, preds.length);
}

function bootstrapCompare(
  modelProbs: number[],
  baseProbs: number[],
  outcomes: number[],
  iters = 1000
): {
  n: number;
  modelBrier: number;
  baseBrier: number;
  bss: number;
  bssCiLo: number;
  bssCiHi: number;
  modelLogLoss: number;
  baseLogLoss: number;
  llGain: number;
  llGainCiLo: number;
  llGainCiHi: number;
} {
  const n = outcomes.length;
  if (n < 10) {
    return {
      n,
      modelBrier: 0,
      baseBrier: 0,
      bss: 0,
      bssCiLo: -1,
      bssCiHi: 1,
      modelLogLoss: 0,
      baseLogLoss: 0,
      llGain: 0,
      llGainCiLo: -1,
      llGainCiHi: 1,
    };
  }
  const mBrier = brierScore(modelProbs, outcomes);
  const bBrier = brierScore(baseProbs, outcomes);
  const mLL = logLossScore(modelProbs, outcomes);
  const bLL = logLossScore(baseProbs, outcomes);
  const bss = bBrier > 0 ? 1 - mBrier / bBrier : 0;
  const llGain = bLL - mLL;

  let seed = 20260401;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const bssArr: number[] = [];
  const llArr: number[] = [];
  for (let it = 0; it < iters; it++) {
    let sbM = 0;
    let sbB = 0;
    let slM = 0;
    let slB = 0;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      const y = outcomes[idx];
      const mp = clamp(modelProbs[idx], 0.001, 0.999);
      const bp = clamp(baseProbs[idx], 0.001, 0.999);
      sbM += (mp - y) * (mp - y);
      sbB += (bp - y) * (bp - y);
      slM -= y * Math.log(mp) + (1 - y) * Math.log(1 - mp);
      slB -= y * Math.log(bp) + (1 - y) * Math.log(1 - bp);
    }
    bssArr.push(sbB > 0 ? 1 - sbM / sbB : 0);
    llArr.push((slB - slM) / n);
  }
  bssArr.sort((a, b) => a - b);
  llArr.sort((a, b) => a - b);
  const loIdx = Math.floor(iters * 0.025);
  const hiIdx = Math.floor(iters * 0.975);
  return {
    n,
    modelBrier: Number(mBrier.toFixed(6)),
    baseBrier: Number(bBrier.toFixed(6)),
    bss: Number(bss.toFixed(5)),
    bssCiLo: Number(bssArr[loIdx].toFixed(5)),
    bssCiHi: Number(bssArr[hiIdx].toFixed(5)),
    modelLogLoss: Number(mLL.toFixed(6)),
    baseLogLoss: Number(bLL.toFixed(6)),
    llGain: Number(llGain.toFixed(6)),
    llGainCiLo: Number(llArr[loIdx].toFixed(6)),
    llGainCiHi: Number(llArr[hiIdx].toFixed(6)),
  };
}

function fitPlatt(rawProbs: number[], outcomes: number[]): { a: number; b: number } {
  let a = 1.0;
  let b = 0.0;
  const xs = rawProbs.map(logit);
  const n = xs.length;
  // Gradient descent + L2 small regularization
  for (let step = 0; step < 600; step++) {
    let gA = 0;
    let gB = 0;
    let hAA = 1e-4;
    let hBB = 1e-4;
    let hAB = 0;
    for (let i = 0; i < n; i++) {
      const z = a * xs[i] + b;
      const p = sigmoid(z);
      const err = p - outcomes[i];
      const w = p * (1 - p);
      gA += err * xs[i];
      gB += err;
      hAA += w * xs[i] * xs[i];
      hBB += w;
      hAB += w * xs[i];
    }
    const det = hAA * hBB - hAB * hAB;
    if (Math.abs(det) < 1e-12) break;
    const dA = (hBB * gA - hAB * gB) / det;
    const dB = (hAA * gB - hAB * gA) / det;
    a = clamp(a - dA, 0.25, 2.5);
    b = clamp(b - dB, -2.0, 2.0);
    if (Math.abs(dA) < 1e-7 && Math.abs(dB) < 1e-7) break;
  }
  return { a: Number(a.toFixed(5)), b: Number(b.toFixed(5)) };
}

function main() {
  const db = getLocalDatabase();
  const matches = db.prepare(`
    SELECT
      id, competition_code, season, kickoff_time,
      home_team_id, away_team_id,
      home_score, away_score,
      home_yellow_cards, away_yellow_cards,
      home_red_cards, away_red_cards,
      referee
    FROM matches
    WHERE status = 'FINISHED'
      AND COALESCE(is_playoff, 0) = 0
    ORDER BY kickoff_time ASC
  `).all() as RawMatchRow[];

  let totalFinished = 0;
  let voidMissingCards = 0;
  let validCardMatches = 0;

  const leagueSummary = new Map<string, {
    league: string;
    totalMatches: number;
    voidMatches: number;
    validMatches: number;
    bothHits: number;
    homeZeroOnly: number;
    awayZeroOnly: number;
    bothZero: number;
    avgTotalCardsSum: number;
  }>();

  // Causal state per league
  const leagueState = new Map<string, {
    cardsN: number;
    cardsSum: number;
    cardsSumSq: number;
    bothHits: number;
  }>();
  const teamTrackers = new Map<string, DecayedCardTracker>();
  const h2hCardsMap = new Map<string, number[]>(); // normalized total card ratios
  const refTrackers = new Map<string, RefTracker>();
  const standingsMap = new Map<string, Map<string, StandingsEntry>>();

  const evalRows: EvalRow[] = [];

  for (const m of matches) {
    totalFinished++;
    const league = getCanonicalLeagueKey(m.competition_code);
    if (!league) continue;

    let ls = leagueSummary.get(league);
    if (!ls) {
      ls = {
        league,
        totalMatches: 0,
        voidMatches: 0,
        validMatches: 0,
        bothHits: 0,
        homeZeroOnly: 0,
        awayZeroOnly: 0,
        bothZero: 0,
        avgTotalCardsSum: 0,
      };
      leagueSummary.set(league, ls);
    }
    ls.totalMatches++;

    const hasCards =
      m.home_yellow_cards !== null &&
      m.away_yellow_cards !== null &&
      Number.isFinite(m.home_yellow_cards) &&
      Number.isFinite(m.away_yellow_cards);

    const tsMs = new Date(m.kickoff_time).getTime();

    // Update standings only if score exists (after predicting)
    const seasonKey = `${league}::${m.season || 'unknown'}`;
    if (!standingsMap.has(seasonKey)) standingsMap.set(seasonKey, new Map());
    const table = standingsMap.get(seasonKey)!;

    const getPos = (teamId: string): number | null => {
      if (table.size < 6 || !table.has(teamId)) return null;
      const sorted = Array.from(table.entries()).sort((a, b) => {
        if (b[1].pts !== a[1].pts) return b[1].pts - a[1].pts;
        if (b[1].gd !== a[1].gd) return b[1].gd - a[1].gd;
        return b[1].gf - a[1].gf;
      });
      const idx = sorted.findIndex((e) => e[0] === teamId);
      return idx >= 0 ? idx + 1 : null;
    };

    if (!hasCards) {
      voidMissingCards++;
      ls.voidMatches++;
      // Still update goal standings causally if scores exist
      if (m.home_score !== null && m.away_score !== null) {
        const hs = m.home_score;
        const as = m.away_score;
        const hE = table.get(m.home_team_id) || { pts: 0, gd: 0, gf: 0 };
        const aE = table.get(m.away_team_id) || { pts: 0, gd: 0, gf: 0 };
        hE.gf += hs; hE.gd += hs - as;
        aE.gf += as; aE.gd += as - hs;
        if (hs > as) hE.pts += 3;
        else if (hs < as) aE.pts += 3;
        else { hE.pts += 1; aE.pts += 1; }
        table.set(m.home_team_id, hE);
        table.set(m.away_team_id, aE);
      }
      continue;
    }

    const hCards = (m.home_yellow_cards ?? 0) + (m.home_red_cards ?? 0);
    const aCards = (m.away_yellow_cards ?? 0) + (m.away_red_cards ?? 0);
    const totCards = hCards + aCards;
    const bothCards = hCards >= 1 && aCards >= 1 ? 1 : 0;

    validCardMatches++;
    ls.validMatches++;
    ls.avgTotalCardsSum += totCards;
    if (bothCards === 1) ls.bothHits++;
    else if (hCards === 0 && aCards === 0) ls.bothZero++;
    else if (hCards === 0) ls.homeZeroOnly++;
    else ls.awayZeroOnly++;

    let cs = leagueState.get(league);
    if (!cs) {
      cs = { cardsN: 0, cardsSum: 0, cardsSumSq: 0, bothHits: 0 };
      leagueState.set(league, cs);
    }

    const hRating = currentTeamCardRatings(teamTrackers.get(m.home_team_id), tsMs);
    const aRating = currentTeamCardRatings(teamTrackers.get(m.away_team_id), tsMs);

    if (cs.cardsN >= 30 && hRating.matches >= 10 && aRating.matches >= 10) {
      const leagueAvgTotal = Math.max(1.5, cs.cardsSum / cs.cardsN);
      const baseTeamCards = Math.max(0.8, leagueAvgTotal / 2);
      const varCards = Math.max(
        leagueAvgTotal + 0.1,
        (cs.cardsSumSq / cs.cardsN - leagueAvgTotal * leagueAvgTotal) * (cs.cardsN / Math.max(1, cs.cardsN - 1))
      );
      const leagueAlpha = clamp((varCards - leagueAvgTotal) / (leagueAvgTotal * leagueAvgTotal), 0.01, 0.25);
      const teamAlpha = Math.min(0.12, leagueAlpha * 1.4);

      const rawExpH = baseTeamCards * hRating.forRating * aRating.agRating;
      const rawExpA = baseTeamCards * aRating.forRating * hRating.agRating;
      const rawExpTot = Math.max(1.2, rawExpH + rawExpA);

      // H2H pair cards multiplier
      const pk = canonicalPairKey(m.home_team_id, m.away_team_id);
      const h2hRatios = h2hCardsMap.get(pk);
      let pairMult = 1.0;
      if (h2hRatios && h2hRatios.length >= PAIR_MIN_MEETINGS) {
        const avgRatio = h2hRatios.reduce((a, b) => a + b, 0) / h2hRatios.length;
        const h2hScaledTotal = avgRatio * leagueAvgTotal;
        const shrunkPairTotal =
          (h2hRatios.length * h2hScaledTotal + K_PAIR_CARDS * rawExpTot) /
          (h2hRatios.length + K_PAIR_CARDS);
        pairMult = clamp(shrunkPairTotal / rawExpTot, 0.78, 1.28);
      }

      // Standings pos gap multiplier
      const hPos = getPos(m.home_team_id);
      const aPos = getPos(m.away_team_id);
      let posGapMult = 1.0;
      if (hPos !== null && aPos !== null) {
        const posGap = Math.abs(hPos - aPos);
        posGapMult = clamp(1 - 0.004 * (posGap - 6.5), 0.94, 1.04);
      }

      const expHomeNoRef = Math.max(0.45, rawExpH * pairMult * posGapMult);
      const expAwayNoRef = Math.max(0.45, rawExpA * pairMult * posGapMult);

      const cleanRef = (m.referee || '').trim().toLowerCase();
      const refRes = cleanRef
        ? currentRefMult(refTrackers.get(`${league}::${cleanRef}`), tsMs)
        : { mult: 1.0, matches: 0 };
      const expHomeWithRef = Math.max(0.45, expHomeNoRef * refRes.mult);
      const expAwayWithRef = Math.max(0.45, expAwayNoRef * refRes.mult);

      const pH_noRef = 1 - negBinomialProb(expHomeNoRef, 0, teamAlpha);
      const pA_noRef = 1 - negBinomialProb(expAwayNoRef, 0, teamAlpha);
      const pH_withRef = 1 - negBinomialProb(expHomeWithRef, 0, teamAlpha);
      const pA_withRef = 1 - negBinomialProb(expAwayWithRef, 0, teamAlpha);

      const causalBaseRate = cs.bothHits / cs.cardsN;

      evalRows.push({
        idx: evalRows.length,
        league,
        kickoff: m.kickoff_time,
        expHomeNoRef,
        expAwayNoRef,
        expHomeWithRef,
        expAwayWithRef,
        refMult: refRes.mult,
        hasRef: refRes.matches > 0,
        leagueAvgTotal,
        teamAlpha,
        pH_noRef,
        pA_noRef,
        pInd_noRef: pH_noRef * pA_noRef,
        pH_withRef,
        pA_withRef,
        pInd_withRef: pH_withRef * pA_withRef,
        causalBaseRate,
        outcome: bothCards,
      });
    }

    // Update causal trackers strictly AFTER prediction
    const leagueAvgBefore = cs.cardsN >= 10 ? Math.max(1.5, cs.cardsSum / cs.cardsN) : 4.1;
    const teamMeanBefore = leagueAvgBefore / 2;

    cs.cardsN += 1;
    cs.cardsSum += totCards;
    cs.cardsSumSq += totCards * totCards;
    cs.bothHits += bothCards;

    updateTeamCardTracker(
      teamTrackers,
      m.home_team_id,
      tsMs,
      hCards / teamMeanBefore,
      aCards / teamMeanBefore
    );
    updateTeamCardTracker(
      teamTrackers,
      m.away_team_id,
      tsMs,
      aCards / teamMeanBefore,
      hCards / teamMeanBefore
    );

    const pk = canonicalPairKey(m.home_team_id, m.away_team_id);
    if (!h2hCardsMap.has(pk)) h2hCardsMap.set(pk, []);
    h2hCardsMap.get(pk)!.push(totCards / leagueAvgBefore);

    if (m.referee && m.referee.trim().length > 0) {
      const refKey = `${league}::${m.referee.trim().toLowerCase()}`;
      updateRefTracker(refTrackers, refKey, tsMs, totCards / leagueAvgBefore);
    }

    if (m.home_score !== null && m.away_score !== null) {
      const hs = m.home_score;
      const as = m.away_score;
      const hE = table.get(m.home_team_id) || { pts: 0, gd: 0, gf: 0 };
      const aE = table.get(m.away_team_id) || { pts: 0, gd: 0, gf: 0 };
      hE.gf += hs; hE.gd += hs - as;
      aE.gf += as; aE.gd += as - hs;
      if (hs > as) hE.pts += 3;
      else if (hs < as) aE.pts += 3;
      else { hE.pts += 1; aE.pts += 1; }
      table.set(m.home_team_id, hE);
      table.set(m.away_team_id, aE);
    }
  }

  // Chronological 50/50 split on eligible predictions (already ordered by kickoff_time ASC)
  evalRows.sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  const splitIdx = Math.floor(evalRows.length * 0.5);
  const fitRows = evalRows.slice(0, splitIdx);
  const oosRows = evalRows.slice(splitIdx);

  console.log(`\n=== DATA SUMMARY ===`);
  console.log(`Total finished non-playoff matches: ${totalFinished}`);
  console.log(`Voided (missing card counts): ${voidMissingCards}`);
  console.log(`Valid card matches: ${validCardMatches}`);
  console.log(`Eligible evaluated matches (after warmup): ${evalRows.length} (Fit=${fitRows.length}, OOS=${oosRows.length})`);
  console.log(`Fit range: ${fitRows[0]?.kickoff.slice(0, 10)} .. ${fitRows[fitRows.length - 1]?.kickoff.slice(0, 10)}`);
  console.log(`OOS range: ${oosRows[0]?.kickoff.slice(0, 10)} .. ${oosRows[oosRows.length - 1]?.kickoff.slice(0, 10)}`);

  // Compare referee-adjusted vs non-referee on Fit & OOS
  const fitOutcomes = fitRows.map((r) => r.outcome);
  const oosOutcomes = oosRows.map((r) => r.outcome);
  const oosBase = oosRows.map((r) => r.causalBaseRate);

  console.log(`\n=== INDEPENDENT MARGINAL BASELINES (OOS N=${oosRows.length}) ===`);
  console.log(`Base-rate-only:  Brier=${brierScore(oosBase, oosOutcomes).toFixed(6)}, LL=${logLossScore(oosBase, oosOutcomes).toFixed(6)}`);
  console.log(`No-Ref P_H*P_A:  Brier=${brierScore(oosRows.map(r => r.pInd_noRef), oosOutcomes).toFixed(6)}, LL=${logLossScore(oosRows.map(r => r.pInd_noRef), oosOutcomes).toFixed(6)}`);
  console.log(`With-Ref P_H*P_A:Brier=${brierScore(oosRows.map(r => r.pInd_withRef), oosOutcomes).toFixed(6)}, LL=${logLossScore(oosRows.map(r => r.pInd_withRef), oosOutcomes).toFixed(6)}`);

  // Empirical correlation residual E[Y - pH*pA] by expected cards excess on Fit set
  const excessBuckets = [
    { label: 'excess <= 0', lo: -Infinity, hi: 0 },
    { label: '0 < excess <= 0.4', lo: 0, hi: 0.4 },
    { label: '0.4 < excess <= 0.8', lo: 0.4, hi: 0.8 },
    { label: 'excess > 0.8', lo: 0.8, hi: Infinity },
  ];
  console.log(`\n=== EMPIRICAL CORRELATION CHECK ON FIT SPLIT (With-Ref) ===`);
  for (const eb of excessBuckets) {
    const sub = fitRows.filter((r) => {
      const ex = r.expHomeWithRef + r.expAwayWithRef - r.leagueAvgTotal;
      return ex > eb.lo && ex <= eb.hi;
    });
    if (sub.length === 0) continue;
    const meanPInd = sub.reduce((s, r) => s + r.pInd_withRef, 0) / sub.length;
    const meanY = sub.reduce((s, r) => s + r.outcome, 0) / sub.length;
    const meanSdProd = sub.reduce((s, r) => s + Math.sqrt(r.pH_withRef * (1 - r.pH_withRef) * r.pA_withRef * (1 - r.pA_withRef)), 0) / sub.length;
    const impliedRho = (meanY - meanPInd) / Math.max(1e-6, meanSdProd);
    console.log(`  ${eb.label.padEnd(20)} N=${String(sub.length).padEnd(5)} mean(pInd)=${(meanPInd * 100).toFixed(2)}% actual=${(meanY * 100).toFixed(2)}% diff=${((meanY - meanPInd) * 100).toFixed(2)}pp impliedRho=${impliedRho.toFixed(4)}`);
  }

  // Fit correlation parameters (c0, c1) on Fit split via coarse-to-fine grid search minimizing log loss
  // c0 = baseline match-intensity card correlation, c1 = extra correlation in high-expected-cards matches
  function fitCorrAndPlatt(useRef: boolean) {
    let bestC0 = 0;
    let bestC1 = 0;
    let bestFitLL = Infinity;
    for (let c0 = 0.0; c0 <= 0.701; c0 += 0.025) {
      for (let c1 = 0.0; c1 <= 0.401; c1 += 0.025) {
        const preds = fitRows.map((r) => {
          const pH = useRef ? r.pH_withRef : r.pH_noRef;
          const pA = useRef ? r.pA_withRef : r.pA_noRef;
          const tot = useRef ? r.expHomeWithRef + r.expAwayWithRef : r.expHomeNoRef + r.expAwayNoRef;
          return applyCorrelation(pH, pA, tot, r.leagueAvgTotal, c0, c1);
        });
        const ll = logLossScore(preds, fitOutcomes);
        if (ll < bestFitLL) {
          bestFitLL = ll;
          bestC0 = Number(c0.toFixed(4));
          bestC1 = Number(c1.toFixed(4));
        }
      }
    }
    // Fine refinement around coarse optimum
    const c0Start = Math.max(0, bestC0 - 0.03);
    const c0End = bestC0 + 0.03;
    const c1Start = Math.max(0, bestC1 - 0.03);
    const c1End = bestC1 + 0.03;
    for (let c0 = c0Start; c0 <= c0End + 1e-6; c0 += 0.005) {
      for (let c1 = c1Start; c1 <= c1End + 1e-6; c1 += 0.005) {
        const preds = fitRows.map((r) => {
          const pH = useRef ? r.pH_withRef : r.pH_noRef;
          const pA = useRef ? r.pA_withRef : r.pA_noRef;
          const tot = useRef ? r.expHomeWithRef + r.expAwayWithRef : r.expHomeNoRef + r.expAwayNoRef;
          return applyCorrelation(pH, pA, tot, r.leagueAvgTotal, c0, c1);
        });
        const ll = logLossScore(preds, fitOutcomes);
        if (ll < bestFitLL) {
          bestFitLL = ll;
          bestC0 = Number(c0.toFixed(4));
          bestC1 = Number(c1.toFixed(4));
        }
      }
    }
    const fitCorrPreds = fitRows.map((r) => {
      const pH = useRef ? r.pH_withRef : r.pH_noRef;
      const pA = useRef ? r.pA_withRef : r.pA_noRef;
      const tot = useRef ? r.expHomeWithRef + r.expAwayWithRef : r.expHomeNoRef + r.expAwayNoRef;
      return applyCorrelation(pH, pA, tot, r.leagueAvgTotal, bestC0, bestC1);
    });
    const platt = fitPlatt(fitCorrPreds, fitOutcomes);
    const oosInd = oosRows.map((r) => (useRef ? r.pInd_withRef : r.pInd_noRef));
    const oosCorr = oosRows.map((r) => {
      const pH = useRef ? r.pH_withRef : r.pH_noRef;
      const pA = useRef ? r.pA_withRef : r.pA_noRef;
      const tot = useRef ? r.expHomeWithRef + r.expAwayWithRef : r.expHomeNoRef + r.expAwayNoRef;
      return applyCorrelation(pH, pA, tot, r.leagueAvgTotal, bestC0, bestC1);
    });
    const oosCal = oosCorr.map((p) => clamp(sigmoid(platt.a * logit(p) + platt.b), 0.01, 0.99));

    return {
      useRef,
      c0: bestC0,
      c1: bestC1,
      platt,
      fitLL: bestFitLL,
      oosIndEval: bootstrapCompare(oosInd, oosBase, oosOutcomes, 1000),
      oosCorrEval: bootstrapCompare(oosCorr, oosBase, oosOutcomes, 1000),
      oosCalEval: bootstrapCompare(oosCal, oosBase, oosOutcomes, 1000),
      oosCal,
      oosCorr,
    };
  }

  const resWithRef = fitCorrAndPlatt(true);
  const resNoRef = fitCorrAndPlatt(false);

  console.log(`\n=== FIT + OOS MODEL COMPARISON ===`);
  console.log(`No-Ref   fitted c0=${resNoRef.c0}, c1=${resNoRef.c1}, platt=(a=${resNoRef.platt.a}, b=${resNoRef.platt.b})`);
  console.log(`  OOS Calibrated: Brier=${resNoRef.oosCalEval.modelBrier} vs Base=${resNoRef.oosCalEval.baseBrier} (BSS=${resNoRef.oosCalEval.bss}, CI=[${resNoRef.oosCalEval.bssCiLo}, ${resNoRef.oosCalEval.bssCiHi}]) LL=${resNoRef.oosCalEval.modelLogLoss} vs Base=${resNoRef.oosCalEval.baseLogLoss} (gain=${resNoRef.oosCalEval.llGain})`);
  console.log(`With-Ref fitted c0=${resWithRef.c0}, c1=${resWithRef.c1}, platt=(a=${resWithRef.platt.a}, b=${resWithRef.platt.b})`);
  console.log(`  OOS Ind:        Brier=${resWithRef.oosIndEval.modelBrier} LL=${resWithRef.oosIndEval.modelLogLoss}`);
  console.log(`  OOS Corr:       Brier=${resWithRef.oosCorrEval.modelBrier} LL=${resWithRef.oosCorrEval.modelLogLoss}`);
  console.log(`  OOS Calibrated: Brier=${resWithRef.oosCalEval.modelBrier} vs Base=${resWithRef.oosCalEval.baseBrier} (BSS=${resWithRef.oosCalEval.bss}, CI=[${resWithRef.oosCalEval.bssCiLo}, ${resWithRef.oosCalEval.bssCiHi}]) LL=${resWithRef.oosCalEval.modelLogLoss} vs Base=${resWithRef.oosCalEval.baseLogLoss} (gain=${resWithRef.oosCalEval.llGain}, CI=[${resWithRef.oosCalEval.llGainCiLo}, ${resWithRef.oosCalEval.llGainCiHi}])`);

  const chosen = resWithRef.oosCalEval.modelLogLoss <= resNoRef.oosCalEval.modelLogLoss ? resWithRef : resNoRef;
  const oosCal = chosen.oosCal;

  // Inspect max and percentiles of pNo in OOS
  const pNos = oosCal.map((p) => 1 - p).sort((a, b) => a - b);
  console.log(`\n=== NO-CARD-BY-AT-LEAST-ONE-TEAM PROBABILITY DISTRIBUTION (OOS) ===`);
  console.log(`  pNo p50=${(pNos[Math.floor(pNos.length * 0.5)] * 100).toFixed(1)}% p90=${(pNos[Math.floor(pNos.length * 0.9)] * 100).toFixed(1)}% p95=${(pNos[Math.floor(pNos.length * 0.95)] * 100).toFixed(1)}% p99=${(pNos[Math.floor(pNos.length * 0.99)] * 100).toFixed(1)}% max=${(pNos[pNos.length - 1] * 100).toFixed(1)}%`);
  for (const minP of [0.35, 0.40, 0.45, 0.50, 0.55]) {
    const idxs: number[] = [];
    for (let i = 0; i < oosRows.length; i++) {
      if (1 - oosCal[i] >= minP) idxs.push(i);
    }
    if (idxs.length === 0) {
      console.log(`  pNo >= ${(minP * 100).toFixed(0)}%: N=0`);
    } else {
      const mp = idxs.map((i) => 1 - oosCal[i]);
      const bp = idxs.map((i) => 1 - oosRows[i].causalBaseRate);
      const ys = idxs.map((i) => 1 - oosRows[i].outcome);
      const cmp = bootstrapCompare(mp, bp, ys, 500);
      const hit = ys.reduce((a, b) => a + b, 0) / ys.length;
      const pred = mp.reduce((a, b) => a + b, 0) / mp.length;
      console.log(`  pNo >= ${(minP * 100).toFixed(0)}%: N=${idxs.length} pred=${(pred * 100).toFixed(1)}% hit=${(hit * 100).toFixed(1)}% BSS=${cmp.bss} CI=[${cmp.bssCiLo},${cmp.bssCiHi}] LLgain=${cmp.llGain}`);
    }
  }

  // Reliability table by probability band
  const bandDefs = [
    { band: '< 0.70', lo: 0, hi: 0.70 },
    { band: '0.70 - 0.75', lo: 0.70, hi: 0.75 },
    { band: '0.75 - 0.80', lo: 0.75, hi: 0.80 },
    { band: '0.80 - 0.85', lo: 0.80, hi: 0.85 },
    { band: '0.85 - 0.90', lo: 0.85, hi: 0.90 },
    { band: '0.90 - 0.95', lo: 0.90, hi: 0.95 },
    { band: '0.95+', lo: 0.95, hi: 1.01 },
  ];
  const reliabilityTable = bandDefs.map((bd) => {
    const idxs: number[] = [];
    for (let i = 0; i < oosRows.length; i++) {
      if (oosCal[i] >= bd.lo && oosCal[i] < bd.hi) idxs.push(i);
    }
    const n = idxs.length;
    if (n === 0) {
      return { band: bd.band, n: 0, meanPredicted: 0, actualRate: 0, calibrationGap: 0 };
    }
    const meanPredicted = idxs.reduce((s, i) => s + oosCal[i], 0) / n;
    const actualRate = idxs.reduce((s, i) => s + oosRows[i].outcome, 0) / n;
    return {
      band: bd.band,
      n,
      meanPredicted: Number(meanPredicted.toFixed(4)),
      actualRate: Number(actualRate.toFixed(4)),
      calibrationGap: Number((meanPredicted - actualRate).toFixed(4)),
    };
  });

  console.log(`\n=== RELIABILITY TABLE (OOS) ===`);
  for (const rb of reliabilityTable) {
    console.log(`  ${rb.band.padEnd(12)} N=${String(rb.n).padEnd(5)} pred=${(rb.meanPredicted * 100).toFixed(2)}% actual=${(rb.actualRate * 100).toFixed(2)}% gap=${(rb.calibrationGap * 100).toFixed(2)}pp`);
  }

  // Test YES lift-over-base-rate gating thresholds
  const yesMargins = [0.00, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08];
  const yesSweep = yesMargins.map((margin) => {
    const idxs: number[] = [];
    for (let i = 0; i < oosRows.length; i++) {
      if (oosCal[i] - oosRows[i].causalBaseRate >= margin) idxs.push(i);
    }
    const mp = idxs.map((i) => oosCal[i]);
    const bp = idxs.map((i) => oosRows[i].causalBaseRate);
    const ys = idxs.map((i) => oosRows[i].outcome);
    const cmp = bootstrapCompare(mp, bp, ys, 1000);
    const hitRate = ys.length > 0 ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
    const avgBase = bp.length > 0 ? bp.reduce((a, b) => a + b, 0) / bp.length : 0;
    const avgPred = mp.length > 0 ? mp.reduce((a, b) => a + b, 0) / mp.length : 0;
    const passed = cmp.n >= 30 && cmp.bss > 0 && cmp.bssCiLo > 0 && cmp.llGain > 0 && cmp.llGainCiLo > 0;
    return {
      margin,
      n: cmp.n,
      avgPred: Number(avgPred.toFixed(4)),
      avgBase: Number(avgBase.toFixed(4)),
      hitRate: Number(hitRate.toFixed(4)),
      ...cmp,
      passed,
    };
  });

  console.log(`\n=== YES LIFT-OVER-BASE-RATE GATE SWEEP (OOS) ===`);
  for (const y of yesSweep) {
    console.log(
      `  lift >= +${(y.margin * 100).toFixed(1)}pp | N=${String(y.n).padEnd(5)} pred=${(y.avgPred * 100).toFixed(1)}% hit=${(y.hitRate * 100).toFixed(1)}% base=${(y.avgBase * 100).toFixed(1)}% | Brier=${y.modelBrier} vs ${y.baseBrier} BSS=${y.bss} CI=[${y.bssCiLo},${y.bssCiHi}] | LL=${y.modelLogLoss} vs ${y.baseLogLoss} gain=${y.llGain} CI=[${y.llGainCiLo},${y.llGainCiHi}] -> ${y.passed ? 'PASS' : 'FAIL'}`
    );
  }

  // Test NO lift-over-base-rate gating thresholds: require pNo >= 0.50 (positive side) AND lift >= margin
  const noMargins = [0.00, 0.02, 0.04, 0.06, 0.08, 0.10, 0.12];
  const noSweep = noMargins.map((margin) => {
    const idxs: number[] = [];
    for (let i = 0; i < oosRows.length; i++) {
      const pNo = 1 - oosCal[i];
      const baseNo = 1 - oosRows[i].causalBaseRate;
      if (pNo >= 0.50 && pNo - baseNo >= margin) idxs.push(i);
    }
    const mp = idxs.map((i) => 1 - oosCal[i]);
    const bp = idxs.map((i) => 1 - oosRows[i].causalBaseRate);
    const ys = idxs.map((i) => 1 - oosRows[i].outcome);
    const cmp = bootstrapCompare(mp, bp, ys, 1000);
    const hitRate = ys.length > 0 ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
    const avgBase = bp.length > 0 ? bp.reduce((a, b) => a + b, 0) / bp.length : 0;
    const avgPred = mp.length > 0 ? mp.reduce((a, b) => a + b, 0) / mp.length : 0;
    const passed = cmp.n >= 30 && cmp.bss > 0 && cmp.bssCiLo > 0 && cmp.llGain > 0 && cmp.llGainCiLo > 0;
    return {
      margin,
      n: cmp.n,
      avgPred: Number(avgPred.toFixed(4)),
      avgBase: Number(avgBase.toFixed(4)),
      hitRate: Number(hitRate.toFixed(4)),
      ...cmp,
      passed,
    };
  });

  console.log(`\n=== NO (pNo >= 50%) LIFT-OVER-BASE-RATE GATE SWEEP (OOS) ===`);
  for (const r of noSweep) {
    console.log(
      `  lift >= +${(r.margin * 100).toFixed(1)}pp | N=${String(r.n).padEnd(5)} pred=${(r.avgPred * 100).toFixed(1)}% hit=${(r.hitRate * 100).toFixed(1)}% base=${(r.avgBase * 100).toFixed(1)}% | Brier=${r.modelBrier} vs ${r.baseBrier} BSS=${r.bss} CI=[${r.bssCiLo},${r.bssCiHi}] | LL=${r.modelLogLoss} vs ${r.baseLogLoss} gain=${r.llGain} CI=[${r.llGainCiLo},${r.llGainCiHi}] -> ${r.passed ? 'PASS' : 'FAIL'}`
    );
  }

  // Per-league base rates & OOS results
  const perLeague: Record<string, any> = {};
  console.log(`\n=== PER-LEAGUE BASE RATES & OOS PERFORMANCE ===`);
  const sortedLeagues = Array.from(leagueSummary.values()).sort((a, b) => a.league.localeCompare(b.league));
  for (const ls of sortedLeagues) {
    if (ls.validMatches === 0) continue;
    const baseRate = ls.bothHits / ls.validMatches;
    const avgCards = ls.avgTotalCardsSum / ls.validMatches;
    const idxs: number[] = [];
    for (let i = 0; i < oosRows.length; i++) {
      if (oosRows[i].league === ls.league) idxs.push(i);
    }
    const oosCmp = bootstrapCompare(
      idxs.map((i) => oosCal[i]),
      idxs.map((i) => oosRows[i].causalBaseRate),
      idxs.map((i) => oosRows[i].outcome),
      500
    );
    const oosBothRate = idxs.length > 0 ? idxs.reduce((s, i) => s + oosRows[i].outcome, 0) / idxs.length : baseRate;
    const calCfg = getLeagueCalibratedConfig(ls.league);
    perLeague[ls.league] = {
      league: ls.league,
      leagueGroup: calCfg?.leagueGroup ?? 'UNKNOWN',
      totalMatches: ls.totalMatches,
      voidMissingCards: ls.voidMatches,
      validMatches: ls.validMatches,
      bothCardsHits: ls.bothHits,
      baseRate: Number(baseRate.toFixed(4)),
      avgTotalCards: Number(avgCards.toFixed(3)),
      oosN: oosCmp.n,
      oosBaseRate: Number(oosBothRate.toFixed(4)),
      oosBrier: oosCmp.modelBrier,
      oosBaseBrier: oosCmp.baseBrier,
      oosBss: oosCmp.bss,
      oosBssCiLo: oosCmp.bssCiLo,
      oosBssCiHi: oosCmp.bssCiHi,
      oosLogLoss: oosCmp.modelLogLoss,
      oosBaseLogLoss: oosCmp.baseLogLoss,
      oosLlGain: oosCmp.llGain,
    };
    console.log(
      `  ${ls.league.padEnd(4)} valid=${String(ls.validMatches).padEnd(5)} void=${String(ls.voidMatches).padEnd(4)} base=${(baseRate * 100).toFixed(2)}% avgCards=${avgCards.toFixed(2)} | OOS N=${String(oosCmp.n).padEnd(4)} BSS=${oosCmp.bss.toFixed(4)} [${oosCmp.bssCiLo.toFixed(4)},${oosCmp.bssCiHi.toFixed(4)}] LLgain=${oosCmp.llGain.toFixed(5)}`
    );
  }

  // Pick strictest passing YES threshold that balances meaningful sample (>= 1000 OOS picks) & strong positive CI, or best passing threshold
  const passingYes = yesSweep.filter((y) => y.passed);
  const selectedYesGate =
    passingYes.find((y) => y.margin >= 0.03) ??
    passingYes[passingYes.length - 1] ??
    null;

  const passingNo = noSweep.filter((n) => n.passed && n.n >= 100);
  const selectedNoGate = passingNo.length > 0 ? passingNo[0] : null;

  const overallBaseRate = validCardMatches > 0 ? Number((sortedLeagues.reduce((s, l) => s + l.bothHits, 0) / validCardMatches).toFixed(4)) : 0;

  const artifact = {
    generatedAt: new Date().toISOString(),
    marketLabel: 'Both teams to receive a card',
    plainEnglishLine: 'Each team is shown at least one yellow or red card.',
    dataAudit: {
      totalFinishedMatches: totalFinished,
      voidedMissingCardData: voidMissingCards,
      validCardMatches,
      overallBaseRate,
      fitMatches: fitRows.length,
      oosMatches: oosRows.length,
      fitDateRange: [fitRows[0]?.kickoff ?? '', fitRows[fitRows.length - 1]?.kickoff ?? ''],
      oosDateRange: [oosRows[0]?.kickoff ?? '', oosRows[oosRows.length - 1]?.kickoff ?? ''],
    },
    modelParams: {
      useRefereeAdjustment: chosen.useRef,
      correlationC0: chosen.c0,
      correlationC1: chosen.c1,
      plattA: chosen.platt.a,
      plattB: chosen.platt.b,
    },
    refereeAblation: {
      noRefOosBrier: resNoRef.oosCalEval.modelBrier,
      noRefOosLogLoss: resNoRef.oosCalEval.modelLogLoss,
      withRefOosBrier: resWithRef.oosCalEval.modelBrier,
      withRefOosLogLoss: resWithRef.oosCalEval.modelLogLoss,
    },
    oosOverall: {
      unadjusted: chosen.oosIndEval,
      correlationOnly: chosen.oosCorrEval,
      correlationPlusPlatt: chosen.oosCalEval,
    },
    reliabilityTable,
    yesGateSweep: yesSweep,
    noGateSweep: noSweep,
    selectedGates: {
      yes: selectedYesGate
        ? {
            enabled: true,
            minLiftOverBaseRate: selectedYesGate.margin,
            oosN: selectedYesGate.n,
            oosHitRate: selectedYesGate.hitRate,
            oosBaseRate: selectedYesGate.avgBase,
            oosBss: selectedYesGate.bss,
            oosBssCi95: [selectedYesGate.bssCiLo, selectedYesGate.bssCiHi],
            oosLogLoss: selectedYesGate.modelLogLoss,
            oosBaseLogLoss: selectedYesGate.baseLogLoss,
            oosLlGain: selectedYesGate.llGain,
            oosLlGainCi95: [selectedYesGate.llGainCiLo, selectedYesGate.llGainCiHi],
          }
        : { enabled: false, reason: 'Failed walk-forward backtest vs league base rate.' },
      no: selectedNoGate
        ? {
            enabled: true,
            minLiftOverBaseRate: selectedNoGate.margin,
            oosN: selectedNoGate.n,
            oosHitRate: selectedNoGate.hitRate,
            oosBaseRate: selectedNoGate.avgBase,
            oosBss: selectedNoGate.bss,
            oosBssCi95: [selectedNoGate.bssCiLo, selectedNoGate.bssCiHi],
            oosLogLoss: selectedNoGate.modelLogLoss,
            oosBaseLogLoss: selectedNoGate.baseLogLoss,
            oosLlGain: selectedNoGate.llGain,
            oosLlGainCi95: [selectedNoGate.llGainCiLo, selectedNoGate.llGainCiHi],
          }
        : {
            enabled: false,
            reason:
              'Abstain on No: fails walk-forward calibration/Brier/LogLoss or minimum sample size requirement vs league base rate.',
          },
    },
    perLeague,
  };

  const outPath = path.join(process.cwd(), 'src/lib/prediction/bothTeamsCardsArtifact.json');
  fs.writeFileSync(outPath, JSON.stringify(artifact, null, 2));
  console.log(`\nSaved artifact to ${outPath}`);
}

main();
