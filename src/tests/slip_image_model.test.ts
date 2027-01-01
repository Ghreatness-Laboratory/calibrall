import assert from 'node:assert/strict';
import { buildSlipImageModel, slipImageFileName, wrapText } from '../lib/slips/slipImageModel';

const slip: any = {
  slipId: 's', style: 'balanced', riskLevel: 'balanced', rank: 2, combinedOdds: 4.02, estimatedHitChancePct: 27.44,
  hitChanceRangePct: [23.1, 31.8], locksAtText: 'Slip locks at 2 Jan 12:30 UTC', honestNotice: '',
  legs: [
    { matchLabel: 'A vs B', selection: 'Over 1.5 goals', decimalOdds: 1.4, calibratedProbability: 0.712, oddsSourceType: 'model_fair' },
    { matchLabel: 'C vs D', selection: 'C or draw [object Object]', decimalOdds: 1.3, calibratedProbability: 0.8, oddsSourceType: 'real_bookmaker', bookmakerName: 'Bet365', priceAgeLabel: '5m ago' },
  ],
};
const m = buildSlipImageModel(slip);
assert.equal(m.title, 'Slip 2');
assert.equal(m.riskLabel, 'Balanced');
assert.equal(m.legsLabel, '2 legs');
assert.equal(m.totalOdds, '4.02');
assert.equal(m.hitChance, '27.4%');
assert.equal(m.hitRange, '23.1% to 31.8%');
assert.equal(m.legs[0].priceLabel, 'Fair odds (no live price)');
assert.equal(m.legs[0].isFairOdds, true);
assert.equal(m.legs[1].priceLabel, 'Bet365 · 5m ago');
assert.equal(m.legs[1].selection, 'C or draw');
assert.equal(m.legs[0].probability, '71.2%');
// Wording rules: no certainty claims.
const all = JSON.stringify(m).toLowerCase();
for (const banned of ['guarantee', 'perfect', 'value bet', 'edge']) assert.ok(!all.includes(banned), banned);
// Wrapping and file name.
const lines = wrapText('Leyton Orient FC vs Oxford United FC', 200, (s) => s.length * 10);
assert.ok(lines.length >= 2 && lines.every((l) => l.length * 10 <= 200 || !l.includes(' ')));
assert.equal(slipImageFileName(m, new Date('2027-01-01T10:00:00Z')), 'calibrall-slip-4_02-odds-2027-01-01.png');
console.log('slip_image_model ok');
