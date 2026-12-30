import assert from 'node:assert/strict';
import { formatSlipForBookmaker, BOOKMAKER_TARGETS } from '../lib/slips/bookmakerHandoff';

const txt = formatSlipForBookmaker(
  {
    combinedOdds: 2.1,
    legs: [
      { matchLabel: 'A vs B', marketName: 'Over 1.5 goals', selection: 'Over 1.5', decimalOdds: 1.4 },
      { matchLabel: 'C vs D', selection: 'Home win', decimalOdds: 1.5 },
    ],
  },
  'SportyBet'
);
assert.ok(txt.startsWith('Calibrall slip for SportyBet'));
assert.ok(txt.includes('1. A vs B | Over 1.5 goals: Over 1.5 @1.40'));
assert.ok(txt.includes('2. C vs D | Home win @1.50'));
assert.ok(/not live bookmaker prices/.test(txt));
assert.ok(!/code:/i.test(txt), 'must never present a fake booking code');
assert.ok(BOOKMAKER_TARGETS.length >= 4);
console.log('bookmaker_handoff ok');
