import assert from 'node:assert';
import {
  buildSlipCandidatesFromEvaluatedSlates,
  formatPriceAgeLabel,
  isPriceFresh,
  type EvaluatedFootballSlateEntry,
} from '../lib/slips/candidateBuilder';
import { searchSlipsWithStats } from '../lib/slips/slipSearch';
import { evaluateOddsRefreshWindow } from '../lib/data/providerBudget';
import {
  THE_ODDS_API_MONTHLY_CAP,
  THE_ODDS_API_STOP_USED_THRESHOLD,
} from '../lib/data/providerCallLogger';
import { evaluateFixtureMarkets } from '../lib/prediction/marketSelection';
import { buildFixtureContextFromStats } from '../lib/data/fixtureStatistics';
import type { Fixture } from '../types';
import type { StoredOddsSnapshot } from '../lib/data/matchesStore';

function makeUpcomingFixture(id: string, home: string, away: string, kickoffIso: string): Fixture {
  return {
    id,
    sport: 'football',
    competition: {
      id: 'comp_pl',
      code: 'PL',
      name: 'Premier League',
      country: 'England',
    },
    seasonYear: 2026,
    matchday: 15,
    kickoffTime: kickoffIso,
    status: 'TIMED',
    venue: 'Test Stadium',
    homeTeam: {
      id: `team_${id}_h`,
      name: home,
      shortName: home.slice(0, 3).toUpperCase(),
      tla: home.slice(0, 3).toUpperCase(),
    },
    awayTeam: {
      id: `team_${id}_a`,
      name: away,
      shortName: away.slice(0, 3).toUpperCase(),
      tla: away.slice(0, 3).toUpperCase(),
    },
    score: {
      home: null,
      away: null,
      halftimeHome: null,
      halftimeAway: null,
    },
    source: 'football-data.org',
  };
}

function makeFootballEntry(
  id: string,
  home: string,
  away: string,
  kickoffIso: string,
  snapshots: StoredOddsSnapshot[] = []
): EvaluatedFootballSlateEntry {
  const fixture = makeUpcomingFixture(id, home, away, kickoffIso);
  const stats = {
    homeAttackRating: 1.38,
    homeDefenseRating: 0.88,
    awayAttackRating: 1.02,
    awayDefenseRating: 1.24,
    homeFormPoints: 13,
    awayFormPoints: 6,
    homeGoalsScoredAvg: 1.95,
    homeGoalsConcededAvg: 0.9,
    awayGoalsScoredAvg: 1.05,
    awayGoalsConcededAvg: 1.5,
    homeXg: 1.92,
    awayXg: 0.98,
    expectedCornersHome: 5.9,
    expectedCornersAway: 4.3,
    expectedCards: 4.1,
    sampleSizeMatches: 24,
    homeSampleMatches: 24,
    awaySampleMatches: 24,
    dataCoverageScore: 0.96,
    lineupConfirmed: true,
    stateTags: [] as string[],
  };
  const context = buildFixtureContextFromStats(fixture, stats as any);
  const evalResult = evaluateFixtureMarkets(context, 6, undefined);
  return {
    fixture,
    context,
    evalResult,
    snapshots,
    isModeratedOut: false,
  };
}

async function runTests() {
  console.log('=== SLIP BUILDER LOW BANDS, FAIR ODDS, DC DERIVATION & ODDS AUDIT TESTS ===');
  const nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
  const ko1 = new Date(nowMs + 4 * 3_600_000).toISOString();
  const ko2 = new Date(nowMs + 5 * 3_600_000).toISOString();
  const ko3 = new Date(nowMs + 6 * 3_600_000).toISOString();

  // 1. Price age label ("Price from 4 h ago") & 6h staleness threshold
  const obs4h = new Date(nowMs - 4 * 3_600_000).toISOString();
  const obs7h = new Date(nowMs - 7 * 3_600_000).toISOString();
  const age4h = formatPriceAgeLabel(obs4h, nowMs);
  assert.strictEqual(age4h.label, 'Price from 4 h ago');
  assert.strictEqual(isPriceFresh(obs4h, Date.parse(ko1), nowMs, 360), true);
  assert.strictEqual(isPriceFresh(obs7h, Date.parse(ko1), nowMs, 360), false);

  // 2. Build candidates when NO live prices exist -> model fair fill + labels
  const eNoOdds1 = makeFootballEntry('fix_noodds_1', 'Arsenal', 'West Ham', ko1, []);
  const eNoOdds2 = makeFootballEntry('fix_noodds_2', 'Liverpool', 'Brentford', ko2, []);
  const eNoOdds3 = makeFootballEntry('fix_noodds_3', 'Chelsea', 'Fulham', ko3, []);

  const fairOnlyOut = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'all',
      competitionIds: [],
      markets: [],
      oddsBasis: 'real',
      bestPriceComparison: true,
      nowMs,
    },
    footballEntries: [eNoOdds1, eNoOdds2, eNoOdds3],
    basketballEntries: [],
    flaggedFixtureIds: new Set(),
    skipDayFilter: true,
  });

  assert.ok(fairOnlyOut.candidates.length > 0, 'Eligible legs must build even with 0 stored bookmaker prices');
  assert.ok(
    fairOnlyOut.candidates.every(
      (c) => c.oddsSourceType === 'model_fair' && c.oddsSourceLabel === 'Fair odds (no live price)'
    ),
    'Missing live price legs must carry Fair odds (no live price) label'
  );

  // Build 1.50 to 1.55 and 1.55 to 1.60 slips with no live prices
  const band150NoPrices = searchSlipsWithStats(fairOnlyOut.candidates, {
    targetOdds: 1.525,
    bandId: '1.50_to_1.55',
    minLegs: 1,
    maxLegs: 3,
    minCombinedOdds: 1.50,
    maxCombinedOdds: 1.55,
    style: 'safe',
    riskLevel: 'safe',
    minTier: 'MEDIUM',
    allowClosestFallback: true,
    nowIso: new Date(nowMs).toISOString(),
  });
  assert.ok(band150NoPrices.slips.length > 0, '1.50 to 1.55 must build slip even with no live prices');
  const slip150 = band150NoPrices.slips[0];
  assert.strictEqual(slip150.isBookable, false, 'Fair-odds slip must never be marked bookable');
  assert.strictEqual(slip150.includesModelFairOdds, true);
  assert.strictEqual(slip150.oddsSourceLabel, 'Fair odds (no live price)');
  assert.strictEqual(
    slip150.modelFairWarning,
    `Play only if your bookmaker offers at least ${slip150.combinedOdds.toFixed(2)}. Lower than that is not worth it.`
  );
  assert.ok(
    slip150.legs.every(
      (l) => typeof l.minimumRequiredOdds === 'number' && l.minimumRequiredOdds >= 1.03
    ),
    'Every fair-odds leg must expose minimumRequiredOdds'
  );

  const band155NoPrices = searchSlipsWithStats(fairOnlyOut.candidates, {
    targetOdds: 1.575,
    bandId: '1.55_to_1.60',
    minLegs: 1,
    maxLegs: 3,
    minCombinedOdds: 1.55,
    maxCombinedOdds: 1.60,
    style: 'safe',
    riskLevel: 'safe',
    minTier: 'MEDIUM',
    allowClosestFallback: true,
    nowIso: new Date(nowMs).toISOString(),
  });
  assert.ok(band155NoPrices.slips.length > 0, '1.55 to 1.60 must build slip even with no live prices');
  assert.strictEqual(band155NoPrices.slips[0].isBookable, false);

  // 3. Single eligible match closest fallback vs zero eligible matches
  const singleMatchCand = fairOnlyOut.candidates.filter((c) => c.matchId === 'fix_noodds_1');
  const singleRes = searchSlipsWithStats(singleMatchCand, {
    targetOdds: 1.525,
    bandId: '1.50_to_1.55',
    minLegs: 1,
    maxLegs: 3,
    minCombinedOdds: 1.50,
    maxCombinedOdds: 1.55,
    style: 'safe',
    riskLevel: 'safe',
    minTier: 'MEDIUM',
    allowClosestFallback: true,
    nowIso: new Date(nowMs).toISOString(),
  });
  assert.ok(
    singleRes.slips.length > 0,
    'Single eligible match must return closest single-leg slip instead of failing as Not available'
  );

  const zeroRes = searchSlipsWithStats([], {
    targetOdds: 1.525,
    bandId: '1.50_to_1.55',
    minLegs: 1,
    maxLegs: 3,
    minCombinedOdds: 1.50,
    maxCombinedOdds: 1.55,
    style: 'safe',
    riskLevel: 'safe',
    minTier: 'MEDIUM',
    allowClosestFallback: true,
    nowIso: new Date(nowMs).toISOString(),
  });
  assert.strictEqual(zeroRes.slips.length, 0, '0 eligible legs must return empty slips');

  // 4. Double Chance derivation from 1X2 even if stale direct DC exists
  const dc1xSnapshots: StoredOddsSnapshot[] = [
    {
      match_id: 'fix_dc_1',
      bookmaker: 'Pinnacle',
      market_code: 'DC_1X',
      selection: '1X',
      decimal_odds: 1.25,
      observed_at: obs7h, // stale direct DC
      snapshot_type: 'live_pre_kickoff',
      source: 'the-odds-api',
    },
    {
      match_id: 'fix_dc_1',
      bookmaker: 'Bet365',
      market_code: '1X2_HOME',
      selection: 'Home',
      decimal_odds: 1.72,
      observed_at: obs4h,
      snapshot_type: 'live_pre_kickoff',
      source: 'the-odds-api',
    },
    {
      match_id: 'fix_dc_1',
      bookmaker: 'Bet365',
      market_code: '1X2_DRAW',
      selection: 'Draw',
      decimal_odds: 3.80,
      observed_at: obs4h,
      snapshot_type: 'live_pre_kickoff',
      source: 'the-odds-api',
    },
    {
      match_id: 'fix_dc_1',
      bookmaker: 'Bet365',
      market_code: '1X2_AWAY',
      selection: 'Away',
      decimal_odds: 4.80,
      observed_at: obs4h,
      snapshot_type: 'live_pre_kickoff',
      source: 'the-odds-api',
    },
  ];
  const eDc = makeFootballEntry('fix_dc_1', 'Arsenal', 'Everton', ko1, dc1xSnapshots);
  const dcOut = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'all',
      competitionIds: [],
      markets: ['double_chance'],
      oddsBasis: 'real',
      bestPriceComparison: true,
      nowMs,
    },
    footballEntries: [eDc],
    basketballEntries: [],
    flaggedFixtureIds: new Set(),
    skipDayFilter: true,
  });
  const dc1xLeg = dcOut.candidates.find((c) => c.marketCode === 'DC_1X');
  assert.ok(dc1xLeg, 'DC_1X leg must exist');
  assert.strictEqual(dc1xLeg!.oddsSourceType, 'real_bookmaker');
  assert.strictEqual(dc1xLeg!.oddsSourceLabel, 'Bookmaker price');
  assert.strictEqual(dc1xLeg!.derivedFrom1X2, true, 'Fresh 1X2 must derive DC_1X when direct DC is stale/missing');
  assert.strictEqual(dc1xLeg!.isStalePrice, false);
  assert.strictEqual(dc1xLeg!.priceAgeLabel, 'Price from 4 h ago');

  // 5. Mixed real + fair legs: prefers real bookmaker legs while filling missing with fair odds
  const mixedOut = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'all',
      competitionIds: [],
      markets: [],
      oddsBasis: 'real',
      bestPriceComparison: true,
      nowMs,
    },
    footballEntries: [eDc, eNoOdds2],
    basketballEntries: [],
    flaggedFixtureIds: new Set(),
    skipDayFilter: true,
  });
  const realLegs = mixedOut.candidates.filter((c) => c.oddsSourceType === 'real_bookmaker');
  const fairLegs = mixedOut.candidates.filter((c) => c.oddsSourceType === 'model_fair');
  assert.ok(realLegs.length > 0 && fairLegs.length > 0, 'Mixed pool must contain both real and fair legs');

  // 6. Explicit model_fair oddsBasis produces only model fair legs even when real quotes exist
  const forcedFairOut = buildSlipCandidatesFromEvaluatedSlates({
    input: {
      day: 'today',
      sport: 'all',
      competitionIds: [],
      markets: ['double_chance'],
      oddsBasis: 'model_fair',
      bestPriceComparison: true,
      nowMs,
    },
    footballEntries: [eDc],
    basketballEntries: [],
    flaggedFixtureIds: new Set(),
    skipDayFilter: true,
  });
  assert.ok(forcedFairOut.candidates.length > 0);
  assert.ok(
    forcedFairOut.candidates.every((c) => c.oddsSourceType === 'model_fair'),
    'Explicit oddsBasis=model_fair must output model_fair legs only'
  );

  // 7. Refresh window (morning 06-10 UTC & T-4h..T-1.5h pre-kickoff) & 90% budget constant
  assert.strictEqual(THE_ODDS_API_MONTHLY_CAP, 500);
  assert.strictEqual(THE_ODDS_API_STOP_USED_THRESHOLD, 450);

  const morningMs = Date.UTC(2026, 11, 12, 8, 0, 0);
  assert.strictEqual(
    evaluateOddsRefreshWindow(morningMs, [new Date(morningMs + 8 * 3_600_000).toISOString()]).inWindow,
    true
  );
  const preKoNowMs = Date.UTC(2026, 11, 12, 12, 0, 0);
  assert.strictEqual(
    evaluateOddsRefreshWindow(preKoNowMs, [new Date(Date.UTC(2026, 11, 12, 15, 0, 0)).toISOString()]).inWindow,
    true
  );
  assert.strictEqual(
    evaluateOddsRefreshWindow(Date.UTC(2026, 11, 12, 2, 0, 0), [
      new Date(Date.UTC(2026, 11, 12, 15, 0, 0)).toISOString(),
    ]).inWindow,
    false
  );

  console.log('ALL SLIP BUILDER & ODDS AUDIT CHECKS PASSED');
}

runTests().catch((err) => {
  console.error('slip_builder_odds_audit.test.ts FAILED:', err);
  process.exit(1);
});
