import assert from 'node:assert/strict';
import {
  HSH_EXPERIMENTAL_MIN_PROBABILITY,
  isDisabledForMarketFinder,
  isDisabledRecommendationMarket,
} from '../lib/markets';
import { checkMarketGating } from '../lib/prediction/marketGating';

// Picks, headlines and slips must STILL block Highest scoring half.
for (const code of ['HSH_1ST', 'HSH_2ND', 'HSH_EQUAL']) {
  assert.equal(isDisabledRecommendationMarket({ marketCode: code }), true, `${code} must stay disabled for picks`);
  assert.equal(isDisabledForMarketFinder({ marketCode: code }), false, `${code} must be visible on Markets`);
}
assert.equal(isDisabledRecommendationMarket({ optionType: 'highest_scoring_half' }), true);

// Other disabled markets stay disabled on Markets too.
assert.equal(
  isDisabledForMarketFinder({ marketCode: 'CARDS_UNDER', selection: 'Under 4.5 cards', marketName: 'Cards (Under)' }),
  true
);
// Normal markets unaffected.
assert.equal(isDisabledForMarketFinder({ marketCode: 'O25' }), false);

// Gating: experimental only, never a top pick.
const g = checkMarketGating('highest_scoring_half', 'PL');
assert.equal(g.tierMode, 'SPECULATIVE_ONLY');
assert.equal(g.cannotBeTopPick, true);

assert.equal(HSH_EXPERIMENTAL_MIN_PROBABILITY, 0.7);
console.log('hsh_experimental_containment: ok');

// Market Finder catalogue must list the Highest scoring half pills.
import { getMarketFinderCatalog } from '../lib/markets/marketFinderCatalog';
{
  const codes = getMarketFinderCatalog().flatMap((f) => f.variants.map((v) => v.marketCode));
  for (const c of ['HSH_1ST', 'HSH_2ND', 'HSH_EQUAL']) assert.ok(codes.includes(c), `${c} must be in the finder catalogue`);
  console.log('hsh finder catalogue: ok');
}
