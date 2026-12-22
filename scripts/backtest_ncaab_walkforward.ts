/**
 * Strict chronological walk-forward backtest on NCAAB 2025-26 using 2024-25 as prior history.
 * Strictly zero lookahead: every game is projected BEFORE updating league/team state.
 * Sweeps seasonCarryover values and evaluates empirical 90% interval calibration buckets
 * so maxTotalStd and seasonCarryover are selected from data, not by hand.
 */

import { getLocalDatabase } from '../src/lib/supabase/client';
import {
  createLeagueState,
  LEAGUE_HYPERPARAMS,
  normCdf,
  projectBasketballGame,
  updateLeagueStateWithGame,
} from '../src/lib/basketball/model';
import {
  buildCalibrationBuckets,
  evaluateCalibratorsTimeOrdered,
  runLeagueWalkForwardBacktest,
} from '../src/lib/basketball/calibration';
import type { StoredBbGame } from '../src/lib/basketball/store';

function loadNcaabGames(): StoredBbGame[] {
  const db = getLocalDatabase();
  if (!db) throw new Error('Local SQLite DB unavailable');
  const rows = db
    .prepare(
      `SELECT id, league, season, game_date, kickoff_utc, home_id, away_id, neutral, status,
              home_pts, away_pts, h1_home, h1_away, ot_periods, q_scores, source
       FROM bb_games
       WHERE league = 'NCAAB' AND status = 'FINISHED'
         AND season IN ('2024-25', '2025-26')
         AND home_pts IS NOT NULL AND away_pts IS NOT NULL
       ORDER BY game_date ASC, kickoff_utc ASC, id ASC`
    )
    .all() as any[];

  return rows.map((r) => ({
    id: String(r.id),
    league: 'NCAAB' as const,
    season: String(r.season),
    game_date: String(r.game_date).slice(0, 10),
    kickoff_utc: r.kickoff_utc ? String(r.kickoff_utc) : null,
    home_id: String(r.home_id),
    away_id: String(r.away_id),
    neutral: Boolean(r.neutral),
    status: 'FINISHED' as const,
    home_pts: Number(r.home_pts),
    away_pts: Number(r.away_pts),
    h1_home: r.h1_home !== null && r.h1_home !== undefined ? Number(r.h1_home) : null,
    h1_away: r.h1_away !== null && r.h1_away !== undefined ? Number(r.h1_away) : null,
    ot_periods: Number(r.ot_periods) || 0,
    q_scores: typeof r.q_scores === 'string' && r.q_scores ? JSON.parse(r.q_scores) : r.q_scores || null,
    source: String(r.source || ''),
  }));
}

function runForCarryover(games: StoredBbGame[], carryover: number) {
  const prevCarry = LEAGUE_HYPERPARAMS.NCAAB.seasonCarryover;
  const prevMaxStd = LEAGUE_HYPERPARAMS.NCAAB.maxTotalStd;
  LEAGUE_HYPERPARAMS.NCAAB.seasonCarryover = carryover;
  // Disable maxTotalStd cutoff during diagnostic sweep so we observe the full std distribution
  LEAGUE_HYPERPARAMS.NCAAB.maxTotalStd = 999;

  const state = createLeagueState('NCAAB');
  // Prior-only baseline trackers
  let priorNonNeutral = 0;
  let priorHomeWins = 0;
  let priorNonNeutralMarginSum = 0;
  let priorNonNeutralMarginSqSum = 0;
  let priorTotalGames = 0;
  let priorTotalSum = 0;
  let priorAllHomeWins = 0;

  const records: Array<{
    isEarlySeason: boolean;
    needsHistory: boolean;
    predHomeWin: number;
    predMargin: number;
    predTotal: number;
    actualHomeWin: number;
    actualMargin: number;
    actualTotal: number;
    gameTotalStd: number;
    intervalWidth90: number;
    in90: boolean;
    baseRateWin: number;
    homeAdvOnlyWin: number;
    homeAdvOnlyMargin: number;
    leagueAvgTotal: number;
  }> = [];

  for (const g of games) {
    const proj = projectBasketballGame(state, g);
    const actualHome = g.home_pts!;
    const actualAway = g.away_pts!;
    const actualMargin = actualHome - actualAway;
    const actualTotal = actualHome + actualAway;
    const actualHomeWin = actualHome > actualAway ? 1 : actualHome < actualAway ? 0 : 0.5;

    if (g.season === '2025-26' && actualHome !== actualAway) {
      // Margin std from projected team stds & covariance
      const marginVar = Math.max(
        25,
        proj.homeStd * proj.homeStd + proj.awayStd * proj.awayStd - 2 * proj.teamCovariance
      );
      const marginStd = Math.sqrt(marginVar);
      const predMargin = proj.homeMean - proj.awayMean;
      const predHomeWin = Math.max(0.001, Math.min(0.999, normCdf(predMargin / marginStd)));
      const in90 = Math.abs(actualTotal - proj.gameTotalMean) <= 1.6449 * proj.gameTotalStd;

      // Baselines from strictly prior finished games
      const baseRateWin = g.neutral
        ? 0.5
        : priorNonNeutral >= 20
        ? priorHomeWins / priorNonNeutral
        : 0.65;
      const priorHaMean = g.neutral
        ? 0
        : priorNonNeutral >= 20
        ? priorNonNeutralMarginSum / priorNonNeutral
        : 3.4;
      const priorHaVar =
        priorNonNeutral >= 20
          ? Math.max(
              64,
              priorNonNeutralMarginSqSum / priorNonNeutral -
                Math.pow(priorNonNeutralMarginSum / priorNonNeutral, 2)
            )
          : 196;
      const homeAdvOnlyWin = Math.max(
        0.001,
        Math.min(0.999, normCdf(priorHaMean / Math.sqrt(priorHaVar)))
      );
      const leagueAvgTotal = priorTotalGames >= 20 ? priorTotalSum / priorTotalGames : 144.0;

      records.push({
        isEarlySeason: proj.isEarlySeason,
        needsHistory: proj.needsHistory,
        predHomeWin,
        predMargin,
        predTotal: proj.gameTotalMean,
        actualHomeWin,
        actualMargin,
        actualTotal,
        gameTotalStd: proj.gameTotalStd,
        intervalWidth90: proj.intervalWidth90,
        in90,
        baseRateWin,
        homeAdvOnlyWin,
        homeAdvOnlyMargin: priorHaMean,
        leagueAvgTotal,
      });
    }

    // Update prior-only baseline trackers AFTER recording prediction
    priorTotalGames += 1;
    priorTotalSum += actualTotal;
    if (actualHome > actualAway) priorAllHomeWins += 1;
    if (!g.neutral && actualHome !== actualAway) {
      priorNonNeutral += 1;
      if (actualHome > actualAway) priorHomeWins += 1;
      priorNonNeutralMarginSum += actualMargin;
      priorNonNeutralMarginSqSum += actualMargin * actualMargin;
    }

    updateLeagueStateWithGame(state, g, proj);
  }

  LEAGUE_HYPERPARAMS.NCAAB.seasonCarryover = prevCarry;
  LEAGUE_HYPERPARAMS.NCAAB.maxTotalStd = prevMaxStd;

  const evalSet = records.filter((r) => !r.needsHistory);
  const earlySet = evalSet.filter((r) => r.isEarlySeason);
  const steadySet = evalSet.filter((r) => !r.isEarlySeason);

  const summarize = (arr: typeof evalSet) => {
    const n = arr.length;
    if (n === 0) return null;
    let brier = 0;
    let baseBrier = 0;
    let haBrier = 0;
    let marginMae = 0;
    let haMarginMae = 0;
    let totalMae = 0;
    let avgTotalMae = 0;
    let in90 = 0;
    let widthSum = 0;
    let stdSum = 0;
    const bins = Array.from({ length: 10 }, () => ({ n: 0, pSum: 0, ySum: 0 }));

    for (const r of arr) {
      brier += (r.predHomeWin - r.actualHomeWin) ** 2;
      baseBrier += (r.baseRateWin - r.actualHomeWin) ** 2;
      haBrier += (r.homeAdvOnlyWin - r.actualHomeWin) ** 2;
      marginMae += Math.abs(r.actualMargin - r.predMargin);
      haMarginMae += Math.abs(r.actualMargin - r.homeAdvOnlyMargin);
      totalMae += Math.abs(r.actualTotal - r.predTotal);
      avgTotalMae += Math.abs(r.actualTotal - r.leagueAvgTotal);
      if (r.in90) in90 += 1;
      widthSum += r.intervalWidth90;
      stdSum += r.gameTotalStd;

      const bi = Math.min(9, Math.max(0, Math.floor(r.predHomeWin * 10)));
      bins[bi].n += 1;
      bins[bi].pSum += r.predHomeWin;
      bins[bi].ySum += r.actualHomeWin;
    }

    let ece = 0;
    for (const b of bins) {
      if (b.n > 0) {
        ece += (b.n / n) * Math.abs(b.pSum / b.n - b.ySum / b.n);
      }
    }

    return {
      n,
      brier: +(brier / n).toFixed(4),
      baseBrier: +(baseBrier / n).toFixed(4),
      haBrier: +(haBrier / n).toFixed(4),
      ece: +ece.toFixed(4),
      marginMae: +(marginMae / n).toFixed(2),
      haMarginMae: +(haMarginMae / n).toFixed(2),
      totalMae: +(totalMae / n).toFixed(2),
      avgTotalMae: +(avgTotalMae / n).toFixed(2),
      cov90: +(in90 / n).toFixed(4),
      meanStd: +(stdSum / n).toFixed(2),
      meanWidth90: +(widthSum / n).toFixed(1),
      bins: bins
        .map((b, i) => ({
          range: `${(i / 10).toFixed(1)}-${((i + 1) / 10).toFixed(1)}`,
          n: b.n,
          pred: b.n ? +(b.pSum / b.n).toFixed(3) : null,
          obs: b.n ? +(b.ySum / b.n).toFixed(3) : null,
        }))
        .filter((b) => b.n > 0),
    };
  };

  // Std bucket analysis for threshold selection
  const stdBuckets = [
    { label: '<=16', test: (s: number) => s <= 16 },
    { label: '16-17', test: (s: number) => s > 16 && s <= 17 },
    { label: '17-18', test: (s: number) => s > 17 && s <= 18 },
    { label: '18-19', test: (s: number) => s > 18 && s <= 19 },
    { label: '19-20', test: (s: number) => s > 19 && s <= 20 },
    { label: '20-21', test: (s: number) => s > 20 && s <= 21 },
    { label: '21-22', test: (s: number) => s > 21 && s <= 22 },
    { label: '>22', test: (s: number) => s > 22 },
  ].map((b) => {
    const sub = evalSet.filter((r) => b.test(r.gameTotalStd));
    const sm = summarize(sub);
    return {
      bucket: b.label,
      n: sub.length,
      totalMae: sm?.totalMae ?? null,
      brier: sm?.brier ?? null,
      cov90: sm?.cov90 ?? null,
      meanWidth90: sm?.meanWidth90 ?? null,
    };
  });

  return {
    carryover,
    total2025_26: records.length,
    abstainedHistory: records.length - evalSet.length,
    all: summarize(evalSet),
    early: summarize(earlySet),
    steady: summarize(steadySet),
    stdBuckets,
    evalSet,
  };
}

function main() {
  const games = loadNcaabGames();
  console.log(`Loaded ${games.length} finished NCAAB games (2024-25 + 2025-26)`);

  const carryovers = [0.0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const results = carryovers.map((c) => runForCarryover(games, c));

  console.log('\n=== CARRY-OVER SWEEP (2025-26 walk-forward, all evaluated games) ===');
  for (const r of results) {
    const a = r.all!;
    const e = r.early!;
    console.log(
      `carry=${r.carryover.toFixed(1)} | n=${a.n} (early=${e.n}, abst=${r.abstainedHistory}) | Brier=${a.brier} (base=${a.baseBrier}, ha=${a.haBrier}) | ECE=${a.ece} | marginMAE=${a.marginMae} (ha=${a.haMarginMae}) | totalMAE=${a.totalMae} (avg=${a.avgTotalMae}) | cov90=${(a.cov90 * 100).toFixed(1)}% width90=${a.meanWidth90}`
    );
  }

  const best = [...results].sort((a, b) => a.all!.brier - b.all!.brier)[0];
  console.log(`\nBEST CARRY-OVER BY WIN BRIER: ${best.carryover.toFixed(1)} (Brier=${best.all!.brier}, totalMAE=${best.all!.totalMae}, marginMAE=${best.all!.marginMae})`);

  console.log('\n=== STD BUCKETS (at best carryover) ===');
  for (const b of best.stdBuckets) {
    if (b.n === 0) continue;
    console.log(`std ${b.bucket.padEnd(6)} | n=${String(b.n).padStart(4)} | totalMAE=${String(b.totalMae).padStart(5)} | Brier=${String(b.brier).padStart(6)} | cov90=${((b.cov90 ?? 0) * 100).toFixed(1)}% | width90=${b.meanWidth90}`);
  }

  console.log('\n=== CALIBRATION THRESHOLD SWEEP (totalMAE & Brier by maxTotalStd cutoff) ===');
  for (const maxStd of [16, 17, 17.5, 18, 18.5, 19, 19.5, 20, 21, 22, 25]) {
    const kept = best.evalSet.filter((r) => r.gameTotalStd <= maxStd);
    if (kept.length === 0) continue;
    const n = kept.length;
    const brier = kept.reduce((s, r) => s + (r.predHomeWin - r.actualHomeWin) ** 2, 0) / n;
    const tMae = kept.reduce((s, r) => s + Math.abs(r.actualTotal - r.predTotal), 0) / n;
    const mMae = kept.reduce((s, r) => s + Math.abs(r.actualMargin - r.predMargin), 0) / n;
    const cov90 = kept.filter((r) => r.in90).length / n;
    const pctKept = (n * 100) / best.evalSet.length;
    console.log(
      `maxStd=${String(maxStd).padEnd(4)} (w90<=${(2 * 1.6449 * maxStd).toFixed(1)}) | kept=${n}/${best.evalSet.length} (${pctKept.toFixed(1)}%) | Brier=${brier.toFixed(4)} | mMAE=${mMae.toFixed(2)} | tMAE=${tMae.toFixed(2)} | cov90=${(cov90 * 100).toFixed(1)}%`
    );
  }

  console.log('\n=== EARLY SEASON VS STEADY STATE (at best carryover) ===');
  console.log('EARLY: ', JSON.stringify(best.early));
  console.log('STEADY:', JSON.stringify(best.steady));
  console.log('ALL:   ', JSON.stringify(best.all));

  // Time-ordered fold post-hoc calibration evaluation on 2025-26 win probabilities (carry=0.80)
  const calCarry = LEAGUE_HYPERPARAMS.NCAAB.seasonCarryover;
  const calRes = runForCarryover(games, calCarry);
  const winPairs = calRes.evalSet.map((r) => ({
    p: r.predHomeWin,
    y: (r.actualHomeWin >= 0.5 ? 1 : 0) as 0 | 1,
  }));
  const foldEval = evaluateCalibratorsTimeOrdered(winPairs, { minTrain: 250, numFolds: 6 });
  const chosen = foldEval.chosenType;
  const rawOof = foldEval.oofSamples.raw;
  const calOof = foldEval.oofSamples[chosen];
  const rawBins = buildCalibrationBuckets(rawOof);
  const calBins = buildCalibrationBuckets(calOof);

  console.log(
    `\n=== 2025-26 NCAAB WIN PROB POST-HOC CALIBRATION (carry=${calCarry.toFixed(2)}, time-ordered OOF n=${calOof.length}) ===`
  );
  for (const t of ['raw', 'platt', 'beta', 'isotonic'] as const) {
    const s = foldEval.candidateScores[t];
    console.log(
      `  ${t.padEnd(8)} | logLoss=${s.logLoss.toFixed(4)} | Brier=${s.brier.toFixed(4)} | ECE=${s.ece.toFixed(4)}`
    );
  }
  console.log(`SELECTED BY OOF LOG LOSS: ${chosen}`);
  console.log(
    `FINAL PARAMS | platt=(a=${foldEval.finalPlatt.a}, b=${foldEval.finalPlatt.b}) | beta=(a=${foldEval.finalBeta.a}, b=${foldEval.finalBeta.b}, c=${foldEval.finalBeta.c}) | isoPts=${foldEval.finalIsotonic.length}`
  );
  console.log(
    `BEFORE (raw OOF)     | ECE=${rawBins.ece.toFixed(4)} | Brier=${foldEval.candidateScores.raw.brier.toFixed(4)} | logLoss=${foldEval.candidateScores.raw.logLoss.toFixed(4)}`
  );
  console.log(
    `AFTER  (${chosen.padEnd(8)} OOF)| ECE=${calBins.ece.toFixed(4)} | Brier=${foldEval.candidateScores[chosen].brier.toFixed(4)} | logLoss=${foldEval.candidateScores[chosen].logLoss.toFixed(4)}`
  );
  console.log('\n10-BIN RELIABILITY TABLE (2025-26 OOF, bin | raw pred->obs (n) | cal pred->obs (n)):');
  for (let i = 0; i < 10; i++) {
    const rb = rawBins.buckets[i];
    const cb = calBins.buckets[i];
    const rStr = rb.sampleCount > 0 ? `${rb.predictedProbMean.toFixed(3)}->${rb.observedFrequency.toFixed(3)} (${rb.sampleCount})` : `- (0)`;
    const cStr = cb.sampleCount > 0 ? `${cb.predictedProbMean.toFixed(3)}->${cb.observedFrequency.toFixed(3)} (${cb.sampleCount})` : `- (0)`;
    console.log(`  ${rb.binRange.padEnd(10)} | raw: ${rStr.padEnd(22)} | cal: ${cStr}`);
  }
}

main();
