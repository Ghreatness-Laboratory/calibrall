import assert from 'node:assert/strict';
import { searchSlipsWithStats } from '../lib/slips/slipSearch';
import { medianMs, countdownLabel } from '../lib/utils/loadTimeEstimate';

// Big slate (70 legs, 14 leagues) so 500 / 1000 / 2000 are reachable.
const comps = Array.from({ length: 14 }, (_, i) => `C${i}`);
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const now = Date.now();
const legs: any[] = [];
for (let i = 0; i < 70; i++) {
  const p = 0.5 + rnd() * 0.3;
  const odds = Math.max(1.2, +((1 / p) * (1.03 + rnd() * 0.08)).toFixed(2));
  legs.push({
    matchId: `m${i}`, competitionId: comps[i % 14], competitionName: comps[i % 14],
    homeTeamId: `h${i}`, awayTeamId: `a${i}`, homeTeamName: `H${i}`, awayTeamName: `A${i}`,
    marketCode: ['MATCH_RESULT', 'GOALS_OU', 'DOUBLE_CHANCE'][i % 3], selection: 'x', label: 'x',
    decimalOdds: odds, odds, calibratedProbability: p, modelProbability: p,
    confidenceTier: p > 0.7 ? 'HIGH' : 'MEDIUM', kickoffTime: new Date(now + 4 * 3600e3).toISOString(),
    oddsSourceType: 'real_bookmaker', priceSource: 'real', isTopPick: true,
  });
}
for (const target of [500, 1000, 2000]) {
  const t0 = Date.now();
  const r: any = searchSlipsWithStats(legs, {
    targetOdds: target, riskLevel: 'bold', style: 'bold', minTier: 'MEDIUM',
    nowIso: new Date(now).toISOString(), selectionScope: 'builder', timeBudgetMs: 3500,
  } as any);
  const best = r.slips?.[0];
  console.log(target, best ? `${best.combinedOdds} odds, ${best.legs.length} legs` : 'none', r.cannotReachTarget ? '(cannot reach)' : '', `${Date.now() - t0}ms`);
  assert.ok(best, `target ${target}: expected a slip`);
  assert.ok(Math.abs(best.combinedOdds / target - 1) <= 0.15, `target ${target}: got ${best.combinedOdds}`);
}
// Honest empty case: 4 games cannot make 500.
const few: any = searchSlipsWithStats(legs.slice(0, 4), { targetOdds: 500, riskLevel: 'bold', style: 'bold', minTier: 'MEDIUM', nowIso: new Date(now).toISOString(), selectionScope: 'builder' } as any);
assert.ok(few.cannotReachTarget, 'few games must be reported as unreachable');
assert.match(few.maxReachableMessage, /Not enough games/);

// When the target is out of reach, the closest slip must be near the maximum reachable, not far below it.
const lowLegs = legs.slice(0, 13).map((l: any, i: number) => ({ ...l, decimalOdds: 1.15 + (i % 3) * 0.05, odds: 1.15 + (i % 3) * 0.05, calibratedProbability: 0.8, modelProbability: 0.8, confidenceTier: 'HIGH' }));
const small: any = searchSlipsWithStats(lowLegs, { targetOdds: 10, riskLevel: 'safe', style: 'safe', minTier: 'MEDIUM', nowIso: new Date(now).toISOString(), selectionScope: 'builder' } as any);
assert.ok(small.cannotReachTarget, 'slate must be unreachable');
assert.ok(small.slips[0], 'expected a closest slip');
assert.ok(small.slips[0].combinedOdds >= small.maxReachableOdds * 0.8, `closest ${small.slips[0].combinedOdds} too far below max ${small.maxReachableOdds}`);
console.log('closest vs max:', small.slips[0].combinedOdds, small.maxReachableOdds);

assert.equal(medianMs([], 9000), 9000);
assert.equal(medianMs([4000, 8000, 6000], 9000), 6000);
assert.equal(countdownLabel(2000, 9000), 'About 7s left');
assert.match(countdownLabel(12000, 9000), /longer than usual/);
console.log('slip_big_targets: ok');
