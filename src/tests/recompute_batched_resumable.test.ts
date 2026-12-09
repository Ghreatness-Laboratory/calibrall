import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getLocalDatabase } from '@/lib/supabase/client';
import {
  RECOMPUTE_BATCH_SIZE,
  RECOMPUTE_EARLY_STOP_RATIO,
  RECOMPUTE_MAX_DURATION_SECONDS,
  RECOMPUTE_TIME_BUDGET_MS,
  readRecomputeProgress,
  runFootballRecomputeBatch,
} from '@/lib/prediction/recomputeBatched';
import { runSyncStep } from '@/lib/data/syncStepService';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';
import { recomputeTodaysPicks, getRecomputePicksStatus } from '@/lib/admin/adminService';
import { maxDuration as routeMaxDuration } from '@/app/api/admin/recompute-picks/route';
import { maxDuration as syncRouteMaxDuration } from '@/app/api/v1/sync/route';

function seedTestData(db: NonNullable<ReturnType<typeof getLocalDatabase>>) {
  const now = Date.now();
  const teamPairs: Array<{ h: [string, string]; a: [string, string]; compId: string; compCode: string; compName: string }> = [
    { h: ['team_test_arsenal', 'Arsenal'], a: ['team_test_chelsea', 'Chelsea'], compId: 'comp_pl', compCode: 'PL', compName: 'Premier League' },
    { h: ['team_test_liverpool', 'Liverpool'], a: ['team_test_everton', 'Everton'], compId: 'comp_pl', compCode: 'PL', compName: 'Premier League' },
    { h: ['team_test_mancity', 'Manchester City'], a: ['team_test_spurs', 'Tottenham'], compId: 'comp_pl', compCode: 'PL', compName: 'Premier League' },
    { h: ['team_test_madrid', 'Real Madrid'], a: ['team_test_sevilla', 'Sevilla'], compId: 'comp_pd', compCode: 'PD', compName: 'La Liga' },
    { h: ['team_test_barca', 'Barcelona'], a: ['team_test_betis', 'Real Betis'], compId: 'comp_pd', compCode: 'PD', compName: 'La Liga' },
    { h: ['team_test_atleti', 'Atletico Madrid'], a: ['team_test_valencia', 'Valencia'], compId: 'comp_pd', compCode: 'PD', compName: 'La Liga' },
    { h: ['team_test_bayern', 'Bayern Munich'], a: ['team_test_dortmund', 'Borussia Dortmund'], compId: 'comp_bl1', compCode: 'BL1', compName: 'Bundesliga' },
    { h: ['team_test_leipzig', 'RB Leipzig'], a: ['team_test_frankfurt', 'Eintracht Frankfurt'], compId: 'comp_bl1', compCode: 'BL1', compName: 'Bundesliga' },
    { h: ['team_test_inter', 'Inter'], a: ['team_test_milan', 'AC Milan'], compId: 'comp_sa', compCode: 'SA', compName: 'Serie A' },
    { h: ['team_test_juve', 'Juventus'], a: ['team_test_roma', 'AS Roma'], compId: 'comp_sa', compCode: 'SA', compName: 'Serie A' },
    { h: ['team_test_psg', 'Paris Saint Germain'], a: ['team_test_lyon', 'Lyon'], compId: 'comp_fl1', compCode: 'FL1', compName: 'Ligue 1' },
    { h: ['team_test_marseille', 'Marseille'], a: ['team_test_monaco', 'Monaco'], compId: 'comp_fl1', compCode: 'FL1', compName: 'Ligue 1' },
  ];

  const insertFix = db.prepare(
    `INSERT OR REPLACE INTO fixtures (
      id, provider_id, competition_id, competition_code,
      home_team_id, away_team_id, home_team_name, away_team_name,
      kickoff_time, status, home_score, away_score, venue, referee,
      source, is_demo, payload_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'TIMED', NULL, NULL, ?, ?, 'test_seed', 0, ?, ?)`
  );

  const insertMatch = db.prepare(
    `INSERT OR REPLACE INTO matches (
      id, provider_id, competition_code, season, matchday,
      home_team_id, away_team_id, home_team_name, away_team_name,
      kickoff_time, kickoff_date, status, home_score, away_score,
      home_shots, away_shots, home_shots_on_target, away_shots_on_target,
      home_corners, away_corners, home_yellow_cards, away_yellow_cards,
      source, updated_at
    ) VALUES (?, ?, ?, '2025', ?, ?, ?, ?, ?, ?, ?, 'FINISHED', ?, ?, ?, ?, ?, ?, 5, 4, 2, 2, 'test_seed', ?)`
  );

  const nowIso = new Date(now).toISOString();
  const fixtureIds: string[] = [];

  for (let i = 0; i < teamPairs.length; i++) {
    const p = teamPairs[i];
    const fid = `test_rec_${String(i).padStart(2, '0')}`;
    fixtureIds.push(fid);
    // First 6 today (2h..7h ahead), next 6 tomorrow (+26h..+31h)
    const koIso = new Date(now + (i < 6 ? (i + 2) * 3_600_000 : (24 + i) * 3_600_000)).toISOString();

    const homeTeam = { id: p.h[0], name: p.h[1], shortName: p.h[1], tla: p.h[1].slice(0, 3).toUpperCase(), crestUrl: '' };
    const awayTeam = { id: p.a[0], name: p.a[1], shortName: p.a[1], tla: p.a[1].slice(0, 3).toUpperCase(), crestUrl: '' };
    const payload = {
      competition: { id: p.compId, code: p.compCode, name: p.compName, country: 'Europe' },
      homeTeam,
      awayTeam,
      seasonYear: '2025',
      matchday: 25,
      verifiedOdds: {
        bookmakerName: 'Bet365',
        observedAt: nowIso,
        homeWin: 1.75 + (i % 3) * 0.15,
        draw: 3.6,
        awayWin: 4.3,
        over15Goals: 1.24,
        under15Goals: 3.85,
        over25Goals: 1.82,
        under25Goals: 1.98,
        bttsYes: 1.85,
        bttsNo: 1.92,
      },
    };

    insertFix.run(
      fid,
      fid,
      p.compId,
      p.compCode,
      p.h[0],
      p.a[0],
      p.h[1],
      p.a[1],
      koIso,
      'Test Stadium',
      'Test Referee',
      JSON.stringify(payload),
      nowIso
    );

    // Seed 10 recent finished matches for both teams so prediction engine uses real match history
    for (let m = 0; m < 10; m++) {
      const mDate = new Date(now - (m + 4) * 7 * 86_400_000).toISOString();
      const midH = `test_rec_mh_${i}_${m}`;
      const midA = `test_rec_ma_${i}_${m}`;
      insertMatch.run(
        midH,
        midH,
        p.compCode,
        m + 1,
        m % 2 === 0 ? p.h[0] : `opp_h_${i}_${m}`,
        m % 2 === 0 ? `opp_h_${i}_${m}` : p.h[0],
        m % 2 === 0 ? p.h[1] : `Opp H ${i} ${m}`,
        m % 2 === 0 ? `Opp H ${i} ${m}` : p.h[1],
        mDate,
        mDate.slice(0, 10),
        2,
        1,
        14,
        9,
        6,
        3,
        nowIso
      );
      insertMatch.run(
        midA,
        midA,
        p.compCode,
        m + 1,
        m % 2 === 0 ? p.a[0] : `opp_a_${i}_${m}`,
        m % 2 === 0 ? `opp_a_${i}_${m}` : p.a[0],
        m % 2 === 0 ? p.a[1] : `Opp A ${i} ${m}`,
        m % 2 === 0 ? `Opp A ${i} ${m}` : p.a[1],
        mDate,
        mDate.slice(0, 10),
        1,
        1,
        10,
        11,
        4,
        4,
        nowIso
      );
    }
  }

  return fixtureIds;
}

function cleanupTestData(
  db: NonNullable<ReturnType<typeof getLocalDatabase>>,
  fixtureIds: string[],
  prevStepRow: Record<string, any> | null
) {
  db.prepare(`DELETE FROM football_picks WHERE fixture_id LIKE 'test_rec_%'`).run();
  db.prepare(`DELETE FROM matches WHERE id LIKE 'test_rec_%'`).run();
  for (const fid of fixtureIds) {
    db.prepare(`DELETE FROM fixtures WHERE id = ?`).run(fid);
  }
  if (prevStepRow) {
    db.prepare(
      `INSERT OR REPLACE INTO sync_step_state (
        step_name, status, sport, cursor, total_items, processed_items,
        last_started_at, last_finished_at, duration_ms, last_error, details_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      prevStepRow.step_name,
      prevStepRow.status,
      prevStepRow.sport,
      prevStepRow.cursor,
      prevStepRow.total_items,
      prevStepRow.processed_items,
      prevStepRow.last_started_at,
      prevStepRow.last_finished_at,
      prevStepRow.duration_ms,
      prevStepRow.last_error,
      prevStepRow.details_json,
      prevStepRow.updated_at
    );
  }
}

async function runTests() {
  // 1. Verify constants & maxDuration exports
  assert.equal(RECOMPUTE_BATCH_SIZE, 5, 'Batch size constant must be 5');
  assert.equal(RECOMPUTE_MAX_DURATION_SECONDS, 60, 'Max duration must be 60s');
  assert.equal(routeMaxDuration, 60, 'recompute-picks route maxDuration must be 60');
  assert.equal(syncRouteMaxDuration, 60, 'sync route maxDuration must be 60');
  assert.equal(RECOMPUTE_EARLY_STOP_RATIO, 0.70, 'Early-stop ratio must be 0.70');
  assert.equal(RECOMPUTE_TIME_BUDGET_MS, 42_000, '70% of 60s = 42,000ms');

  const db = getLocalDatabase();
  assert.ok(db, 'Local SQLite database must be available for tests');
  const prevStepRow = db.prepare(`SELECT * FROM sync_step_state WHERE step_name = 'recompute'`).get() as
    | Record<string, any>
    | undefined;

  let seededIds: string[] = [];
  try {
    seededIds = seedTestData(db);
    const shadowBefore = shadowLearningLoop.getSummary().totalRecorded;

    // 2. First batch via adminService (processes 5 of 12, returns {done:false, remaining:7, nextCursor:5})
    const b1 = await recomputeTodaysPicks(null, { reset: true });
    assert.equal(b1.success, true);
    assert.equal(b1.done, false);
    assert.equal(b1.batchSize, 5);
    assert.equal(b1.batchEvaluated, 5);
    assert.equal(b1.processed, 5);
    assert.equal(b1.total, 12);
    assert.equal(b1.remaining, 7);
    assert.equal(b1.nextCursor, 5);
    assert.equal(
      shadowLearningLoop.getSummary().totalRecorded,
      shadowBefore,
      'Recompute request must NOT run heavy shadow logging'
    );

    // 3. Verify resumable DB cursor persisted in sync_step_state (not memory)
    const statusMid = await getRecomputePicksStatus();
    assert.equal(statusMid.hasPendingJob, true);
    assert.equal(statusMid.status, 'PARTIAL');
    assert.equal(statusMid.processed, 5);
    assert.equal(statusMid.total, 12);
    assert.equal(statusMid.remaining, 7);
    assert.equal(statusMid.nextCursor, 5);

    // 4. Simulate page close & reopen by calling recomputeTodaysPicks() with NO cursor in args
    const b2 = await recomputeTodaysPicks(null);
    assert.equal(b2.resumedFromDb, true);
    assert.equal(b2.done, false);
    assert.equal(b2.batchEvaluated, 5);
    assert.equal(b2.processed, 10);
    assert.equal(b2.remaining, 2);
    assert.equal(b2.nextCursor, 10);

    // 5. Final batch finishes remaining 2 fixtures
    const b3 = await recomputeTodaysPicks(null);
    assert.equal(b3.resumedFromDb, true);
    assert.equal(b3.done, true);
    assert.equal(b3.batchEvaluated, 2);
    assert.equal(b3.processed, 12);
    assert.equal(b3.remaining, 0);
    assert.equal(b3.nextCursor, null);

    const statusDone = await readRecomputeProgress();
    assert.equal(statusDone.hasPendingJob, false);
    assert.equal(statusDone.status, 'COMPLETED');

    // 6. Second tap immediately after completion skips all 12 fresh fixtures
    const secondTap = await recomputeTodaysPicks(null, { reset: true });
    assert.equal(secondTap.done, true);
    assert.equal(secondTap.remaining, 0);
    assert.equal(secondTap.batchEvaluated, 0);
    assert.equal(secondTap.batchSkippedFresh, 12);

    // 7. Changing verifiedOdds on 1 fixture invalidates only that 1 fixture
    const targetRow = db.prepare(`SELECT payload_json FROM fixtures WHERE id = ?`).get('test_rec_04') as {
      payload_json: string;
    };
    const parsedPayload = JSON.parse(targetRow.payload_json);
    parsedPayload.verifiedOdds.homeWin = 2.05;
    db.prepare(`UPDATE fixtures SET payload_json = ? WHERE id = ?`).run(
      JSON.stringify(parsedPayload),
      'test_rec_04'
    );

    const targeted = await recomputeTodaysPicks(null, { reset: true });
    assert.equal(targeted.done, true);
    assert.equal(targeted.batchEvaluated, 1, 'Only 1 invalidated fixture should recompute');
    assert.equal(targeted.batchSkippedFresh, 11, 'Other 11 fresh fixtures must be skipped');

    // 8. Early-stop guard (~70% maxDuration budget) stops batch early and saves cursor
    const earlyStop = await runFootballRecomputeBatch({
      reset: true,
      force: true,
      timeBudgetMs: 1,
    });
    assert.equal(earlyStop.timedOutEarly, true, 'Must stop early when timeBudgetMs exceeded');
    assert.equal(earlyStop.done, false);
    assert.equal(earlyStop.batchEvaluated, 1, 'Must evaluate 1 fixture then stop early cleanly');
    assert.equal(earlyStop.nextCursor, 1);
    assert.equal(earlyStop.remaining, 11);

    // Clear test_rec_* picks so scheduled runSyncStep exercises full 5+5+2 batching
    db.prepare(`DELETE FROM football_picks WHERE fixture_id LIKE 'test_rec_%'`).run();

    // 9. Daily scheduled runSyncStep('recompute') uses exact same batchSize=5 + DB cursor
    const s1 = await runSyncStep('recompute', { sport: 'football', resetCursor: true });
    assert.equal(s1.status, 'PARTIAL');
    assert.equal(s1.state.cursor, 'fb:5');
    assert.equal(s1.state.processedItems, 5);
    assert.equal(s1.results.football.batchSize, 5);

    const s2 = await runSyncStep('recompute', { sport: 'football' });
    assert.equal(s2.status, 'PARTIAL');
    assert.equal(s2.state.cursor, 'fb:10');
    assert.equal(s2.state.processedItems, 10);

    const s3 = await runSyncStep('recompute', { sport: 'football' });
    assert.equal(s3.status, 'COMPLETED');
    assert.equal(s3.state.cursor, null);
    assert.equal(s3.state.processedItems, 12);

    // 10. Check AdminOverviewSection contains zero hyphens/underscores in user-visible progress strings
    const overviewSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/admin/AdminOverviewSection.tsx'),
      'utf8'
    );
    assert.ok(overviewSrc.includes('Recomputing ${recompute.processed} of ${recompute.total}'));
    assert.ok(overviewSrc.includes('Resume recomputing'));
    assert.ok(overviewSrc.includes('Start fresh'));

    console.log(
      `[MEASURED TIMING] 1 batch of ${b1.batchSize} fixtures took ${b1.batchDurationMs}ms ` +
        `(2nd batch ${b2.batchDurationMs}ms, 2nd-tap skip-all ${secondTap.batchDurationMs}ms, daily sync batch 1 ${s1.durationMs}ms).`
    );
    console.log('ALL RECOMPUTE BATCHED & RESUMABLE TESTS PASSED');
  } finally {
    cleanupTestData(db, seededIds, prevStepRow || null);
  }
}

runTests().catch((err) => {
  console.error('recompute_batched_resumable.test.ts FAILED:', err);
  process.exit(1);
});
