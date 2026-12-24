import assert from 'node:assert/strict';
import { searchSlipsWithStats } from '../src/lib/slips/slipSearch';
import { computeCorrelationAdjustment } from '../src/lib/slips/slipProbability';
import { matchesDayFilter } from '../src/lib/utils/dateWindow';
import type { SlipCandidateLeg } from '../src/lib/slips/types';

function makeLeg(idx: number, overrides: Partial<SlipCandidateLeg> = {}): SlipCandidateLeg {
  const leagues = ['comp_epl', 'comp_laliga', 'comp_seriea', 'comp_bundesliga', 'comp_ligue1'];
  const markets = ['DC_1X', 'TOTAL_GOALS_O15', 'DC_X2', 'TOTAL_GOALS_U35', 'BTTS_YES'];
  const league = leagues[idx % leagues.length];
  const market = markets[idx % markets.length];
  const kickoff = new Date(Date.now() + (3 + idx) * 60 * 60 * 1000).toISOString();

  return {
    matchId: `m_${idx}`,
    sport: 'football',
    competitionId: league,
    competitionName: league.toUpperCase(),
    homeTeamId: `home_${idx}`,
    awayTeamId: `away_${idx}`,
    homeTeamName: `Home ${idx}`,
    awayTeamName: `Away ${idx}`,
    matchLabel: `Home ${idx} vs Away ${idx}`,
    kickoffTime: kickoff,
    marketCode: market,
    marketGroup: 'results',
    marketLabel: market,
    selection: `Pick ${idx}`,
    decimalOdds: 1.4,
    oddsSourceType: 'real_bookmaker',
    bookmakerName: 'TestBook',
    priceAgeMinutes: 15,
    priceAgeLabel: '15m ago',
    calibratedProbability: 0.70,
    fairProbability: 0.69,
    impliedProbability: 1 / 1.4,
    overround: 1.04,
    confidenceTier: idx % 2 === 0 ? 'HIGH' : 'MEDIUM',
    passedBacktest: true,
    isExperimental: false,
    isSpeculative: false,
    isRecommendedByFixtures: true,
    oneLineWhy: 'Synthetic test candidate',
    ...overrides,
  };
}

function run() {
  const nowIso = new Date().toISOString();

  // 1. Synthetic pool of 20 legs at ~1.40 odds: Target 20 + Auto must return ~8-9 legs inside [17, 23]
  const pool20: SlipCandidateLeg[] = Array.from({ length: 20 }, (_, i) => {
    const jitter = ((i % 5) - 2) * 0.015; // 1.37..1.43
    const odds = Math.round((1.4 + jitter) * 100) / 100;
    return makeLeg(i, {
      decimalOdds: odds,
      calibratedProbability: 0.67 + (i % 4) * 0.01,
    });
  });

  const autoRes = searchSlipsWithStats(pool20, {
    targetOdds: 20,
    riskLevel: 'safe',
    nowIso,
  });

  assert.equal(autoRes.cannotReachTarget, false, 'Target 20 + Auto must be reachable with 20 legs at ~1.4 odds');
  assert.equal(autoRes.usedClosestFallback, false, 'Must not fall back to closest when band is reachable');
  assert.ok(autoRes.slips.length > 0, 'Must return at least one slip');

  const topSlip = autoRes.slips[0];
  assert.ok(
    topSlip.legsCount >= 8 && topSlip.legsCount <= 10,
    `Expected ~8-9 legs for target 20 with ~1.4 odds, got ${topSlip.legsCount}`
  );
  assert.ok(
    topSlip.combinedOdds >= 17.0 && topSlip.combinedOdds <= 23.0,
    `Combined odds ${topSlip.combinedOdds} must be inside [17.0, 23.0] (20 ± 15%)`
  );
  assert.ok(topSlip.estimatedHitChancePct > 0 && topSlip.estimatedHitChancePct < 100, 'Joint hit chance % must be valid');
  assert.ok(
    topSlip.honestNotice.includes('Long slips rarely hit. Joint chance is'),
    `Expected long slip notice in honestNotice, got: ${topSlip.honestNotice}`
  );
  assert.ok(
    !(autoRes.bestByLegCount || []).some((o) =>
      String(o.reasonIfUnavailable || '').includes('No 1 leg combination')
    ),
    'Must not emit misleading hardcoded 1-4 leg failure strings'
  );

  // 2. Manual exact legs (exactLegs: 9) on the 20-leg pool
  const exactRes = searchSlipsWithStats(pool20, {
    targetOdds: 20,
    exactLegs: 9,
    riskLevel: 'safe',
    nowIso,
  });
  assert.equal(exactRes.cannotReachTarget, false, 'Manual exactLegs=9 must reach target 20');
  assert.equal(exactRes.slips[0]?.legsCount, 9, 'Manual exactLegs=9 must return exactly 9 legs');
  assert.ok(
    exactRes.slips[0].combinedOdds >= 17.0 && exactRes.slips[0].combinedOdds <= 23.0,
    `Manual 9-leg combined odds ${exactRes.slips[0].combinedOdds} must be in [17, 23]`
  );

  // 3. Small pool (3 legs at 1.40 odds): honest "cannot reach" state
  const smallPool = [makeLeg(0), makeLeg(1), makeLeg(2)];
  const smallRes = searchSlipsWithStats(smallPool, {
    targetOdds: 20,
    riskLevel: 'safe',
    nowIso,
  });
  assert.equal(smallRes.combinationsInBand, 0, 'Small pool must have 0 combinations in band');
  assert.equal(smallRes.cannotReachTarget, true, 'Small pool must set cannotReachTarget = true');
  assert.equal(smallRes.eligibleLegs, 3, 'Must accurately report 3 eligible legs');
  assert.ok(
    smallRes.maxReachableOdds !== null && Math.abs(smallRes.maxReachableOdds - 2.74) < 0.05,
    `Expected maxReachableOdds ~2.74, got ${smallRes.maxReachableOdds}`
  );
  assert.ok(
    smallRes.maxReachableMessage &&
      smallRes.maxReachableMessage.includes('3 eligible legs') &&
      smallRes.maxReachableMessage.includes('2.74'),
    `Unexpected maxReachableMessage: ${smallRes.maxReachableMessage}`
  );

  // 4. Evidence gate strictly enforced: never pad failing legs
  const gatedPool: SlipCandidateLeg[] = [
    makeLeg(0, { decimalOdds: 1.4 }),
    makeLeg(1, { decimalOdds: 1.4 }),
    ...Array.from({ length: 8 }, (_, i) =>
      makeLeg(10 + i, {
        decimalOdds: 1.5,
        confidenceTier: 'LOW',
        passedBacktest: i % 2 === 0 ? false : true,
        isExperimental: i % 3 === 0 ? true : false,
      })
    ),
  ];
  const strictRes = searchSlipsWithStats(gatedPool, {
    targetOdds: 20,
    riskLevel: 'safe',
    nowIso,
  });
  assert.equal(strictRes.cannotReachTarget, true, 'Strict pool must not reach target 20 by padding failing legs');
  assert.equal(strictRes.eligibleLegs, 2, 'Only 2 legs pass evidence gate in safe mode');
  for (const s of strictRes.slips) {
    for (const l of s.legs) {
      assert.notEqual(l.confidenceTier, 'LOW', 'Safe slip must never include LOW tier unless user opts in');
      assert.notEqual(l.passedBacktest, false, 'Must never pad unvalidated legs');
      assert.notEqual(l.isExperimental, true, 'Must never pad experimental legs');
    }
  }

  // With includeLowerTier: true, LOW tier is allowed ONLY if evidence gate passes
  const expandedRes = searchSlipsWithStats(gatedPool, {
    targetOdds: 20,
    riskLevel: 'safe',
    includeLowerTier: true,
    nowIso,
  });
  for (const s of expandedRes.slips) {
    for (const l of s.legs) {
      assert.notEqual(l.passedBacktest, false, 'Even includeLowerTier must never pad passedBacktest: false');
      assert.notEqual(l.isExperimental, true, 'Even includeLowerTier must never pad isExperimental: true');
    }
  }

  // 5. Same-game basketball ML + Spread correlation penalty applied
  const bbCorr = computeCorrelationAdjustment([
    makeLeg(0, { sport: 'basketball', matchId: 'bb_1', marketCode: 'ML_HOME' }),
    makeLeg(1, { sport: 'basketball', matchId: 'bb_1', marketCode: 'SPREAD_HOME_M35' }),
  ]);
  assert.ok(bbCorr.sameGameBasketballPairs === 1, 'Must detect same-game basketball pair');
  assert.ok(bbCorr.correlationMultiplier < 0.9, `Expected correlation penalty < 0.9, got ${bbCorr.correlationMultiplier}`);

  // 6. next_3_days window matching
  const refNow = new Date('2026-06-10T12:00:00Z');
  assert.equal(matchesDayFilter('2026-06-10T18:00:00Z', 'next_3_days', refNow, 'UTC'), true);
  assert.equal(matchesDayFilter('2026-06-11T18:00:00Z', 'next_3_days', refNow, 'UTC'), true);
  assert.equal(matchesDayFilter('2026-06-12T18:00:00Z', 'next_3_days', refNow, 'UTC'), true);
  assert.equal(matchesDayFilter('2026-06-13T18:00:00Z', 'next_3_days', refNow, 'UTC'), false);

  console.log(
    `OK verify_slip_builder: auto=${topSlip.legsCount} legs @ ${topSlip.combinedOdds} (${topSlip.estimatedHitChancePct}% hit), exact9=${exactRes.slips[0].combinedOdds}, smallPoolMax=${smallRes.maxReachableOdds}`
  );
}

run();
