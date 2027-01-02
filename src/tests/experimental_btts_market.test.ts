import assert from 'node:assert/strict';
import {
  isExperimentalBttsMarket,
  isExperimentalFinderMarket,
  isDisabledForMarketFinder,
  isDisabledRecommendationMarket,
  BTTS_EXPERIMENTAL_MIN_PROBABILITY,
} from '../lib/markets';

assert.equal(isExperimentalBttsMarket('BTTS_YES'), true);
assert.equal(isExperimentalBttsMarket({ marketCode: 'btts_no' }), true);
// Goal combos are not part of the preview.
assert.equal(isExperimentalBttsMarket('COMBO_BTTS_YES_O25'), false);
assert.equal(isExperimentalBttsMarket('TOTAL_GOALS_O25'), false);
assert.equal(isExperimentalBttsMarket(null), false);

assert.equal(isExperimentalFinderMarket('HSH_1ST'), true);
assert.equal(isExperimentalFinderMarket('BTTS_YES'), true);
assert.equal(isExperimentalFinderMarket('GIBH_YES'), false);

// Highest scoring half stays blocked everywhere except the finder; BTTS is not newly disabled elsewhere.
assert.equal(isDisabledForMarketFinder({ marketCode: 'BTTS_YES' }), false);
assert.equal(isDisabledRecommendationMarket({ marketCode: 'HSH_1ST' }), true);
assert.equal(BTTS_EXPERIMENTAL_MIN_PROBABILITY, 0.6);
console.log('experimental_btts_market: ok');
