import assert from 'node:assert/strict';
import {
  FREE_VISIBLE_DIVISOR,
  FREE_VISIBLE_MIN,
  FREE_VISIBLE_MAX,
  getFreeVisibleCount,
} from '../config/plans';
import {
  FREE_LOCKED_LABEL,
  applyFreeTierCapToFixtures,
  applyFreeTierCapToRecommendations,
  applyFreeTierCapToSlips,
  getFreeTierUnlockedIds,
  redactLockedMarketRow,
  redactSlipAlternativesForFree,
} from '../lib/auth/tierAccess';
import {
  getMarketFinderTierPolicy,
  getSlipBuilderTierPolicy,
} from '../lib/tiers';

// 1. Verify single-source-of-truth constants and formula for required game counts
assert.equal(FREE_VISIBLE_DIVISOR, 6, 'Divisor must come from src/config/plans.ts');
assert.equal(FREE_VISIBLE_MIN, 2, 'Minimum must come from src/config/plans.ts');
assert.equal(FREE_VISIBLE_MAX, 8, 'Maximum must come from src/config/plans.ts');

assert.equal(getFreeVisibleCount(0), 0, '0 games -> 0 visible');
assert.equal(getFreeVisibleCount(3), 2, '3 games -> 2 visible (clamped to min)');
assert.equal(getFreeVisibleCount(6), 2, '6 games -> 2 visible (clamped to min)');
assert.equal(getFreeVisibleCount(12), 2, '12 games -> 2 visible');
assert.equal(getFreeVisibleCount(18), 3, '18 games -> 3 visible');
assert.equal(getFreeVisibleCount(24), 4, '24 games -> 4 visible');
assert.equal(getFreeVisibleCount(40), 7, '40 games -> 7 visible');
assert.equal(getFreeVisibleCount(60), 8, '60 games -> 8 visible (clamped to max)');

// 2. Build 24 rich fixture objects across multiple leagues (expect 4 visible)
const baseMs = Date.parse('2026-12-26T12:00:00.000Z');
const fixtures24 = Array.from({ length: 24 }, (_, idx) => {
  const num = idx + 1;
  // Intentionally tie confidence at idx 2, 3, 4 with distinct kickoffs to verify earliest kickoff tie-breaker
  const prob =
    idx === 0
      ? 0.91
      : idx === 1
      ? 0.88
      : idx === 2
      ? 0.84
      : idx === 3
      ? 0.84
      : idx === 4
      ? 0.84
      : Math.max(0.55, 0.82 - idx * 0.01);
  // idx 4 kicks off EARLIEST among the 0.84 ties, idx 3 second, idx 2 latest
  const kickoffOffsetHours = idx === 2 ? 8 : idx === 3 ? 4 : idx === 4 ? 1 : idx + 2;
  return {
    id: `fx_${String(num).padStart(2, '0')}`,
    sport: idx % 3 === 0 ? 'basketball' : 'football',
    competitionId: idx % 2 === 0 ? 'epl' : 'laliga',
    competition: {
      id: idx % 2 === 0 ? 'epl' : 'laliga',
      code: idx % 2 === 0 ? 'E0' : 'SP1',
      name: idx % 2 === 0 ? 'Premier League' : 'La Liga',
    },
    homeTeam: { id: `h_${num}`, name: `Home ${num}` },
    awayTeam: { id: `a_${num}`, name: `Away ${num}` },
    kickoffTime: new Date(baseMs + kickoffOffsetHours * 3_600_000).toISOString(),
    status: 'SCHEDULED',
    topPick: {
      marketCode: 'TOTAL_GOALS_O15',
      selection: 'Over 1.5 Goals',
      calibratedProbability: prob,
      modelProbability: prob,
      odds: 1.55,
    },
    predictions: [{ marketCode: 'TOTAL_GOALS_O15', probability: prob, odds: 1.55 }],
    writtenExplanation: {
      oneLineSummary: 'High attacking output',
      fullSummary: 'Detailed explanation text',
      calibratedProbability: prob,
      activePickMarketCode: 'TOTAL_GOALS_O15',
      activePickSelection: 'Over 1.5 Goals',
    },
    serverStats: { expectedGoalsHome: 2.1, expectedGoalsAway: 1.2 },
    basketballStats: { storedPickSelection: 'Home ML', projectedMargin: 8.5 },
    odds: { home: 1.4, draw: 4.5, away: 6.2 },
    probabilities: { home: 0.65, draw: 0.2, away: 0.15 },
    homeWinProb: 0.65,
    edge: 0.04,
  };
});

// 3. Free user ranking + strict server-side redaction
const unlockedIds24 = getFreeTierUnlockedIds(fixtures24);
assert.equal(unlockedIds24.size, 4, '24 games must unlock exactly 4 on free plan');
assert.ok(unlockedIds24.has('fx_01'), 'Highest confidence fx_01 must be unlocked');
assert.ok(unlockedIds24.has('fx_02'), 'Second highest fx_02 must be unlocked');
assert.ok(unlockedIds24.has('fx_05'), 'Tie at 0.84 with earliest kickoff (+1h) must be unlocked');
assert.ok(unlockedIds24.has('fx_04'), 'Tie at 0.84 with second earliest kickoff (+4h) must be unlocked');
assert.ok(!unlockedIds24.has('fx_03'), 'Tie at 0.84 with latest kickoff (+8h) must be locked');

const evalsMap: Record<string, any> = {};
for (const f of fixtures24) {
  evalsMap[f.id] = {
    fixtureId: f.id,
    league: f.competition.code,
    topPick: f.topPick,
    picks: f.predictions,
    writtenExplanation: f.writtenExplanation,
    context: { homeXg: 2.1, awayXg: 1.2 },
    odds: 1.55,
  };
}

const cappedFree = applyFreeTierCapToFixtures(fixtures24, evalsMap, 'free');
assert.equal(cappedFree.visibleLimit, 4, 'visibleLimit should be 4 for 24 games');
assert.equal(cappedFree.totalGames, 24, 'totalGames should be 24');
assert.equal(cappedFree.lockedCount, 20, '20 games should be locked for free user');

const FORBIDDEN_LOCKED_KEYS = [
  'topPick',
  'predictions',
  'picks',
  'writtenExplanation',
  'rawWrittenExplanation',
  'serverStats',
  'basketballStats',
  'odds',
  'marketOdds',
  'probabilities',
  'homeWinProb',
  'drawProb',
  'awayWinProb',
  'edge',
  'context',
  'marketCode',
  'marketName',
  'selectionPlain',
  'calibratedProbability',
  'oneLineWhy',
  'primaryPrice',
  'bestOdds',
  'alternatives',
  'scorecardChecks',
  'combinedOdds',
  'estimatedHitChancePct',
  'honestNotice',
];

for (const fx of cappedFree.fixtures) {
  if (fx.predictionLocked) {
    assert.equal(fx.lockedLabel, FREE_LOCKED_LABEL);
    assert.ok(fx.homeTeam?.name && fx.awayTeam?.name, 'Locked game keeps teams');
    assert.ok(fx.kickoffTime, 'Locked game keeps kickoff time');
    assert.ok(fx.competition?.name, 'Locked game keeps league');
    for (const key of FORBIDDEN_LOCKED_KEYS) {
      assert.equal(
        Object.prototype.hasOwnProperty.call(fx, key),
        false,
        `Locked fixture ${fx.id} MUST NOT leak "${key}"`
      );
    }
    const ev = cappedFree.evaluationsById[fx.id];
    assert.equal(ev?.predictionLocked, true);
    for (const key of FORBIDDEN_LOCKED_KEYS) {
      assert.equal(
        Object.prototype.hasOwnProperty.call(ev, key),
        false,
        `Locked evaluation ${fx.id} MUST NOT leak "${key}"`
      );
    }
  }
}

// 4. Paid plans (basic, pro, premium) and admin see ALL 24 games unlocked
for (const tier of ['basic', 'pro', 'premium'] as const) {
  const paidRes = applyFreeTierCapToFixtures(fixtures24, evalsMap, tier);
  assert.equal(paidRes.lockedCount, 0, `${tier} must have 0 locked games`);
  assert.equal(paidRes.visibleLimit, null, `${tier} must have null visibleLimit`);
  assert.equal(paidRes.fixtures.length, 24, `${tier} must see all 24 fixtures`);
}

const adminRes = applyFreeTierCapToFixtures(fixtures24, evalsMap, 'free', undefined, { isAdmin: true });
assert.equal(adminRes.lockedCount, 0, 'Admin must have 0 locked games even if base tier is free');
assert.equal(adminRes.visibleLimit, null, 'Admin must have null visibleLimit');

// 5. Recommendations cap matches formula and strips locked fields
const recs24 = fixtures24.map((f) => ({
  fixtureId: f.id,
  match: `${f.homeTeam.name} vs ${f.awayTeam.name}`,
  competition: f.competition.name,
  kickoff: f.kickoffTime,
  topPick: f.topPick,
  picks: f.predictions,
  writtenExplanation: f.writtenExplanation,
}));
const freeRecs = applyFreeTierCapToRecommendations(recs24, 'free');
assert.equal(freeRecs.visibleLimit, 4);
assert.equal(freeRecs.lockedCount, 20);
const lockedRec = freeRecs.items.find((r) => r.predictionLocked)!;
assert.ok(lockedRec);
for (const key of FORBIDDEN_LOCKED_KEYS) {
  assert.equal(Object.prototype.hasOwnProperty.call(lockedRec, key), false);
}

// 6. Market Finder locked row redaction & policy
const lockedMarket = redactLockedMarketRow({
  fixtureId: 'fx_99',
  homeTeamId: 'h_99',
  awayTeamId: 'a_99',
  homeTeamName: 'Team A',
  awayTeamName: 'Team B',
  competitionId: 'epl',
  competitionCode: 'E0',
  competitionName: 'Premier League',
  kickoffTime: new Date(baseMs).toISOString(),
  marketCode: 'TOTAL_GOALS_O25',
  marketName: 'Over/Under 2.5',
  selectionPlain: 'Over 2.5 Goals',
  calibratedProbability: 0.72,
  primaryPrice: { bookmaker: 'Book', decimalOdds: 1.85 },
  oneLineWhy: 'Strong scoring trend',
});
assert.equal(lockedMarket.predictionLocked, true);
assert.equal(lockedMarket.lockedLabel, FREE_LOCKED_LABEL);
for (const key of FORBIDDEN_LOCKED_KEYS) {
  assert.equal(Object.prototype.hasOwnProperty.call(lockedMarket, key), false);
}
assert.equal(getMarketFinderTierPolicy('free').capByVisibleFormula, true);
assert.equal(getMarketFinderTierPolicy('free').enabled, true);
assert.equal(getMarketFinderTierPolicy('basic').capByVisibleFormula, false);
assert.equal(getMarketFinderTierPolicy('pro').capByVisibleFormula, false);
assert.equal(getMarketFinderTierPolicy('premium').capByVisibleFormula, false);
assert.equal(getMarketFinderTierPolicy('free', true).capByVisibleFormula, false);

// 7. Slip builder cap matches formula and strips locked slip/alternatives data
const slips12 = Array.from({ length: 12 }, (_, idx) => ({
  slipId: `slip_${idx + 1}`,
  combinedOdds: 2.1 + idx * 0.1,
  estimatedHitChancePct: 50 - idx,
  honestNotice: 'Model estimate only',
  legs: [
    {
      matchId: `fx_${idx + 1}`,
      sport: 'football',
      matchLabel: `Home ${idx + 1} vs Away ${idx + 1}`,
      competitionName: 'Premier League',
      kickoffTime: new Date(baseMs + idx * 3_600_000).toISOString(),
      marketCode: 'TOTAL_GOALS_O15',
      selection: 'Over 1.5',
      decimalOdds: 1.5,
      calibratedProbability: 0.7,
    },
  ],
}));
const cappedSlips = applyFreeTierCapToSlips(slips12, 'free');
assert.equal(cappedSlips.visibleLimit, 2, '12 slips -> 2 visible on free plan');
assert.equal(cappedSlips.lockedCount, 10, '10 slips locked on free plan');
const lockedSlip = cappedSlips.slips.find((s) => s.predictionLocked)!;
for (const key of FORBIDDEN_LOCKED_KEYS) {
  assert.equal(Object.prototype.hasOwnProperty.call(lockedSlip, key), false);
}
assert.equal(Object.prototype.hasOwnProperty.call(lockedSlip.legs[0], 'decimalOdds'), false);
assert.equal(Object.prototype.hasOwnProperty.call(lockedSlip.legs[0], 'selection'), false);
assert.equal(Object.prototype.hasOwnProperty.call(lockedSlip.legs[0], 'calibratedProbability'), false);

const filteredAlts = redactSlipAlternativesForFree(
  { fx_1: [{ decimalOdds: 1.5 }], fx_9: [{ decimalOdds: 1.9 }] },
  new Set(['fx_1'])
);
assert.ok(filteredAlts.fx_1, 'Unlocked match alternatives kept');
assert.equal(filteredAlts.fx_9, undefined, 'Locked match alternatives stripped');

assert.equal(getSlipBuilderTierPolicy('free').capByVisibleFormula, true);
assert.equal(getSlipBuilderTierPolicy('basic').capByVisibleFormula, false);
assert.equal(getSlipBuilderTierPolicy('pro').capByVisibleFormula, false);
assert.equal(getSlipBuilderTierPolicy('premium').capByVisibleFormula, false);
assert.equal(getSlipBuilderTierPolicy('free', true).capByVisibleFormula, false);

console.log('PASS: free_plan_limit.test.ts (all assertions passed)');
