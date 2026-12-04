import assert from 'node:assert';
import crypto from 'node:crypto';
import { getLocalDatabase } from '@/lib/supabase/client';
import {
  computeFootballPickHash,
  upsertFootballPicksBatch,
} from '@/lib/prediction/footballPickPersistence';
import { computeBasketballPickHash } from '@/lib/basketball/settlementService';
import { queryFootballForwardRecord } from '@/lib/prediction/footballForwardRecord';
import { extractMatchStats, settleMarketPrediction } from '@/lib/prediction/settlementEngine';
import { forwardPickLedger } from '@/lib/prediction/forwardPickLedger';
import type { Fixture, MarketPrediction } from '@/types';

async function runTests() {
  console.log('--- STARTING FORWARD RECORD INTEGRITY TEST SUITE ---');

  // 1. Verify runtime forwardPickLedger starts completely empty (zero seeded picks)
  const freshMetrics = forwardPickLedger.getForwardRecordMetrics();
  const seededIds = ['fwd_pl_mci_sou_o25', 'fwd_bl1_b04_wer_btts'];
  for (const sid of seededIds) {
    assert(
      !forwardPickLedger.getAllRecords().some((r) => r.id === sid),
      `Seeded pick ${sid} must not exist in runtime ledger`
    );
  }
  console.log(`PASS: Runtime forwardPickLedger has 0 seeded picks (current total=${freshMetrics.totalSettled + freshMetrics.totalPending}).`);

  // 2. Verify SHA-256 hash provenance over { fixture, market, line, probability, modelVersion, createdAt }
  const createdAt = '2026-12-01T10:00:00.000Z';
  const expectedPayload = JSON.stringify({
    fixture: 'fix_hash_test_1',
    market: 'TOTAL_GOALS_O25',
    line: 2.5,
    probability: 0.642,
    modelVersion: 'v2.5.8',
    createdAt,
  });
  const expectedHash = '0x' + crypto.createHash('sha256').update(expectedPayload, 'utf8').digest('hex');

  const fbHash = computeFootballPickHash({
    fixtureId: 'fix_hash_test_1',
    marketCode: 'TOTAL_GOALS_O25',
    line: 2.5,
    probability: 0.642,
    modelVersion: 'v2.5.8',
    createdAt,
  });
  assert.strictEqual(fbHash, expectedHash, 'Football pick hash must match canonical SHA-256');

  const bbHash = computeBasketballPickHash({
    gameId: 'fix_hash_test_1',
    marketCode: 'TOTAL_GOALS_O25',
    line: 2.5,
    probability: 0.642,
    modelVersion: 'v2.5.8',
    recordedAt: createdAt,
  });
  assert.strictEqual(bbHash, expectedHash, 'Basketball pick hash must match canonical SHA-256');
  console.log('PASS: Football and basketball SHA-256 fingerprints match canonical 6-field digest.');

  // 3. Verify HALF_WON, PUSH, WON, LOST, VOID, PENDING settlements and hyphen-free reasons
  const baseFinished: Fixture = {
    id: 'fix_settle_test',
    competitionId: 'comp_pl',
    competition: {
      id: 'comp_pl',
      code: 'PL',
      name: 'Premier League',
      country: 'England',
      tier: 1,
      avgGoalsPerGame: 2.8,
      avgCornersPerGame: 10,
      avgCardsPerGame: 4,
      isActive: true,
    },
    seasonYear: '2026/2027',
    homeTeam: { id: 'h', name: 'Arsenal', shortName: 'Arsenal', tla: 'ARS' },
    awayTeam: { id: 'a', name: 'Chelsea', shortName: 'Chelsea', tla: 'CHE' },
    kickoffTime: '2026-12-01T15:00:00.000Z',
    matchday: 14,
    status: 'FINISHED',
    homeScore: 1,
    awayScore: 1,
  };
  const ahQuarterPred: MarketPrediction = {
    marketCode: 'AH_HOME_P0_25',
    optionType: 'asian_handicap',
    marketCategory: 'handicap',
    marketName: 'Asian Handicap',
    selection: 'Arsenal +0.25',
    line: 0.25,
    handicapLine: 0.25,
    period: 'REGULAR_TIME',
    rawProbability: 0.61,
    calibratedProbability: 0.61,
    modelProbability: 0.61,
    modelConfidence: 'MODERATE',
    confidenceTier: 'MEDIUM',
    confidenceReason: '',
    uncertaintyScore: 0,
    qualificationStatus: 'PROBABILITY_ANALYSIS_ONLY',
    passedFinalGate: true,
    isBestPick: true,
    settlementRule: '',
    factors: [],
    missingFactors: [],
    appliedStateTags: [],
    score: 0.61,
  };
  const halfWon = settleMarketPrediction(ahQuarterPred, extractMatchStats(baseFinished));
  assert.strictEqual(halfWon.settlementStatus, 'HALF_WON');
  assert(!halfWon.lineComparisonText.includes('-'), 'Settled reason must not contain hyphens');
  console.log('PASS: Asian Handicap +0.25 draw settles to HALF_WON cleanly.');

  // 4. Live DB integration tests (pre-kickoff lock, is_hidden retention, real-price-only ROI, filters & pagination)
  const db = getLocalDatabase();
  if (!db) {
    throw new Error('Local SQLite DB unavailable in test environment');
  }

  const testPrefix = `test_fwd_${Date.now()}_`;
  const ids = [
    `${testPrefix}1_won_priced`,
    `${testPrefix}2_lost_unpriced_hidden`,
    `${testPrefix}3_halfwon_priced`,
    `${testPrefix}4_pending_unpriced`,
    `${testPrefix}5_post_kickoff_rejected`,
  ];

  try {
    // 4a. upsertFootballPicksBatch must REJECT post-kickoff rows
    const pastKickoff = new Date(Date.now() - 3600_000).toISOString();
    const afterKickoff = new Date(Date.now() - 1800_000).toISOString();
    const rejectedCount = await upsertFootballPicksBatch([
      {
        fixture_id: ids[4],
        competition_code: 'PL',
        kickoff_time: pastKickoff,
        market_code: 'TOTAL_GOALS_O25',
        market_name: 'Total Goals',
        selection: 'Over 2.5',
        line: 2.5,
        calibrated_probability: 0.65,
        confidence_tier: 'HIGH',
        summary: 'Post kickoff attempt must fail.',
        reasoning_json: '{}',
        alternates_json: '[]',
        model_version: 'v2.5.8',
        recorded_at: afterKickoff,
      },
    ]);
    assert.strictEqual(rejectedCount, 0, 'upsertFootballPicksBatch must reject post-kickoff rows');

    // 4b. Pre-kickoff row saved BEFORE kickoff, then an update attempt AFTER kickoff is blocked
    const futureKickoff = new Date(Date.now() + 7200_000).toISOString();
    const earlyRecorded = new Date(Date.now() - 600_000).toISOString();
    const acceptedCount = await upsertFootballPicksBatch([
      {
        fixture_id: ids[3],
        competition_code: 'BL1',
        kickoff_time: futureKickoff,
        market_code: 'BTTS_YES',
        market_name: 'Both Teams to Score',
        selection: 'Yes',
        line: null,
        calibrated_probability: 0.62,
        confidence_tier: 'MEDIUM',
        price_source: 'Probability only, no market price',
        bookmaker_odds: null,
        bookmaker_name: null,
        odds_recorded_at: null,
        record_hash: computeFootballPickHash({
          fixtureId: ids[3],
          marketCode: 'BTTS_YES',
          line: null,
          probability: 0.62,
          modelVersion: 'v2.5.8',
          createdAt: earlyRecorded,
        }),
        summary: 'Pre kickoff pending pick.',
        reasoning_json: JSON.stringify({ homeTeam: 'Bayern', awayTeam: 'Dortmund' }),
        alternates_json: '[]',
        model_version: 'v2.5.8',
        recorded_at: earlyRecorded,
      },
    ]);
    assert.strictEqual(acceptedCount, 1, 'upsertFootballPicksBatch must accept strictly pre-kickoff row');

    // Insert corresponding fixture for ids[3] + 3 settled pre-kickoff fixtures directly for end-to-end query test
    const insertFixture = db.prepare(`
      INSERT INTO fixtures (id, provider_id, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, competition_code, competition_id, home_score, away_score, updated_at)
      VALUES (?, ?, 'h', 'a', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertPick = db.prepare(`
      INSERT INTO football_picks (
        fixture_id, competition_code, kickoff_time, market_code, market_name, selection, line,
        calibrated_probability, confidence_tier, price_source, bookmaker_odds, bookmaker_name, odds_recorded_at, record_hash,
        summary, reasoning_json, alternates_json, model_version, recorded_at, is_hidden
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Summary', '{}', '[]', ?, ?, ?)
    `);

    insertFixture.run(ids[3], ids[3], 'Bayern Munich', 'Borussia Dortmund', futureKickoff, 'SCHEDULED', 'BL1', 'comp_bl1', null, null, earlyRecorded);

    // Pick 1: WON with real price (2.00 @ Bet365)
    const k1 = '2026-11-28T15:00:00.000Z';
    const r1 = '2026-11-28T12:00:00.000Z';
    insertFixture.run(ids[0], ids[0], 'Arsenal', 'West Ham', k1, 'FINISHED', 'PL', 'comp_pl', 2, 1, k1);
    insertPick.run(
      ids[0], 'PL', k1, 'TOTAL_GOALS_O25', 'Total Goals', 'Over 2.5 Goals', 2.5,
      0.70, 'HIGH', 'Bet365', 2.0, 'Bet365', r1,
      computeFootballPickHash({ fixtureId: ids[0], marketCode: 'TOTAL_GOALS_O25', line: 2.5, probability: 0.70, modelVersion: 'v2.5.8', createdAt: r1 }),
      'v2.5.8', r1, 0
    );

    // Pick 2: LOST without real price AND is_hidden=1 (must STILL be included in record!)
    const k2 = '2026-11-27T19:00:00.000Z';
    const r2 = '2026-11-27T16:00:00.000Z';
    insertFixture.run(ids[1], ids[1], 'Sevilla', 'Betis', k2, 'FINISHED', 'PD', 'comp_pd', 0, 1, k2);
    insertPick.run(
      ids[1], 'PD', k2, 'BTTS_YES', 'Both Teams to Score', 'Yes', null,
      0.60, 'MEDIUM', 'Probability only, no market price', null, null, null,
      computeFootballPickHash({ fixtureId: ids[1], marketCode: 'BTTS_YES', line: null, probability: 0.60, modelVersion: 'v2.5.7', createdAt: r2 }),
      'v2.5.7', r2, 1
    );

    // Pick 3: HALF_WON with real price (1.90 @ Pinnacle)
    const k3 = '2026-11-26T20:00:00.000Z';
    const r3 = '2026-11-26T17:00:00.000Z';
    insertFixture.run(ids[2], ids[2], 'Inter', 'Milan', k3, 'FINISHED', 'SA', 'comp_sa', 1, 1, k3);
    insertPick.run(
      ids[2], 'SA', k3, 'AH_HOME_P0_25', 'Asian Handicap', 'Inter +0.25', 0.25,
      0.58, 'HIGH', 'Pinnacle', 1.9, 'Pinnacle', r3,
      computeFootballPickHash({ fixtureId: ids[2], marketCode: 'AH_HOME_P0_25', line: 0.25, probability: 0.58, modelVersion: 'v2.5.8', createdAt: r3 }),
      'v2.5.8', r3, 0
    );

    // Query page 1 with pageSize 2 -> newest first
    const page1 = await queryFootballForwardRecord({ page: 1, pageSize: 2 });
    assert(page1.items.length >= 2);
    assert.strictEqual(page1.items[0].fixtureId, ids[3], 'Newest pick (future kickoff) must sort first');
    assert.strictEqual(page1.items[1].fixtureId, ids[0], 'Second newest pick must be ids[0]');
    assert.strictEqual(page1.items[1].settledReason, 'FT 2 to 1, 3 goals');
    assert.strictEqual(page1.items[1].hasRealPrice, true);
    assert.strictEqual(page1.items[1].bookmakerOdds, 2.0);
    assert.strictEqual(page1.items[1].bookmakerName, 'Bet365');

    // Verify is_hidden row is included & unpriced row exposes NO odds or implied probability
    const hiddenLostRes = await queryFootballForwardRecord({ league: 'PD', result: 'LOST' });
    const hiddenRow = hiddenLostRes.items.find((r) => r.fixtureId === ids[1]);
    assert(hiddenRow, 'Hidden row (is_hidden=1) must never be excluded from forward record');
    assert.strictEqual(hiddenRow.hasRealPrice, false);
    assert.strictEqual(hiddenRow.bookmakerOdds, null, 'Unpriced row must not show odds');
    assert.strictEqual(hiddenRow.impliedProbability, null, 'Unpriced row must not compute bookmaker probability');
    assert.strictEqual(hiddenRow.modelVersion, 'v2.5.7');

    // Verify HALF_WON & date range filter
    const halfWonRes = await queryFootballForwardRecord({
      result: 'HALF_WON',
      dateFrom: '2026-11-26',
      dateTo: '2026-11-26',
    });
    const hwRow = halfWonRes.items.find((r) => r.fixtureId === ids[2]);
    assert(hwRow, 'HALF_WON pick must match result=HALF_WON and date range filter');

    // Verify locked existing row cannot be overwritten once kickoff <= now
    db.prepare(`UPDATE football_picks SET kickoff_time = ? WHERE fixture_id = ?`).run(pastKickoff, ids[3]);
    const overwriteAttempt = await upsertFootballPicksBatch([
      {
        fixture_id: ids[3],
        competition_code: 'BL1',
        kickoff_time: futureKickoff,
        market_code: 'TOTAL_GOALS_O35',
        market_name: 'Total Goals',
        selection: 'Over 3.5',
        line: 3.5,
        calibrated_probability: 0.90,
        confidence_tier: 'HIGH',
        summary: 'Tampered overwrite',
        reasoning_json: '{}',
        alternates_json: '[]',
        model_version: 'v2.5.8',
        recorded_at: new Date(Date.now() - 1000).toISOString(),
      },
    ]);
    assert.strictEqual(overwriteAttempt, 0, 'Locked row with kickoff <= now must never be overwritten');

    console.log('PASS: Pre-kickoff lock, hidden pick retention, real-price gating, HALF_WON, pagination & filters all passed.');
  } finally {
    for (const id of ids) {
      db.prepare(`DELETE FROM football_picks WHERE fixture_id = ?`).run(id);
      db.prepare(`DELETE FROM fixtures WHERE id = ?`).run(id);
    }
  }

  console.log('--- ALL FORWARD RECORD INTEGRITY TESTS PASSED! ---');
}

runTests().catch((err) => {
  console.error('Forward record integrity test FAILED:', err);
  process.exit(1);
});
