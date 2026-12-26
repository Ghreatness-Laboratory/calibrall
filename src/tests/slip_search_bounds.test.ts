import assert from 'node:assert/strict';
import { SLIP_BUILDER_GLOBAL_BOUNDS } from '../lib/tiers';
import { searchSlipsWithStats } from '../lib/slips/slipSearch';

// Every setting the Slip builder engine reads must exist and be a finite number.
// A missing one turns the target band into NaN and no slip can ever match.
for (const key of [
  'minLegs', 'maxLegs', 'defaultAutoMaxLegs', 'minTargetOdds', 'maxTargetOdds',
  'minLegOdds', 'ultraShortOddsThreshold', 'minCalibratedProbability',
  'maxPriceAgeMinutes', 'maxSameLeagueLegs', 'targetToleranceRatio',
] as const) {
  const v = (SLIP_BUILDER_GLOBAL_BOUNDS as Record<string, unknown>)[key];
  assert.ok(typeof v === 'number' && Number.isFinite(v), `SLIP_BUILDER_GLOBAL_BOUNDS.${key} must be a finite number`);
}

// Synthetic day: 58 legs across 8 leagues, 62-87% probability, realistic prices.
const comps = ['PL', 'CH', 'SA', 'LL', 'BL', 'L1', 'ELC', 'DED'];
const markets = ['MATCH_RESULT', 'GOALS_OU', 'DOUBLE_CHANCE'];
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const now = Date.now();
const legs: any[] = [];
for (let i = 0; i < 58; i++) {
  const p = 0.62 + rnd() * 0.25;
  const odds = Math.max(1.12, +((1 / p) * (1.02 + rnd() * 0.1)).toFixed(2));
  legs.push({
    matchId: `m${i}`, competitionId: comps[i % comps.length], competitionName: comps[i % comps.length],
    homeTeamId: `h${i}`, awayTeamId: `a${i}`, homeTeamName: `H${i}`, awayTeamName: `A${i}`,
    marketCode: markets[i % 3], selection: 'x', label: 'x',
    decimalOdds: odds, odds, calibratedProbability: p, modelProbability: p,
    confidenceTier: p > 0.75 ? 'HIGH' : 'MEDIUM', kickoffTime: new Date(now + 4 * 3600e3).toISOString(),
    oddsSourceType: 'real_bookmaker', priceSource: 'real', isTopPick: true,
  });
}

for (const risk of ['safe', 'balanced', 'bold'] as const) {
  for (const target of [2, 4.34, 8, 20]) {
    const r: any = searchSlipsWithStats(legs, {
      targetOdds: target, maxLegs: 8, style: risk, riskLevel: risk, minTier: 'MEDIUM',
      nowIso: new Date(now).toISOString(), selectionScope: 'builder',
    } as any);
    const best = r.slips?.[0];
    assert.ok(best, `${risk} @ ${target}: expected a slip`);
    const tol = SLIP_BUILDER_GLOBAL_BOUNDS.targetToleranceRatio;
    if (risk !== 'safe' || target <= 8) {
      assert.ok(
        best.combinedOdds >= target * (1 - tol) - 0.01 && best.combinedOdds <= target * (1 + tol) + 0.01,
        `${risk} @ ${target}: best slip odds ${best.combinedOdds} should be within ${tol * 100}% of target`
      );
    }
    if (target >= 4) assert.ok(best.legs.length >= 2, `${risk} @ ${target}: expected a multi-leg slip`);
  }
}
console.log('slip_search_bounds: ok');
