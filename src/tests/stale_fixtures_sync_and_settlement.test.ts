import assert from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getLocalDatabase } from '@/lib/supabase/client';
import {
  getStaleFixturesAudit,
  reconcileAndSyncStaleFixtures,
} from '@/lib/data/resultsIngestion';
import { getFixturesPageFromDatabase } from '@/lib/data/fixturesDatabase';
import {
  computeFootballPickHash,
} from '@/lib/prediction/footballPickPersistence';
import { queryFootballForwardRecord } from '@/lib/prediction/footballForwardRecord';
import {
  formatFullTimeScoreLabel,
  formatLastCheckedLabel,
  formatSettlementBadgeLabel,
} from '@/lib/utils/formatText';
import { VERIFIED_CRESTS_MAP } from '@/lib/data/teamCrests';

async function runTests() {
  console.log('--- STARTING STALE FIXTURES SYNC, SETTLEMENT, 24H TAB & LOGO AUDIT TESTS ---');

  const db = getLocalDatabase();
  if (!db) {
    throw new Error('Local SQLite DB unavailable in test environment');
  }

  // 1. Display formatters & Global Text Rule check (zero hyphens/underscores)
  const ftScore = formatFullTimeScoreLabel(2, 1);
  assert.strictEqual(ftScore, 'Full time 2 \u2013 1');
  assert(!ftScore.includes('-') && !ftScore.includes('_'), 'Full time score label must have zero ASCII hyphens or underscores');

  const checkedLabel = formatLastCheckedLabel(new Date().toISOString());
  assert(checkedLabel && checkedLabel.startsWith('Last checked '), 'Last checked label must format cleanly');
  assert(!checkedLabel.includes('-') && !checkedLabel.includes('_'), 'Last checked label must have zero ASCII hyphens or underscores');

  assert.strictEqual(formatSettlementBadgeLabel('WON'), 'Won');
  assert.strictEqual(formatSettlementBadgeLabel('HALF_WON'), 'Half won');
  assert.strictEqual(formatSettlementBadgeLabel('LOST'), 'Lost');
  assert.strictEqual(formatSettlementBadgeLabel('PUSH'), 'Push');
  assert.strictEqual(formatSettlementBadgeLabel('VOID'), 'Void');
  assert.strictEqual(formatSettlementBadgeLabel('AWAITING_GOAL_DATA'), 'Result pending');
  console.log('  PASS: UI text formatters emit expected labels with zero ASCII hyphens or underscores.');

  // 2. Crest collision audit across canonical VERIFIED_CRESTS_MAP & local crest files
  const urlOwners = new Map<string, string[]>();
  for (const [teamId, entry] of Object.entries(VERIFIED_CRESTS_MAP)) {
    if (!entry.verified || !entry.crestUrl) continue;
    const list = urlOwners.get(entry.crestUrl) || [];
    list.push(teamId);
    urlOwners.set(entry.crestUrl, list);
  }
  const urlCollisions = Array.from(urlOwners.entries()).filter(([, owners]) => owners.length > 1);
  assert.strictEqual(
    urlCollisions.length,
    0,
    `Expected zero duplicate verified crest URLs, found: ${JSON.stringify(urlCollisions)}`
  );

  const crestsDir = path.join(process.cwd(), 'public', 'crests');
  const crestFiles = await fs.readdir(crestsDir);
  assert(crestFiles.includes('team_cardiff.webp'), 'team_cardiff.webp must exist');
  assert(crestFiles.includes('team_spartarotterdam.webp'), 'team_spartarotterdam.webp must exist');
  assert.notStrictEqual(
    VERIFIED_CRESTS_MAP['team_cardiff']?.crestUrl,
    VERIFIED_CRESTS_MAP['team_rotherham']?.crestUrl,
    'Cardiff and Rotherham crests must be distinct'
  );
  assert.notStrictEqual(
    VERIFIED_CRESTS_MAP['team_spartarotterdam']?.crestUrl,
    VERIFIED_CRESTS_MAP['team_adodenhaag']?.crestUrl,
    'Sparta Rotterdam and ADO Den Haag crests must be distinct'
  );
  console.log('  PASS: Zero verified crest URL collisions; Cardiff & Sparta Rotterdam overrides verified.');

  // 3. Stale fixtures reconciliation, scoreless guard, settlement counting, >6h audit, and 24h Main vs Results view
  const ts = Date.now();
  const fixSettledId = `test_stale_settled_${ts}`;
  const fixMissingId = `test_stale_missing_${ts}`;
  const fixOldFinishedId = `test_old_results_${ts}`;
  const fixFutureId = `test_upcoming_main_${ts}`;

  const kickoff5hAgo = new Date(ts - 5 * 3600_000).toISOString();
  const recordedBefore5h = new Date(ts - 8 * 3600_000).toISOString();
  const kickoff7hAgo = new Date(ts - 7 * 3600_000).toISOString();
  const kickoff30hAgo = new Date(ts - 30 * 3600_000).toISOString();
  const kickoff4hAhead = new Date(ts + 4 * 3600_000).toISOString();

  try {
    const insertFixture = db.prepare(`
      INSERT INTO fixtures (
        id, provider_id, home_team_id, away_team_id, home_team_name, away_team_name,
        kickoff_time, status, competition_code, competition_id, home_score, away_score, payload_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const makePayload = (id: string, home: string, away: string, ko: string, compCode: string, compId: string) =>
      JSON.stringify({
        id,
        providerId: id,
        competitionId: compId,
        competition: {
          id: compId,
          code: compCode,
          name: compCode === 'ELC' ? 'Championship' : 'Premier League',
          country: 'England',
          tier: 1,
          avgGoalsPerGame: 2.7,
          avgCornersPerGame: 10,
          avgCardsPerGame: 4,
          isActive: true,
        },
        seasonYear: '2026/2027',
        homeTeam: { id: 'team_swansea', name: home, shortName: home, tla: 'HOM' },
        awayTeam: { id: 'team_cardiff', name: away, shortName: away, tla: 'AWY' },
        kickoffTime: ko,
        matchday: 12,
        status: 'TIMED',
        sport: 'football',
      });

    insertFixture.run(
      fixSettledId,
      fixSettledId,
      'team_swansea',
      'team_cardiff',
      'Swansea City',
      'Cardiff City',
      kickoff5hAgo,
      'TIMED',
      'ELC',
      'comp_elc',
      null,
      null,
      makePayload(fixSettledId, 'Swansea City', 'Cardiff City', kickoff5hAgo, 'ELC', 'comp_elc'),
      recordedBefore5h
    );

    insertFixture.run(
      fixMissingId,
      fixMissingId,
      'team_everton',
      'team_liverpool',
      'Everton FC',
      'Liverpool FC',
      kickoff7hAgo,
      'TIMED',
      'PL',
      'comp_pl',
      null,
      null,
      makePayload(fixMissingId, 'Everton FC', 'Liverpool FC', kickoff7hAgo, 'PL', 'comp_pl'),
      recordedBefore5h
    );

    insertFixture.run(
      fixOldFinishedId,
      fixOldFinishedId,
      'team_arsenal',
      'team_chelsea',
      'Arsenal FC',
      'Chelsea FC',
      kickoff30hAgo,
      'FINISHED',
      'PL',
      'comp_pl',
      2,
      0,
      makePayload(fixOldFinishedId, 'Arsenal FC', 'Chelsea FC', kickoff30hAgo, 'PL', 'comp_pl'),
      kickoff30hAgo
    );

    insertFixture.run(
      fixFutureId,
      fixFutureId,
      'team_arsenal',
      'team_liverpool',
      'Arsenal FC',
      'Liverpool FC',
      kickoff4hAhead,
      'TIMED',
      'PL',
      'comp_pl',
      null,
      null,
      makePayload(fixFutureId, 'Arsenal FC', 'Liverpool FC', kickoff4hAhead, 'PL', 'comp_pl'),
      new Date(ts).toISOString()
    );

    // Matching official finished score ONLY for fixSettledId in matches table (fixMissingId intentionally has no score)
    db.prepare(`
      INSERT INTO matches (
        id, provider_id, competition_code, season, matchday,
        home_team_id, away_team_id, home_team_name, away_team_name,
        kickoff_time, kickoff_date, status, home_score, away_score, result, source, updated_at
      ) VALUES (?, ?, 'ELC', '2026', 12, 'team_swansea', 'team_cardiff', 'Swansea City', 'Cardiff City', ?, ?, 'FINISHED', 2, 1, 'H', 'test', ?)
    `).run(
      fixSettledId,
      fixSettledId,
      kickoff5hAgo,
      kickoff5hAgo.slice(0, 10),
      new Date(ts).toISOString()
    );

    // Insert pre-kickoff stored picks for both fixSettledId (Over 2.5 -> should become WON once final 2-1) and fixMissingId (stays PENDING)
    const insertPick = db.prepare(`
      INSERT INTO football_picks (
        fixture_id, competition_code, kickoff_time, market_code, market_name, selection, line,
        calibrated_probability, confidence_tier, price_source, bookmaker_odds, bookmaker_name, odds_recorded_at, record_hash,
        summary, reasoning_json, alternates_json, model_version, recorded_at, is_hidden
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Bet365', 2.0, 'Bet365', ?, ?, 'Summary', '{}', '[]', 'v2.5.8', ?, 0)
    `);
    insertPick.run(
      fixSettledId,
      'ELC',
      kickoff5hAgo,
      'TOTAL_GOALS_O25',
      'Total Goals',
      'Over 2.5 Goals',
      2.5,
      0.71,
      'HIGH',
      recordedBefore5h,
      computeFootballPickHash({
        fixtureId: fixSettledId,
        marketCode: 'TOTAL_GOALS_O25',
        line: 2.5,
        probability: 0.71,
        modelVersion: 'v2.5.8',
        createdAt: recordedBefore5h,
      }),
      recordedBefore5h
    );
    insertPick.run(
      fixMissingId,
      'PL',
      kickoff7hAgo,
      'BTTS_YES',
      'Both Teams to Score',
      'Yes',
      null,
      0.66,
      'MEDIUM',
      recordedBefore5h,
      computeFootballPickHash({
        fixtureId: fixMissingId,
        marketCode: 'BTTS_YES',
        line: null,
        probability: 0.66,
        modelVersion: 'v2.5.8',
        createdAt: recordedBefore5h,
      }),
      recordedBefore5h
    );

    const beforeAudit = await getStaleFixturesAudit(3);
    assert(beforeAudit.items.some((i) => i.id === fixSettledId), 'Settled test fixture must initially be in >3h stale audit');
    assert(beforeAudit.items.some((i) => i.id === fixMissingId), 'Missing test fixture must initially be in >3h stale audit');

    const syncRes = await reconcileAndSyncStaleFixtures({ minAgeHours: 3, timeBudgetMs: 8000 });
    assert(syncRes.reconciledFromMatches >= 1, 'Must reconcile stale fixture from stored matches row');

    const updatedSettledRow = db.prepare(`SELECT status, home_score, away_score, payload_json FROM fixtures WHERE id = ?`).get(fixSettledId) as any;
    assert.strictEqual(updatedSettledRow.status, 'FINISHED', 'Reconciled fixture status must become FINISHED');
    assert.strictEqual(updatedSettledRow.home_score, 2, 'Home score must be saved as 2');
    assert.strictEqual(updatedSettledRow.away_score, 1, 'Away score must be saved as 1');
    const settledPayload = JSON.parse(updatedSettledRow.payload_json);
    assert.ok(settledPayload.lastCheckedAt, 'Reconciled fixture must record lastCheckedAt');

    const stillPendingRow = db.prepare(`SELECT status, home_score, away_score, payload_json FROM fixtures WHERE id = ?`).get(fixMissingId) as any;
    assert.strictEqual(stillPendingRow.status, 'TIMED', 'Fixture with no official score must remain non-final');
    assert.strictEqual(stillPendingRow.home_score, null, 'Must never guess home_score when missing');
    assert.strictEqual(stillPendingRow.away_score, null, 'Must never guess away_score when missing');
    const pendingPayload = JSON.parse(stillPendingRow.payload_json);
    assert.ok(pendingPayload.lastCheckedAt, 'Checked scoreless fixture must still bump lastCheckedAt');

    // Verify >6h admin audit lists fixMissingId and excludes fixSettledId
    const audit6h = await getStaleFixturesAudit(6);
    assert(audit6h.items.some((i) => i.id === fixMissingId), '>6h audit must flag non-final 7h-old fixture');
    assert(!audit6h.items.some((i) => i.id === fixSettledId), '>6h audit must NOT flag newly FINISHED fixture');

    // Verify Record page query counts settled pick as WON and leaves scoreless fixture PENDING
    const rec = await queryFootballForwardRecord({ page: 1, pageSize: 50 });
    const settledPickRec = rec.items.find((i) => i.fixtureId === fixSettledId);
    const pendingPickRec = rec.items.find((i) => i.fixtureId === fixMissingId);
    assert(settledPickRec, 'Settled pick must appear in Record ledger');
    assert.strictEqual(settledPickRec!.settlementStatus, 'WON', '2-1 score must settle Over 2.5 Goals as WON');
    assert(pendingPickRec, 'Pending pick must appear in Record ledger');
    assert.strictEqual(pendingPickRec!.settlementStatus, 'PENDING', 'Scoreless fixture pick must stay PENDING');

    // Verify 24h main vs results tab separation in getFixturesPageFromDatabase
    const mainPage = await getFixturesPageFromDatabase({ sport: 'football', view: 'main', limit: 100 });
    const resultsPage = await getFixturesPageFromDatabase({ sport: 'football', view: 'results', limit: 100 });
    assert(mainPage.fixtures.some((f) => f.id === fixFutureId), 'Main tab must include upcoming fixture');
    assert(!mainPage.fixtures.some((f) => f.id === fixOldFinishedId), 'Main tab must exclude fixture >24h past kickoff');
    assert(resultsPage.fixtures.some((f) => f.id === fixOldFinishedId), 'Results tab must include fixture >24h past kickoff');
    assert(!resultsPage.fixtures.some((f) => f.id === fixFutureId), 'Results tab must exclude upcoming fixture');
    console.log('  PASS: Stale results sync, scoreless guard, Record settlement, >6h admin audit, and 24h Results tab verified.');
  } finally {
    db.prepare(`DELETE FROM football_picks WHERE fixture_id IN (?, ?)`).run(fixSettledId, fixMissingId);
    db.prepare(`DELETE FROM matches WHERE id = ?`).run(fixSettledId);
    db.prepare(`DELETE FROM fixtures WHERE id IN (?, ?, ?, ?)`).run(
      fixSettledId,
      fixMissingId,
      fixOldFinishedId,
      fixFutureId
    );
  }

  console.log('--- ALL STALE FIXTURES SYNC & SETTLEMENT TESTS PASSED ---');
}

runTests().catch((err) => {
  console.error('Stale fixtures test suite FAILED:', err);
  process.exit(1);
});
