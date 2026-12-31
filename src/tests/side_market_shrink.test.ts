import assert from 'node:assert/strict';
import { applySideMarketShrink } from '../lib/prediction/sideMarketShrink';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
near(applySideMarketShrink('AH_HOME_P0_25', 0.75), 0.5 + 0.25 * 0.85);
near(applySideMarketShrink('CORNERS_1X2_AWAY', 0.77), 0.5 + 0.27 * 0.8);
// Other markets are untouched.
near(applySideMarketShrink('TOTAL_GOALS_O25', 0.8), 0.8);
near(applySideMarketShrink('CORNERS_O95', 0.75), 0.75);
near(applySideMarketShrink('CORNERS_1X2_DRAW', 0.4), 0.4);
// Never raises a probability above 50%, never crosses it.
assert.ok(applySideMarketShrink('AH_AWAY_M0_5', 0.9) < 0.9);
assert.ok(applySideMarketShrink('AH_AWAY_M0_5', 0.9) > 0.5);
// A 75% handicap pick now sits below the 70% gate only if it was marginal.
assert.ok(applySideMarketShrink('AH_HOME_P0_25', 0.72) >= 0.7 === false);
assert.ok(applySideMarketShrink('AH_HOME_P0_25', 0.8) >= 0.7);
console.log('side_market_shrink OK');
