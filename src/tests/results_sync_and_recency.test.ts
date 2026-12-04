import assert from 'node:assert/strict';
import { Competition, Fixture } from '../types';
import { getLocalDatabase } from '../lib/supabase/client';
import { matchesStore, StoredMatch } from '../lib/data/matchesStore';
import { getFixtureStatistics } from '../lib/data/fixtureStatistics';
import {
  buildSeasonCatchupManifest,
  fixtureToStoredMatch,
  normalizeStoredMatchProviderPrefix,
  resolveSeasonCodeForKickoff,
} from '../lib/data/resultsIngestion';

const TEST_PID_TOKEN = 'test_sync_';

function cleanupTestMatches(): void {
  const db = getLocalDatabase();
  if (db) {
    db.prepare(`DELETE FROM matches WHERE provider_id LIKE ? OR id LIKE ?`).run(
      `%${TEST_PID_TOKEN}%`,
      `%${TEST_PID_TOKEN}%`
    );
  }
  const storeAny = matchesStore as any;
  if (storeAny?.inMemoryMatches instanceof Map) {
    for (const [key, val] of Array.from(storeAny.inMemoryMatches.entries())) {
      if (
        String(key).includes(TEST_PID_TOKEN) ||
        String(val?.id || '').includes(TEST_PID_TOKEN) ||
        String(val?.provider_id || '').includes(TEST_PID_TOKEN)
      ) {
        storeAny.inMemoryMatches.delete(key);
      }
    }
  }
  if (storeAny?.fixtureScheduledKickoffsIndex instanceof Map) {
    storeAny.fixtureScheduledKickoffsIndex.clear();
  }
  if (typeof storeAny?.rebuildTeamCounts === 'function') {
    storeAny.rebuildTeamCounts();
  }
  (globalThis as any).__calibrall_hydrated_db_count = undefined;
  matchesStore.clearPreloadCache();
}

const plComp: Competition = {
  id: 'comp_pl',
  code: 'PL',
  name: 'Premier League',
  country: 'England',
  emblemUrl: '',
  tier: 1,
  avgGoalsPerGame: 2.85,
  avgCornersPerGame: 10.2,
  avgCardsPerGame: 4.35,
  isActive: true,
};

async function runTests() {
  console.log('--- RUNNING RESULTS SYNC & RECENCY GATE TESTS ---');
  cleanupTestMatches();

  try {
    // 1. Season & provider prefix helpers
    assert.equal(resolveSeasonCodeForKickoff('PL', '2026-11-29T15:00:00Z'), '2627');
    assert.equal(resolveSeasonCodeForKickoff('PL', '2026-03-15T15:00:00Z'), '2526');
    assert.equal(resolveSeasonCodeForKickoff('BSA', '2026-06-20T19:00:00Z'), '2026');
    assert.equal(normalizeStoredMatchProviderPrefix('football-data', '12345'), 'fdorg:12345');
    assert.equal(normalizeStoredMatchProviderPrefix('football-data', 'fdorg:12345'), 'fdorg:12345');
    assert.equal(normalizeStoredMatchProviderPrefix('sportmonks', '999'), 'sm:999');
    assert.equal(normalizeStoredMatchProviderPrefix('espn', '40188'), 'espn:40188');
    console.log('✓ 1. Season resolution & provider ID prefix helpers verified.');

    // 2. Fixture -> StoredMatch conversion leaves corners/cards null (never guessed)
    const sampleFixture: Fixture = {
      id: `${TEST_PID_TOKEN}fx_1`,
      providerId: `${TEST_PID_TOKEN}fx_1`,
      competition: plComp,
      matchday: 13,
      kickoffTime: '2026-11-27T20:00:00Z',
      status: 'FINISHED',
      homeTeam: { id: 'team_everton', name: 'everton', shortName: 'Everton', tla: 'EVE', crestUrl: '' },
      awayTeam: { id: 'team_arsenal', name: 'Arsenal', shortName: 'Arsenal', tla: 'ARS', crestUrl: '' },
      homeScore: 1,
      awayScore: 2,
      homeHalfTimeScore: 0,
      awayHalfTimeScore: 1,
      referee: 'Michael Oliver',
    };
    const apiMatch = fixtureToStoredMatch(sampleFixture);
    assert.ok(apiMatch, 'Expected StoredMatch from finished fixture');
    assert.equal(apiMatch!.kickoff_date, '2026-11-27');
    assert.equal(apiMatch!.home_half_time_score, 0);
    assert.equal(apiMatch!.away_half_time_score, 1);
    assert.equal(apiMatch!.home_corners, null, 'Missing CSV corners must remain null, never guessed');
    assert.equal(apiMatch!.away_corners, null, 'Missing CSV corners must remain null, never guessed');
    assert.equal(apiMatch!.home_yellow_cards, null, 'Missing CSV cards must remain null, never guessed');
    assert.equal(apiMatch!.away_yellow_cards, null, 'Missing CSV cards must remain null, never guessed');

    // 3. Upserting an API match followed by an fdco: CSV row merges without duplicating and preserves all non-null fields
    const csvMatch: StoredMatch = {
      id: `${TEST_PID_TOKEN}fdco_pl_2627_everton_arsenal`,
      provider_id: `${TEST_PID_TOKEN}fdco_pl_2627_everton_arsenal`,
      competition_code: 'PL',
      season: '2627',
      kickoff_time: '2026-11-27T20:00:00Z',
      kickoff_date: '2026-11-27',
      status: 'FINISHED',
      home_team_id: 'team_everton',
      away_team_id: 'team_arsenal',
      home_team_name: 'Everton',
      away_team_name: 'Arsenal',
      home_score: 1,
      away_score: 2,
      home_half_time_score: null,
      away_half_time_score: null,
      home_corners: 6,
      away_corners: 8,
      home_yellow_cards: 2,
      away_yellow_cards: 1,
      home_red_cards: 0,
      away_red_cards: 0,
      home_shots: 11,
      away_shots: 16,
      home_shots_on_target: 4,
      away_shots_on_target: 7,
      home_fouls: 10,
      away_fouls: 9,
      referee: 'Michael Oliver',
      source: 'football-data.co.uk:2627',
    };

    await matchesStore.upsertMatches([apiMatch!]);
    await matchesStore.upsertMatches([csvMatch]);

    const allPl = await matchesStore.getMatches('PL', '2627');
    const mergedForMatch = allPl.filter(
      (m) =>
        m.kickoff_date === '2026-11-27' &&
        m.home_team_id === 'team_everton' &&
        m.away_team_id === 'team_arsenal'
    );
    assert.equal(mergedForMatch.length, 1, `Expected 1 merged row for API + CSV match, got ${mergedForMatch.length}`);
    assert.equal(mergedForMatch[0].home_half_time_score, 0, 'Preserved API half-time home goals');
    assert.equal(mergedForMatch[0].away_half_time_score, 1, 'Preserved API half-time away goals');
    assert.equal(mergedForMatch[0].home_corners, 6, 'Merged CSV home corners');
    assert.equal(mergedForMatch[0].away_corners, 8, 'Merged CSV away corners');
    assert.equal(mergedForMatch[0].home_yellow_cards, 2, 'Merged CSV home yellow cards');
    assert.equal(mergedForMatch[0].referee, 'Michael Oliver');
    console.log('✓ 2. API + CSV composite-key merge verified (single row, HT + corners/cards preserved, un-published stays null).');

    // 4. International break recency gate + capitalized team name
    cleanupTestMatches();
    const nowMs = Date.now();
    const daysMs = 86_400_000;
    const syntheticHistory: StoredMatch[] = [];
    // Insert 12 finished matches for Everton & Arsenal over the last 110 days,
    // with the MOST RECENT finished match 24 days ago (international break scenario).
    for (let i = 0; i < 12; i++) {
      const daysAgo = 24 + i * 7;
      const iso = new Date(nowMs - daysAgo * daysMs).toISOString();
      syntheticHistory.push({
        id: `${TEST_PID_TOKEN}hist_eve_${i}`,
        provider_id: `${TEST_PID_TOKEN}hist_eve_${i}`,
        competition_code: 'PL',
        season: '2627',
        kickoff_time: iso,
        kickoff_date: iso.slice(0, 10),
        status: 'FINISHED',
        home_team_id: 'team_everton',
        away_team_id: 'team_arsenal',
        home_team_name: 'Everton',
        away_team_name: 'Arsenal',
        home_score: 1,
        away_score: 1,
        source: 'test_synthetic',
      });
    }
    await matchesStore.upsertMatches(syntheticHistory);

    const upcomingFixture: Fixture = {
      id: `${TEST_PID_TOKEN}upcoming`,
      competition: plComp,
      matchday: 14,
      kickoffTime: new Date(nowMs + 2 * daysMs).toISOString(),
      status: 'TIMED',
      homeTeam: { id: 'team_everton', name: 'everton', shortName: 'everton', tla: 'EVE', crestUrl: '' },
      awayTeam: { id: 'team_arsenal', name: 'Arsenal', shortName: 'Arsenal', tla: 'ARS', crestUrl: '' },
    };

    // (a) Break with NO newer scheduled match: last finished = 24d ago, last scheduled = 24d ago -> NOT stale!
    const breakStats = getFixtureStatistics(upcomingFixture);
    assert.equal(
      breakStats.insufficientData,
      false,
      `Expected international-break fixture with all matches stored to pass recency gate, got: ${breakStats.noRecommendationReason}`
    );

    // (b) Now record a SCHEDULED match 1 day ago (missed ingest) -> gap from 24d ago to 1d ago = 23 days > 21 -> STALE + Capitalized "Everton"
    const missedKickoffIso = new Date(nowMs - 1 * daysMs).toISOString();
    matchesStore.recordFixtureSchedules([
      {
        home_team_id: 'team_everton',
        away_team_id: 'team_liverpool',
        competition_code: 'PL',
        kickoff_time: missedKickoffIso,
        status: 'TIMED',
      },
    ]);
    matchesStore.clearPreloadCache();

    const missedStats = getFixtureStatistics(upcomingFixture);
    assert.equal(missedStats.insufficientData, true, 'Expected missed scheduled fixture (>21d gap) to trip recency gate');
    assert.ok(
      missedStats.noRecommendationReason?.includes('Everton last match'),
      `Expected capitalized "Everton last match" in reason, got: ${missedStats.noRecommendationReason}`
    );
    assert.ok(
      !missedStats.noRecommendationReason?.includes('everton last match'),
      `Must never emit lowercase "everton last match": ${missedStats.noRecommendationReason}`
    );
    console.log('✓ 3. International-break scheduled-match recency gate & capitalized team name verified.');

    // 5. DataStatus includes matchesLast14Days accurately
    const recentIso = new Date(nowMs - 3 * daysMs).toISOString();
    await matchesStore.upsertMatches([
      {
        id: `${TEST_PID_TOKEN}recent_pl_1`,
        provider_id: `${TEST_PID_TOKEN}recent_pl_1`,
        competition_code: 'PL',
        season: '2627',
        kickoff_time: recentIso,
        kickoff_date: recentIso.slice(0, 10),
        status: 'FINISHED',
        home_team_id: 'team_everton',
        away_team_id: 'team_arsenal',
        home_team_name: 'Everton',
        away_team_name: 'Arsenal',
        home_score: 2,
        away_score: 0,
        source: 'test_synthetic',
      },
    ]);
    const status = await matchesStore.getDataStatus();
    const plRow = status.leagueLatestDates.find((l) => l.league === 'E0' || l.league === 'PL');
    assert.ok(plRow, 'Expected E0/PL row in getDataStatus()');
    assert.ok(plRow!.matchesLast14Days >= 1, `Expected E0/PL matchesLast14Days >= 1, got ${plRow!.matchesLast14Days}`);
    console.log('✓ 4. matchesLast14Days verified in getDataStatus().');

    // 6. Resumable season catch-up manifest ordering & batching
    const manifest = buildSeasonCatchupManifest('2026-11-29');
    assert.ok(manifest.length > 5, 'Expected multi-step catch-up manifest');
    assert.equal(manifest[0].kind, 'csv', 'CSV step should run first for cards/corners');
    assert.equal(
      manifest[manifest.length - 1].kind,
      'completeness',
      'Completeness audit runs at end of catch-up'
    );
    assert.ok(manifest.some((s) => s.kind === 'fdorg'), 'Includes FD.org <=10d chunks');
    assert.ok(manifest.some((s) => s.kind === 'sportmonks'), 'Includes Sportmonks SC0 & DNK chunks');
    console.log(`✓ 5. Resumable catch-up manifest verified (${manifest.length} steps).`);

    console.log('--- ALL RESULTS SYNC & RECENCY GATE TESTS PASSED ---');
  } finally {
    cleanupTestMatches();
  }
}

runTests().catch((err) => {
  console.error('RESULTS SYNC & RECENCY TESTS FAILED:', err);
  cleanupTestMatches();
  process.exit(1);
});
