import assert from 'node:assert/strict';
import { getMaxLegsForTargetOdds, SLIP_BUILDER_GLOBAL_BOUNDS } from '../lib/tiers';
import { searchSlipsWithStats } from '../lib/slips/slipSearch';
import type { SlipCandidateLeg, SlipMarketGroupKey } from '../lib/slips/types';

function makeFairLeg(params: {
  idx: number;
  marketCode: string;
  marketGroup: SlipMarketGroupKey;
  selection: string;
  prob: number;
  compId: string;
  compName: string;
  confidenceTier?: 'HIGH' | 'MEDIUM' | 'LOW';
  nowMs: number;
}): SlipCandidateLeg {
  const decimalOdds = Math.round((1 / params.prob) * 100) / 100;
  const kickoffIso = new Date(params.nowMs + (params.idx + 1) * 3_600_000).toISOString();
  const home = `Home Team ${params.idx}`;
  const away = `Away Team ${params.idx}`;
  return {
    matchId: `match_${params.idx}`,
    sport: 'football',
    matchLabel: `${home} vs ${away}`,
    homeTeamId: `team_h_${params.idx}`,
    awayTeamId: `team_a_${params.idx}`,
    homeTeamName: home,
    awayTeamName: away,
    competitionId: params.compId,
    competitionCode: params.compId.toUpperCase(),
    competitionName: params.compName,
    kickoffTime: kickoffIso,
    marketCode: params.marketCode,
    marketGroup: params.marketGroup,
    marketName: params.marketCode,
    selection: params.selection,
    line: null,
    decimalOdds,
    oddsSourceType: 'model_fair',
    oddsSourceLabel: 'Fair odds (no live price)',
    minimumRequiredOdds: decimalOdds,
    bookmakerName: 'Fair odds (no live price)',
    observedAt: null,
    priceAgeMinutes: null,
    priceAgeLabel: 'Fair odds (no live price)',
    calibratedProbability: params.prob,
    modelProbability: params.prob,
    fairProbability: params.prob,
    probabilitySource: 'model_estimate',
    impliedProbability: null,
    marketEdge: null,
    expectedValue: null,
    confidenceTier: params.confidenceTier ?? 'MEDIUM',
    passedBacktest: true,
    isSpeculative: false,
    isExperimental: false,
    teamNewsLowered: false,
    teamNewsNote: null,
    oneLineWhy: 'Calibrated fair probability test leg.',
    bookmakerQuotes: [],
    sampleMatchesCount: 40,
  };
}

function buildSlate(matchCount: number, nowMs: number): SlipCandidateLeg[] {
  const comps = [
    { id: 'comp_pl', name: 'Premier League' },
    { id: 'comp_pd', name: 'La Liga' },
    { id: 'comp_sa', name: 'Serie A' },
    { id: 'comp_bl1', name: 'Bundesliga' },
    { id: 'comp_fl1', name: 'Ligue 1' },
    { id: 'comp_ded', name: 'Eredivisie' },
  ];
  const legs: SlipCandidateLeg[] = [];
  for (let i = 0; i < matchCount; i++) {
    const comp = comps[i % comps.length];
    const p1 = 0.84 - (i % 5) * 0.01;
    const p2 = 0.77 - (i % 4) * 0.01;
    const p3 = 0.73 - (i % 3) * 0.004;
    const pBold = 0.56 - (i % 4) * 0.01;

    legs.push(
      makeFairLeg({
        idx: i,
        marketCode: 'TOTAL_GOALS_O15',
        marketGroup: 'total_goals',
        selection: 'Over 1.5 goals',
        prob: p1,
        compId: comp.id,
        compName: comp.name,
        confidenceTier: 'HIGH',
        nowMs,
      }),
      makeFairLeg({
        idx: i,
        marketCode: 'DOUBLE_CHANCE_1X',
        marketGroup: 'double_chance',
        selection: 'Home or Draw',
        prob: p2,
        compId: comp.id,
        compName: comp.name,
        confidenceTier: 'MEDIUM',
        nowMs,
      }),
      makeFairLeg({
        idx: i,
        marketCode: 'TOTAL_GOALS_U35',
        marketGroup: 'total_goals',
        selection: 'Under 3.5 goals',
        prob: p3,
        compId: comp.id,
        compName: comp.name,
        confidenceTier: 'MEDIUM',
        nowMs,
      }),
      makeFairLeg({
        idx: i,
        marketCode: 'BTTS_YES',
        marketGroup: 'btts',
        selection: 'Both teams to score: Yes',
        prob: pBold,
        compId: comp.id,
        compName: comp.name,
        confidenceTier: 'LOW',
        nowMs,
      })
    );
  }
  return legs;
}

console.log('--- RUNNING SLIP BUILDER FAIR ODDS TARGETS TEST ---');

assert.ok(
  SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs <= 25,
  `Global leg cap (${SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs}) must not exceed 25`
);

const nowMs = Date.UTC(2026, 10, 29, 10, 0, 0);
const nowIso = new Date(nowMs).toISOString();
const slate25 = buildSlate(25, nowMs);

// 1. Test required targets 2, 5, 20, 80, 1000 in fair-odds mode (safe default + balanced + bold)
const targets = [2, 5, 20, 80, 1000];
for (const riskLevel of ['safe', 'balanced', 'bold'] as const) {
  const oddsList: number[] = [];
  for (const targetOdds of targets) {
    const maxLegs = getMaxLegsForTargetOdds(targetOdds, undefined, riskLevel);
    assert.ok(maxLegs <= 25, `maxLegs (${maxLegs}) must not exceed 25`);

    const res = searchSlipsWithStats(slate25, {
      targetOdds,
      oddsBasis: 'model_fair',
      riskLevel,
      style: riskLevel,
      minTier: 'MEDIUM',
      maxLegs,
      nowIso,
      allowClosestFallback: true,
      skipDayFilterInValidation: true,
      filterValidationRequest: {
        day: 'today',
        sport: 'football',
        competitionIds: [],
        markets: [],
        oddsBasis: 'model_fair',
        minTier: 'MEDIUM',
        riskLevel,
        maxPriceAgeMinutes: SLIP_BUILDER_GLOBAL_BOUNDS.maxPriceAgeMinutes,
      },
    });

    assert.ok(res.slips.length > 0, `Expected at least 1 slip for target ${targetOdds} (${riskLevel})`);
    const slip = res.slips[0];
    assert.ok(slip.legsCount <= 25, `Returned legs (${slip.legsCount}) must not exceed 25`);
    const uniqueMatches = new Set(slip.legs.map((l) => l.matchId));
    assert.equal(uniqueMatches.size, slip.legsCount, 'Must keep strictly one leg per fixture');

    if (riskLevel !== 'bold') {
      for (const leg of slip.legs) {
        assert.ok(
          leg.calibratedProbability >= 0.72 - 1e-9,
          `No ineligible leg padding allowed in ${riskLevel}: got ${leg.calibratedProbability}`
        );
      }
    }

    oddsList.push(slip.combinedOdds);
  }

  for (let i = 1; i < oddsList.length; i++) {
    assert.ok(
      oddsList[i] + 1e-6 >= oddsList[i - 1],
      `Total odds must be non-decreasing for ${riskLevel}: target ${targets[i - 1]} -> ${oddsList[i - 1]}, target ${targets[i]} -> ${oddsList[i]}`
    );
  }

  const distinctOdds = new Set(oddsList.map((o) => o.toFixed(2)));
  assert.ok(
    distinctOdds.size >= 4,
    `Expected distinct odds across targets 2, 5, 20, 80, 1000 for ${riskLevel}; got [${oddsList.join(', ')}]`
  );
  console.log(`✓ ${riskLevel}: targets [2, 5, 20, 80, 1000] -> odds [${oddsList.join(', ')}]`);
}

// 2. Test Honest Ceiling message on unreachable target >= 100 (1000 on 18-match slate and 10000 on 25-match slate) and < 100 (80 on 6-match slate)
const slate18 = buildSlate(18, nowMs);
const res1000 = searchSlipsWithStats(slate18, {
  targetOdds: 1000,
  oddsBasis: 'model_fair',
  riskLevel: 'safe',
  style: 'safe',
  minTier: 'MEDIUM',
  maxLegs: getMaxLegsForTargetOdds(1000, undefined, 'safe'),
  nowIso,
  allowClosestFallback: true,
  skipDayFilterInValidation: true,
});
assert.ok(res1000.slips.length === 1 && res1000.usedClosestFallback, '1000 in safe on 18 matches should hit honest ceiling');
const msg1000 = res1000.maxReachableMessage ?? res1000.slips[0].closestWarningText ?? '';
assert.match(
  msg1000,
  /^Maximum reachable today: .+ odds \(hit chance .+%\) with \d+ legs\. Your target of 1000 needs more fixtures or higher-priced picks\./,
  `Unexpected ceiling prefix: ${msg1000}`
);
assert.match(
  msg1000,
  /Very unlikely: a slip like this lands about 1 time in /,
  `Expected >=100 'Very unlikely' line: ${msg1000}`
);
assert.ok(
  res1000.slips[0].correlationMultiplier < 1.0,
  'Expected same-league correlation discount on multi-league 18-match ceiling slip'
);
console.log(`✓ Honest ceiling (>=100, target 1000): ${msg1000}`);

const res10000 = searchSlipsWithStats(slate25, {
  targetOdds: 10000,
  oddsBasis: 'model_fair',
  riskLevel: 'safe',
  style: 'safe',
  minTier: 'MEDIUM',
  maxLegs: getMaxLegsForTargetOdds(10000, undefined, 'safe'),
  nowIso,
  allowClosestFallback: true,
  skipDayFilterInValidation: true,
});
assert.ok(res10000.slips.length === 1 && res10000.usedClosestFallback, '10000 in safe on 25 matches should hit honest ceiling');
const msg10000 = res10000.maxReachableMessage ?? res10000.slips[0].closestWarningText ?? '';
assert.match(msg10000, /Your target of 10000 needs more fixtures or higher-priced picks\./);
assert.match(msg10000, /Very unlikely: a slip like this lands about 1 time in /);
console.log(`✓ Honest ceiling (>=100, target 10000): ${msg10000}`);

const smallSlate6 = buildSlate(6, nowMs);
const res80Small = searchSlipsWithStats(smallSlate6, {
  targetOdds: 80,
  oddsBasis: 'model_fair',
  riskLevel: 'safe',
  style: 'safe',
  minTier: 'MEDIUM',
  maxLegs: getMaxLegsForTargetOdds(80, undefined, 'safe'),
  nowIso,
  allowClosestFallback: true,
  skipDayFilterInValidation: true,
});
const msg80Small = res80Small.maxReachableMessage ?? res80Small.slips[0]?.closestWarningText ?? '';
assert.match(
  msg80Small,
  /^Maximum reachable today: .+ odds \(hit chance .+%\) with \d+ legs\. Your target of 80 needs more fixtures or higher-priced picks\.$/,
  `Unexpected ceiling message for target < 100: ${msg80Small}`
);
assert.ok(!msg80Small.includes('Very unlikely:'), 'Target < 100 should not append Very unlikely note');
console.log(`✓ Honest ceiling (<100): ${msg80Small}`);

console.log('--- SLIP BUILDER FAIR ODDS TARGETS TEST PASSED ---');
