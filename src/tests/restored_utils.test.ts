import assert from 'node:assert/strict';
import { repairObjectObjectText } from '../lib/utils/formatText';
import { SLIP_SCANNER_STAGE2_CONFIG } from '../lib/tiers';

// Poisoned text gets real team names back, not the home team as a generic fallback.
assert.equal(
  repairObjectObjectText('[object Object] vs [object Object]', 'Arsenal', 'Chelsea'),
  'Arsenal vs Chelsea'
);
assert.equal(
  repairObjectObjectText('Pick: [object Object] to win', { name: 'Arsenal' }, { name: 'Chelsea' }, 'away'),
  'Pick: Chelsea to win'
);
// Clean text passes through; non-string becomes empty (never a team name).
assert.equal(repairObjectObjectText('Both teams to score', 'Arsenal', 'Chelsea'), 'Both teams to score');
assert.equal(repairObjectObjectText(undefined, 'Arsenal', 'Chelsea'), '');

// Slip scanner stage 2 settings exist (the scanner reads these at runtime).
assert.equal(SLIP_SCANNER_STAGE2_CONFIG.minProbability, 0.5);
assert.equal(SLIP_SCANNER_STAGE2_CONFIG.keepMinProbability, 0.58);
assert.ok(SLIP_SCANNER_STAGE2_CONFIG.maxSwaps > 0);
console.log('restored_utils: ok');
