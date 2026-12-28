import assert from 'node:assert/strict';
import { SLIP_RISK_RULES, BOLD_LEG_CONFIG } from '../lib/tiers';
import { searchSlipsWithStats } from '../lib/slips/slipSearch';

for (const k of ['safe', 'balanced', 'bold'] as const) {
  assert.ok(Number.isFinite(SLIP_RISK_RULES[k].minCalibratedProbability), `${k} floor`);
  assert.ok(Number.isFinite(SLIP_RISK_RULES[k].maxUnder60Legs), `${k} under-60 cap`);
}
assert.ok(Number.isFinite(BOLD_LEG_CONFIG.maxAddedBoldLegs));

// Safe slips must never contain a leg below the safe floor, even when weaker legs are on offer.
const now = Date.now();
const legs: any[] = [];
for (let i = 0; i < 40; i++) {
  const p = i % 2 === 0 ? 0.8 : 0.5; // half strong, half weak
  const odds = +(1 / p * 1.05).toFixed(2);
  legs.push({
    matchId: `m${i}`, competitionId: ['PL', 'SA', 'LL', 'BL'][i % 4], competitionName: 'x',
    homeTeamId: `h${i}`, awayTeamId: `a${i}`, homeTeamName: `H${i}`, awayTeamName: `A${i}`,
    marketCode: ['MATCH_RESULT', 'GOALS_OU', 'DOUBLE_CHANCE'][i % 3], selection: 'x', label: 'x',
    decimalOdds: odds, odds, calibratedProbability: p, modelProbability: p,
    confidenceTier: 'MEDIUM', kickoffTime: new Date(now + 4 * 3600e3).toISOString(),
    oddsSourceType: 'real_bookmaker', priceSource: 'real', isTopPick: true, isRecommendedByFixtures: true,
  });
}
const r: any = searchSlipsWithStats(legs, {
  targetOdds: 4, maxLegs: 6, style: 'safe', riskLevel: 'safe', minTier: 'MEDIUM',
  nowIso: new Date(now).toISOString(), selectionScope: 'builder',
} as any);
assert.ok(r.slips.length > 0, 'expected a safe slip');
for (const s of r.slips) for (const l of s.legs) {
  assert.ok(l.calibratedProbability >= SLIP_RISK_RULES.safe.minCalibratedProbability - 1e-9, 'safe leg below floor');
}
console.log('slip_risk_floor: ok');
