import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The finder must expose a 1st half total Under option and open it on its own page.
const src = readFileSync('src/components/markets/BasketballMarketsView.tsx', 'utf8');
assert.ok(src.includes("`${cat}:under`"), 'Totals get an Under option');
assert.ok(src.includes("window.history.pushState"), 'Opening an option pushes a new page');
assert.ok(src.includes("params.set('screen', 'results')"), 'Results screen is addressable by URL');
const picker = readFileSync('src/lib/basketball/picker.ts', 'utf8');
assert.ok(picker.includes('lineLadder.slice(0, 14)'), 'Full over/under ladder is kept for totals');
console.log('basketball_market_finder ok');
