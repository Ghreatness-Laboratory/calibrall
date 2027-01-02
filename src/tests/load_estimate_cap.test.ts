import assert from 'node:assert/strict';
const store: Record<string, string> = {};
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = v; },
  },
};
import { readLoadEstimateMs, recordLoadMs, MAX_ESTIMATE_MS } from '../lib/utils/loadTimeEstimate';
store['calibrall:loadMs:k'] = JSON.stringify([250000, 260000, 240000]);
assert.equal(readLoadEstimateMs('k', 8000), MAX_ESTIMATE_MS);
recordLoadMs('k', 300000);
assert.deepEqual(JSON.parse(store['calibrall:loadMs:k']), [250000, 260000, 240000]);
recordLoadMs('k', 9000);
assert.equal(JSON.parse(store['calibrall:loadMs:k']).slice(-1)[0], 9000);
assert.equal(readLoadEstimateMs('missing', 8000), 8000);
console.log('load_estimate_cap: ok');
