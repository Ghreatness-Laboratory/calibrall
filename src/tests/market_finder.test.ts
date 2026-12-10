import assert from 'node:assert/strict';
import type { Fixture, MarketBoardEntry } from '@/types';
import type { StoredOddsSnapshot } from '@/lib/data/matchesStore';
import type { StoredFootballPickBundle } from '@/lib/prediction/footballPickPersistence';
import { getMarketFinderTierPolicy } from '@/lib/tiers';
import {
  getMarketEvidenceSummary,
  getMarketFinderCatalog,
  isHiddenOrUnsupportedMarketCode,
} from '@/lib/markets/marketFinderCatalog';
import {
  canonicalizeMarketCode,
  computeAgreementReliabilityStats,
  evaluateMarketFinderSlate,
  precomputeMarketFinderPool,
  queryMarketFinder,
  resolveMarketAgreement,
} from '@/lib/markets/marketFinderService';
import { getLocalDatabase } from '@/lib/supabase/client';

function assertCleanText(val: unknown, label: string) {
  if (typeof val !== 'string') return;
  assert.ok(!val.includes('-'), `${label} contains hyphen: "${val}"`);
  assert.ok(!val.includes('_'), `${label} contains underscore: "${val}"`);
}

function makeFixture(id: string, compId: string, compCode: string, compName: string, home: string, away: string, kickoffIso: string): Fixture {
  return {
    id,
    sport: 'football',
    homeTeam: { id: `${id}_h`, name: home, shortName: home, tla: home.slice(0, 3).toUpperCase() },
    awayTeam: { id: `${id}_a`, name: away, shortName: away, tla: away.slice(0, 3).toUpperCase() },
    competition: { id: compId, code: compCode, name: compName, country: 'England' },
    kickoffTime: kickoffIso,
    status: 'TIMED',
  };
}

function makeBoardEntry(overrides: Partial<MarketBoardEntry>): MarketBoardEntry {
  return {
    marketCode: 'TOTAL_GOALS_O15',
    marketName: 'Match goals Over 1.5',
    marketCategory: 'total_goals',
    optionType: 'over_under_goals',
    selection: 'Over 1.5 goals',
    line: 1.5,
    rawProbability: 0.78,
    calibratedProbability: 0.77,
    confidenceTier: 'HIGH',
    recommended: true,
    isTopPick: false,
    periodLabel: 'Full time',
    dataSupportLabel: 'Full league model',
    ...overrides,
  };
}

function makeBundle(
  fixtureId: string,
  board: MarketBoardEntry[],
  opts?: { status?: string; isHidden?: boolean; homeXg?: number; awayXg?: number }
): StoredFootballPickBundle {
  return {
    fixtureId,
    isHidden: Boolean(opts?.isHidden),
    voidedReason: null,
    modelVersion: 'v2.5.9',
    recordedAt: '2026-12-06T08:00:00.000Z',
    serverStats: {
      homeXg: opts?.homeXg ?? 1.9,
      awayXg: opts?.awayXg ?? 1.3,
      homeSampleMatches: 18,
      awaySampleMatches: 18,
      insufficientData: false,
    },
    writtenExplanation: {
      fixtureId,
      topHeadline: 'Match goals Over 1.5',
      matchupSummary: 'Model sees attacking tempo on both flanks.',
      topReasons: ['Combined expected goals sit above the threshold.'],
      drivers: [],
      reasoning: {
        status: opts?.status || 'ok',
        homeXg: opts?.homeXg ?? 1.9,
        awayXg: opts?.awayXg ?? 1.3,
        homeAvgScored: 2.0,
        homeAvgConceded: 0.9,
        awayAvgScored: 1.5,
        awayAvgConceded: 1.3,
        homeSampleCount: 18,
        awaySampleCount: 18,
        h2hMeetingsCount: 4,
      },
      marketBoard: board,
    },
  };
}

function makeQuote(
  fixtureId: string,
  marketCode: string,
  bookmaker: string,
  decimalOdds: number,
  minutesAgo: number,
  nowMs: number,
  selection = 'OVER_1.5'
): StoredOddsSnapshot {
  return {
    id: `${fixtureId}_${bookmaker}_${marketCode}`,
    match_id: fixtureId,
    market_code: marketCode,
    selection,
    bookmaker,
    decimal_odds: decimalOdds,
    observed_at: new Date(nowMs - minutesAgo * 60_000).toISOString(),
    snapshot_type: 'live_pre_kickoff',
    source: 'the_odds_api',
  };
}

function run() {
  // 1. Catalog & hidden/disabled rules
  const catalog = getMarketFinderCatalog();
  const familyIds = new Set(catalog.map((f) => f.id));
  for (const required of [
    'goals',
    'goal_in_both_halves',
    'double_chance',
    'btts',
    'results',
    'handicaps',
    'team_goals',
    'any_team_goals',
    'multi_goals',
    'halves',
    'corners',
    'corners_1x2',
    'bookings',
  ]) {
    assert.ok(familyIds.has(required), `Expected family ${required} in catalog`);
  }

  const allCodes = catalog.flatMap((f) => f.variants.map((v) => v.marketCode));
  assert.ok(!allCodes.some((c) => c.includes('CARDS_U')), 'Bookings unders must not appear');
  assert.ok(!allCodes.some((c) => c.includes('OFFSIDE')), 'Offsides must not appear');
  assert.ok(!allCodes.some((c) => c.includes('TACKLE')), 'Tackles must not appear');
  assert.ok(!allCodes.some((c) => c.includes('1H_CORNER')), '1st half corners must not appear');

  assert.equal(isHiddenOrUnsupportedMarketCode('CARDS_UNDER'), true);
  assert.equal(isHiddenOrUnsupportedMarketCode('CARDS_U45'), true);
  assert.equal(isHiddenOrUnsupportedMarketCode('1H_CORNERS_O45'), true);
  assert.equal(isHiddenOrUnsupportedMarketCode('OFFSIDES_O35'), true);
  assert.equal(isHiddenOrUnsupportedMarketCode('TACKLES_O25'), true);
  assert.equal(isHiddenOrUnsupportedMarketCode('TOTAL_GOALS_O15'), false);

  // Canonical alias checks
  assert.equal(canonicalizeMarketCode('TOTAL_CORNERS_O95'), 'CORNERS_O95');
  assert.equal(canonicalizeMarketCode('AH_HOME_-0.5'), 'AH_HOME_M0_5');
  assert.equal(canonicalizeMarketCode('AH_HOME_0'), 'AH_HOME_P0');
  assert.equal(canonicalizeMarketCode('ASIAN_HANDICAP_HOME', 'Arsenal -0.5'), 'AH_HOME_M0_5');
  assert.equal(canonicalizeMarketCode('ASIAN_HANDICAP_AWAY', '+0.25'), 'AH_AWAY_P0_25');

  for (const fam of catalog) {
    assertCleanText(fam.label, `family ${fam.id} label`);
    assertCleanText(fam.description, `family ${fam.id} description`);
    for (const v of fam.variants) {
      assertCleanText(v.label, `variant ${v.marketCode} label`);
      assertCleanText(v.shortLabel, `variant ${v.marketCode} shortLabel`);
      const ev = getMarketEvidenceSummary(v.marketCode);
      assertCleanText(ev.badge, `evidence badge ${v.marketCode}`);
      assertCleanText(ev.detail, `evidence detail ${v.marketCode}`);
    }
  }

  // Evidence classification check
  assert.equal(getMarketEvidenceSummary('TOTAL_GOALS_O25').hasMarketPriceBenchmark, true);
  assert.equal(getMarketEvidenceSummary('TOTAL_GOALS_O15').isSpeculativeOnly, true);
  assert.equal(getMarketEvidenceSummary('GIBH_YES').isSpeculativeOnly, true);
  assert.match(getMarketEvidenceSummary('GIBH_YES').badge, /Speculative only/i);

  // 2. Evaluate qualifying vs excluded, tier gating, repetition, and clean text
  const nowMs = Date.UTC(2026, 11, 6, 10, 0, 0);
  const k1 = new Date(nowMs + 2 * 3_600_000).toISOString();
  const k2 = new Date(nowMs + 3 * 3_600_000).toISOString();
  const k3 = new Date(nowMs + 4 * 3_600_000).toISOString();
  const k4 = new Date(nowMs + 5 * 3_600_000).toISOString();
  const k5 = new Date(nowMs + 6 * 3_600_000).toISOString();
  const k6 = new Date(nowMs + 7 * 3_600_000).toISOString();

  const fixtures: Fixture[] = [
    makeFixture('fix_1', 'comp_pl', 'PL', 'Premier League', 'Arsenal', 'Brentford', k1),
    makeFixture('fix_2', 'comp_pl', 'PL', 'Premier League', 'Liverpool', 'Fulham', k2),
    makeFixture('fix_3', 'comp_pl', 'PL', 'Premier League', 'Chelsea', 'Everton', k3),
    makeFixture('fix_4', 'comp_fl1', 'FL1', 'Ligue 1', 'PSG', 'Angers', k4),
    makeFixture('fix_5', 'comp_sa', 'SA', 'Serie A', 'Como', 'Monza', k5),
    makeFixture('fix_6', 'comp_pd', 'PD', 'La Liga', 'Getafe', 'Leganes', k6),
  ];

  const pickBundles = new Map<string, StoredFootballPickBundle>([
    ['fix_1', makeBundle('fix_1', [makeBoardEntry({ calibratedProbability: 0.91, confidenceTier: 'HIGH', isTopPick: true }), makeBoardEntry({ marketCode: 'BTTS_YES', marketName: 'Both teams to score', optionType: 'both_teams_to_score', selection: 'Both teams score Yes', calibratedProbability: 0.68, confidenceTier: 'MEDIUM' })])],
    ['fix_2', makeBundle('fix_2', [makeBoardEntry({ calibratedProbability: 0.85, confidenceTier: 'HIGH' })])],
    ['fix_3', makeBundle('fix_3', [makeBoardEntry({ calibratedProbability: 0.83, confidenceTier: 'MEDIUM' })])],
    ['fix_4', makeBundle('fix_4', [makeBoardEntry({ calibratedProbability: 0.92, confidenceTier: 'HIGH' })])],
    ['fix_5', makeBundle('fix_5', [makeBoardEntry({ calibratedProbability: 0.59, confidenceTier: 'LOW' })], { status: 'abstain' })],
    ['fix_6', makeBundle('fix_6', [makeBoardEntry({ calibratedProbability: 0.55, confidenceTier: 'LOW', recommended: false })])],
  ]);

  const quotesByMatch: Record<string, StoredOddsSnapshot[]> = {
    fix_1: [
      makeQuote('fix_1', 'TOTAL_GOALS_O15', 'Pinnacle', 1.28, 25, nowMs),
      makeQuote('fix_1', 'TOTAL_GOALS_O15', 'Betfair', 1.25, 30, nowMs),
    ],
    fix_4: [makeQuote('fix_4', 'TOTAL_GOALS_O15', 'Bet365', 1.30, 40, nowMs)],
  };

  // Test Free tier: max 2 per league in PL -> fix_3 hidden by tier cap, no why/scorecard/prices
  const freeRes = evaluateMarketFinderSlate({
    fixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds: new Set(),
    query: { family: 'goals', market: 'TOTAL_GOALS_O15', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('free', false),
    nowMs,
  });

  assert.equal(freeRes.counts.windowFixtures, 6);
  assert.equal(freeRes.counts.qualifyingTotal, 4);
  assert.equal(freeRes.counts.excludedCount, 2);
  assert.equal(freeRes.counts.hiddenByTierCap, 1);
  assert.equal(freeRes.rows.length, 3);
  assert.ok(freeRes.sameMarketRepetitionNote, 'Expected repetition note when 4/4 qualify at >=65%');
  for (const r of freeRes.rows) {
    assert.equal(r.oneLineWhy, undefined);
    assert.equal(r.scorecardChecks, undefined);
    assert.equal(r.alternatives, undefined);
    assert.equal(r.primaryPrice, undefined);
    assert.equal(r.bestOdds, undefined);
    assertCleanText(r.priceDisplay, 'free priceDisplay');
  }

  // Test Basic tier: all 4 rows, oneLineWhy present, no scorecard/prices
  const basicRes = evaluateMarketFinderSlate({
    fixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds: new Set(),
    query: { family: 'goals', market: 'TOTAL_GOALS_O15', day: 'today', minTier: 'MEDIUM', sort: 'probability' },
    tierPolicy: getMarketFinderTierPolicy('basic', false),
    nowMs,
  });
  assert.equal(basicRes.rows.length, 4);
  assert.equal(basicRes.counts.hiddenByTierCap, 0);
  assert.equal(basicRes.rows[0].fixtureId, 'fix_4'); // 0.92 highest prob
  for (const r of basicRes.rows) {
    assert.ok(r.oneLineWhy && r.oneLineWhy.length > 10);
    assert.equal(r.scorecardChecks, undefined);
    assert.equal(r.primaryPrice, undefined);
  }

  // Test Pro tier: scorecard + alternatives unlocked, prices still locked
  const proRes = evaluateMarketFinderSlate({
    fixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds: new Set(),
    query: { family: 'goals', market: 'TOTAL_GOALS_O15', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('pro', false),
    nowMs,
  });
  const fix1Pro = proRes.rows.find((r) => r.fixtureId === 'fix_1');
  assert.ok(fix1Pro?.scorecardChecks && fix1Pro.scorecardChecks.length >= 6);
  assert.ok(fix1Pro?.alternatives && fix1Pro.alternatives.length === 1);
  assert.equal(fix1Pro?.primaryPrice, undefined);

  // Test Premium tier: prices + bestOdds present, unpriced row cleanly says probability only
  const premiumRes = evaluateMarketFinderSlate({
    fixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds: new Set(),
    query: { family: 'goals', market: 'TOTAL_GOALS_O15', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  const fix1Prem = premiumRes.rows.find((r) => r.fixtureId === 'fix_1');
  const fix2Prem = premiumRes.rows.find((r) => r.fixtureId === 'fix_2');
  assert.equal(fix1Prem?.priceStatus, 'priced');
  assert.equal(fix1Prem?.primaryPrice?.decimalOdds, 1.28);
  assert.equal(fix1Prem?.bestOdds?.length, 2);
  assert.equal(fix2Prem?.priceStatus, 'probability_only');
  assert.equal(fix2Prem?.priceDisplay, 'probability only, no market price');

  // Verify no hyphens / underscores in entire response UI strings
  assertCleanText(premiumRes.summaryLine, 'summaryLine');
  assertCleanText(premiumRes.sameMarketRepetitionNote, 'repetitionNote');
  for (const ex of premiumRes.excluded) {
    assertCleanText(ex.reason, `excluded reason ${ex.fixtureId}`);
  }
  for (const r of premiumRes.rows) {
    assertCleanText(r.oneLineWhy, `oneLineWhy ${r.fixtureId}`);
    assertCleanText(r.priceDisplay, `priceDisplay ${r.fixtureId}`);
    assertCleanText(r.selectionPlain, `selectionPlain ${r.fixtureId}`);
  }

  // 3. Honest empty state when nothing qualifies
  const emptyRes = evaluateMarketFinderSlate({
    fixtures,
    pickBundles,
    quotesByMatch,
    flaggedFixtureIds: new Set(),
    query: { family: 'corners', market: 'CORNERS_O95', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.equal(emptyRes.rows.length, 0);
  assert.equal(
    emptyRes.emptyMessage,
    'No game qualifies for this market today. The model abstains when evidence is weak.'
  );
  assert.equal(emptyRes.excluded.length, 6);

  // 4. Legacy TOTAL_CORNERS_O95, AH_HOME_-0.5 + ASIAN_HANDICAP_HOME snapshot, GIBH_YES, DC_1X, and stale-data exclusion
  const aliasFixtures: Fixture[] = [
    makeFixture('fix_uk', 'comp_pl', 'PL', 'Premier League', 'Arsenal', 'West Ham', k1),
    makeFixture('fix_eu', 'comp_fl1', 'FL1', 'Ligue 1', 'Lyon', 'Nice', k2),
    { ...makeFixture('fix_stale', 'comp_pl', 'PL', 'Premier League', 'Wolves', 'Palace', k3), insufficientData: true },
  ];
  const aliasBundles = new Map<string, StoredFootballPickBundle>([
    [
      'fix_uk',
      makeBundle('fix_uk', [
        makeBoardEntry({
          marketCode: 'TOTAL_CORNERS_O95',
          marketName: 'Total corners Over 9.5',
          marketCategory: 'total_corners',
          optionType: 'corners',
          selection: 'Over 9.5 corners',
          line: 9.5,
          calibratedProbability: 0.68,
          confidenceTier: 'MEDIUM',
        }),
        makeBoardEntry({
          marketCode: 'AH_HOME_-0.5',
          marketName: 'Asian handicap',
          marketCategory: 'handicap',
          optionType: 'asian_handicap',
          selection: 'Arsenal minus 0.5',
          line: -0.5,
          calibratedProbability: 0.72,
          confidenceTier: 'HIGH',
        }),
        makeBoardEntry({
          marketCode: 'GIBH_YES',
          marketName: 'Goal in both halves',
          marketCategory: 'half_time',
          optionType: 'first_half_goals',
          selection: 'Goal in both halves Yes',
          calibratedProbability: 0.71,
          confidenceTier: 'MEDIUM',
        }),
        makeBoardEntry({
          marketCode: 'DC_1X',
          marketName: 'Double chance',
          marketCategory: 'double_chance',
          optionType: 'double_chance',
          selection: 'Arsenal or draw (1X)',
          calibratedProbability: 0.88,
          confidenceTier: 'HIGH',
        }),
      ]),
    ],
    [
      'fix_eu',
      makeBundle('fix_eu', [
        makeBoardEntry({
          marketCode: 'TOTAL_CORNERS_O95',
          marketName: 'Total corners Over 9.5',
          marketCategory: 'total_corners',
          optionType: 'corners',
          selection: 'Over 9.5 corners',
          line: 9.5,
          calibratedProbability: 0.69,
          confidenceTier: 'MEDIUM',
        }),
        makeBoardEntry({
          marketCode: 'GIBH_YES',
          marketName: 'Goal in both halves',
          marketCategory: 'half_time',
          optionType: 'first_half_goals',
          selection: 'Goal in both halves Yes',
          calibratedProbability: 0.70,
          confidenceTier: 'MEDIUM',
        }),
      ]),
    ],
    [
      'fix_stale',
      makeBundle('fix_stale', [
        makeBoardEntry({
          marketCode: 'DC_1X',
          marketName: 'Double chance',
          marketCategory: 'double_chance',
          optionType: 'double_chance',
          selection: 'Wolves or draw (1X)',
          calibratedProbability: 0.76,
          confidenceTier: 'MEDIUM',
        }),
      ]),
    ],
  ]);
  const aliasQuotes: Record<string, StoredOddsSnapshot[]> = {
    fix_uk: [
      makeQuote('fix_uk', 'ASIAN_HANDICAP_HOME', 'Pinnacle', 1.88, 15, nowMs, 'Arsenal -0.5'),
    ],
  };

  const cornersRes = evaluateMarketFinderSlate({
    fixtures: aliasFixtures,
    pickBundles: aliasBundles,
    quotesByMatch: aliasQuotes,
    flaggedFixtureIds: new Set(),
    query: { family: 'corners', market: 'CORNERS_O95', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.equal(cornersRes.rows.length, 1);
  assert.equal(cornersRes.rows[0].fixtureId, 'fix_uk');
  assert.equal(cornersRes.excluded.length, 2);

  const ahRes = evaluateMarketFinderSlate({
    fixtures: aliasFixtures,
    pickBundles: aliasBundles,
    quotesByMatch: aliasQuotes,
    flaggedFixtureIds: new Set(),
    query: { family: 'handicaps', market: 'AH_HOME_M0_5', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.equal(ahRes.rows.length, 1);
  assert.equal(ahRes.rows[0].priceStatus, 'priced');
  assert.equal(ahRes.rows[0].primaryPrice?.decimalOdds, 1.88);

  const gibhRes = evaluateMarketFinderSlate({
    fixtures: aliasFixtures,
    pickBundles: aliasBundles,
    quotesByMatch: aliasQuotes,
    flaggedFixtureIds: new Set(),
    query: { family: 'goal_in_both_halves', market: 'GIBH_YES', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.equal(gibhRes.rows.length, 2);

  const dcRes = evaluateMarketFinderSlate({
    fixtures: aliasFixtures,
    pickBundles: aliasBundles,
    quotesByMatch: aliasQuotes,
    flaggedFixtureIds: new Set(),
    query: { family: 'double_chance', market: 'DC_1X', day: 'today', minTier: 'MEDIUM', sort: 'confidence' },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.equal(dcRes.rows.length, 1);
  assert.equal(dcRes.rows[0].fixtureId, 'fix_uk');
  const staleEx = dcRes.excluded.find((e) => e.fixtureId === 'fix_stale');
  assert.equal(staleEx?.reason, 'Excluded due to stale or insufficient match data');
  assertCleanText(staleEx?.reason, 'stale exclusion reason');

  // 5. Top picks today: best pick per fixture ranked by lift over base rate,
  //    capped at 2 per league and 30% from one market, plus 20-row pagination & search.
  const leagueIds = ['comp_pl', 'comp_pd', 'comp_sa', 'comp_bl1', 'comp_fl1', 'comp_ded', 'comp_ppl', 'comp_elc', 'comp_cl'];
  const marketChoices = [
    { marketCode: 'TOTAL_GOALS_O15', marketName: 'Match goals Over 1.5', marketCategory: 'total_goals' as const, optionType: 'over_under_goals' as const, selection: 'Over 1.5 goals', line: 1.5, p: 0.90 },
    { marketCode: 'BTTS_YES', marketName: 'Both teams to score', marketCategory: 'btts' as const, optionType: 'both_teams_to_score' as const, selection: 'BTTS Yes', line: undefined, p: 0.78 },
    { marketCode: 'DC_1X', marketName: 'Double chance', marketCategory: 'double_chance' as const, optionType: 'double_chance' as const, selection: 'Home or draw (1X)', line: undefined, p: 0.91 },
    { marketCode: '1X2_HOME', marketName: 'Match result', marketCategory: 'match_result' as const, optionType: 'win' as const, selection: 'Home win', line: undefined, p: 0.72 },
    { marketCode: 'GIBH_YES', marketName: 'Goal in both halves', marketCategory: 'half_time' as const, optionType: 'first_half_goals' as const, selection: 'Goal in both halves Yes', line: undefined, p: 0.79 },
    { marketCode: 'TOTAL_GOALS_O25', marketName: 'Match goals Over 2.5', marketCategory: 'total_goals' as const, optionType: 'over_under_goals' as const, selection: 'Over 2.5 goals', line: 2.5, p: 0.77 },
  ];

  const topFixtures: Fixture[] = [];
  const topBundles = new Map<string, StoredFootballPickBundle>();
  const topQuotes: Record<string, StoredOddsSnapshot[]> = {};
  for (let i = 0; i < 24; i += 1) {
    const cid = leagueIds[i % leagueIds.length];
    const code = cid.replace('comp_', '').toUpperCase();
    const fid = `tp_${i}`;
    // 3 fixtures per league when i < 18, let's build 27 fixtures across 9 leagues (3 each)
    const fx = makeFixture(fid, cid, code, `League ${code}`, `HomeTeam${i}`, `AwayTeam${i}`, new Date(nowMs + (i + 1) * 3_600_000).toISOString());
    topFixtures.push(fx);
    // Bias half of fixtures toward marketChoices[0] (TOTAL_GOALS_O15) to test the 30% cap
    const primaryMkt = i % 2 === 0 ? marketChoices[0] : marketChoices[i % marketChoices.length];
    topBundles.set(
      fid,
      makeBundle(fid, [
        makeBoardEntry({
          marketCode: primaryMkt.marketCode,
          marketName: primaryMkt.marketName,
          marketCategory: primaryMkt.marketCategory,
          optionType: primaryMkt.optionType,
          selection: primaryMkt.selection,
          line: primaryMkt.line,
          calibratedProbability: Math.min(0.95, primaryMkt.p - (i % 5) * 0.01),
          confidenceTier: 'HIGH',
          isTopPick: true,
        }),
        makeBoardEntry({
          marketCode: 'TOTAL_GOALS_U35',
          marketName: 'Match goals Under 3.5',
          marketCategory: 'total_goals',
          optionType: 'over_under_goals',
          selection: 'Under 3.5 goals',
          line: 3.5,
          calibratedProbability: 0.73,
          confidenceTier: 'MEDIUM',
        }),
      ])
    );
    if (i === 0) {
      // Model 0.90 vs de-margined ~0.88 (within 5pp -> Market agrees)
      topQuotes[fid] = [
        makeQuote(fid, primaryMkt.marketCode, 'Pinnacle', 1.12, 10, nowMs),
        makeQuote(fid, 'TOTAL_GOALS_U15', 'Pinnacle', 7.5, 10, nowMs, 'UNDER_1.5'),
      ];
    } else if (i === 1) {
      // Model 0.77 vs de-margined ~0.50 (>10pp apart -> Market disagrees)
      topQuotes[fid] = [
        makeQuote(fid, primaryMkt.marketCode, 'Pinnacle', 1.92, 10, nowMs),
        makeQuote(fid, 'BTTS_NO', 'Pinnacle', 1.92, 10, nowMs, 'BTTS_NO'),
      ];
    } else if (i === 2) {
      // Model 0.88 vs de-margined ~0.81 (7pp apart -> neither agrees nor disagrees)
      topQuotes[fid] = [
        makeQuote(fid, primaryMkt.marketCode, 'Pinnacle', 1.18, 10, nowMs),
        makeQuote(fid, 'TOTAL_GOALS_U15', 'Pinnacle', 5.0, 10, nowMs, 'UNDER_1.5'),
      ];
    }
  }

  const topPicksRes = evaluateMarketFinderSlate({
    fixtures: topFixtures,
    pickBundles: topBundles,
    quotesByMatch: topQuotes,
    flaggedFixtureIds: new Set(),
    query: { view: 'top_picks', day: 'today', minTier: 'MEDIUM', page: 1, pageSize: 20 },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });

  assert.equal(topPicksRes.query.view, 'top_picks');
  assert.equal(topPicksRes.query.sort, 'lift');
  // Verify no fixture duplicated, max 2 per league, and max 30% per market on unpaginated slate
  const seenFix = new Set<string>();
  const leagueCounts = new Map<string, number>();
  const marketCounts = new Map<string, number>();
  for (const r of topPicksRes.rows) {
    assert.ok(!seenFix.has(r.fixtureId), 'Top picks must only return 1 pick per fixture');
    seenFix.add(r.fixtureId);
    leagueCounts.set(r.competitionId, (leagueCounts.get(r.competitionId) ?? 0) + 1);
    marketCounts.set(r.marketCode, (marketCounts.get(r.marketCode) ?? 0) + 1);
    assertCleanText(r.marketAgreementLabel ?? '', 'agreement label');
  }
  for (const [lg, c] of leagueCounts.entries()) {
    assert.ok(c <= 2, `League ${lg} exceeded cap of 2 (${c})`);
  }
  if (topPicksRes.pagination.totalRows >= 4) {
    const page1All = topPicksRes.pagination.totalRows;
    for (const [mc, c] of marketCounts.entries()) {
      assert.ok(c / page1All <= 0.30 + 1e-9, `Market ${mc} exceeded 30% cap (${c}/${page1All})`);
    }
  }

  // Agreement threshold checks (<= 5pp agrees, > 10pp disagrees, 5..10pp null)
  assert.equal(resolveMarketAgreement(0.75, 0.71).marketAgreementLabel, 'Market agrees');
  assert.equal(resolveMarketAgreement(0.75, 0.70).marketAgreementLabel, 'Market agrees');
  assert.equal(resolveMarketAgreement(0.75, 0.67).marketAgreementLabel, null);
  assert.equal(resolveMarketAgreement(0.75, 0.63).marketAgreementLabel, 'Market disagrees');
  assert.equal(resolveMarketAgreement(0.75, null).marketAgreementLabel, null);

  // Search box team and league filter check
  const searchTeamRes = evaluateMarketFinderSlate({
    fixtures: topFixtures,
    pickBundles: topBundles,
    quotesByMatch: topQuotes,
    flaggedFixtureIds: new Set(),
    query: { view: 'top_picks', day: 'today', minTier: 'MEDIUM', q: 'HomeTeam1', page: 1, pageSize: 20 },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.ok(searchTeamRes.rows.length > 0);
  assert.ok(
    searchTeamRes.rows.every((r) =>
      `${r.homeTeamName} ${r.awayTeamName} ${r.competitionName}`.toLowerCase().includes('hometeam1')
    )
  );

  // Settled reliability stats checks: < 30 hidden, >= 30 supported keeps explainer, >= 30 unsupported hides explainer
  const smallStats = computeAgreementReliabilityStats([
    ...Array.from({ length: 29 }, () => ({ calibratedProbability: 0.72, demarginedMarketProbability: 0.70, won: 1 })),
    ...Array.from({ length: 29 }, () => ({ calibratedProbability: 0.72, demarginedMarketProbability: 0.55, won: 0 })),
  ]);
  assert.equal(smallStats.showStats, false);
  assert.equal(smallStats.explainerSupported, false);
  assert.equal(smallStats.explainerText, null);

  const supportedStats = computeAgreementReliabilityStats([
    ...Array.from({ length: 30 }, (_, idx) => ({ calibratedProbability: 0.72, demarginedMarketProbability: 0.70, won: idx < 24 ? 1 : 0 })), // 80.0%
    ...Array.from({ length: 30 }, (_, idx) => ({ calibratedProbability: 0.72, demarginedMarketProbability: 0.55, won: idx < 18 ? 1 : 0 })), // 60.0%
  ]);
  assert.equal(supportedStats.showStats, true);
  assert.equal(supportedStats.agree.hitRatePct, 80);
  assert.equal(supportedStats.disagree.hitRatePct, 60);
  assert.equal(supportedStats.explainerSupported, true);
  assert.equal(
    supportedStats.explainerText,
    'When the bookmaker agrees, the pick has historically been more reliable.'
  );

  const unsupportedStats = computeAgreementReliabilityStats([
    ...Array.from({ length: 30 }, (_, idx) => ({ calibratedProbability: 0.72, demarginedMarketProbability: 0.70, won: idx < 18 ? 1 : 0 })), // 60.0%
    ...Array.from({ length: 30 }, (_, idx) => ({ calibratedProbability: 0.72, demarginedMarketProbability: 0.55, won: idx < 22 ? 1 : 0 })), // 73.3%
  ]);
  assert.equal(unsupportedStats.showStats, true);
  assert.equal(unsupportedStats.explainerSupported, false);
  assert.equal(unsupportedStats.explainerText, null);

  // Pagination check (>20 rows splits cleanly across page 1 and page 2)
  const manyFixtures = Array.from({ length: 25 }, (_, i) =>
    makeFixture(`pg_${i}`, 'comp_pl', 'PL', 'Premier League', `PgHome${i}`, `PgAway${i}`, new Date(nowMs + (i + 1) * 3_600_000).toISOString())
  );
  const manyBundles = new Map<string, StoredFootballPickBundle>(
    manyFixtures.map((fx) => [
      fx.id,
      makeBundle(fx.id, [makeBoardEntry({ calibratedProbability: 0.85, confidenceTier: 'HIGH' })]),
    ])
  );
  const pg1 = evaluateMarketFinderSlate({
    fixtures: manyFixtures,
    pickBundles: manyBundles,
    quotesByMatch: {},
    flaggedFixtureIds: new Set(),
    query: { family: 'goals', market: 'TOTAL_GOALS_O15', day: 'today', minTier: 'MEDIUM', page: 1, pageSize: 20 },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  const pg2 = evaluateMarketFinderSlate({
    fixtures: manyFixtures,
    pickBundles: manyBundles,
    quotesByMatch: {},
    flaggedFixtureIds: new Set(),
    query: { family: 'goals', market: 'TOTAL_GOALS_O15', day: 'today', minTier: 'MEDIUM', page: 2, pageSize: 20 },
    tierPolicy: getMarketFinderTierPolicy('premium', false),
    nowMs,
  });
  assert.equal(pg1.pagination.totalRows, 25);
  assert.equal(pg1.pagination.totalPages, 2);
  assert.equal(pg1.rows.length, 20);
  assert.equal(pg2.rows.length, 5);

  console.log('market_finder.test.ts PASSED (all assertions green)');
}

async function runPoolIntegrationCheck() {
  const db = getLocalDatabase();
  if (!db) return;
  const nowMs = Date.now();
  const poolDate = new Date(nowMs).toISOString().slice(0, 10);
  const res = await precomputeMarketFinderPool(nowMs, ['today']);
  assert.equal(res.poolDate, poolDate);
  const rows = db
    .prepare('SELECT id FROM market_finder_pool WHERE pool_date = ? AND day_window = ?')
    .all(poolDate, 'today') as any[];
  assert.ok(rows.length >= 1, 'Expected at least __META__ row stored in market_finder_pool');
  const queried = await queryMarketFinder({
    query: { view: 'top_picks', day: 'today', minTier: 'MEDIUM', page: 1, pageSize: 20 },
    tierPolicy: getMarketFinderTierPolicy('free', false),
    nowMs,
  });
  assert.equal(queried.query.view, 'top_picks');
  assert.equal(queried.pagination.pageSize, 20);
  db.prepare('DELETE FROM market_finder_pool WHERE pool_date = ?').run(poolDate);
}

run();
void runPoolIntegrationCheck().then(() => {
  console.log('market_finder_pool check PASSED');
});
