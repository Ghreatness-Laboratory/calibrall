import assert from 'node:assert/strict';
import { diversifySlips } from '../lib/slips/slipVariety';

const mk = (id: string, pct: number) => ({ id, estimatedHitChancePct: pct });
const slips = [mk('a', 60), mk('b', 59.5), mk('c', 58.5), mk('weak', 50)];

// Never promotes a clearly weaker slip.
for (let u = 0; u < 200; u++) {
  const out = diversifySlips(slips, { seed: `user${u}:2026-12-30` });
  assert.notEqual(out[0].id, 'weak');
  assert.equal(out.length, slips.length);
}
// Different users get different first slips.
const firsts = new Set<string>();
for (let u = 0; u < 200; u++) firsts.add(diversifySlips(slips, { seed: `user${u}:d` })[0].id);
assert.ok(firsts.size >= 2, 'users should be spread across near-equal slips');
// Stable for the same user and rebuild count; rotates on rebuild.
const a1 = diversifySlips(slips, { seed: 'u:d', rotation: 0 })[0].id;
assert.equal(diversifySlips(slips, { seed: 'u:d', rotation: 0 })[0].id, a1);
const rotated = new Set([0, 1, 2].map((r) => diversifySlips(slips, { seed: 'u:d', rotation: r })[0].id));
assert.equal(rotated.size, 3, 'rebuilds cycle through the near-equal slips');
// A single or clearly-best slip is left alone.
assert.deepEqual(diversifySlips([mk('x', 70), mk('y', 40)], { seed: 's' }).map((s) => s.id), ['x', 'y']);
console.log('slip_variety ok');
