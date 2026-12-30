import assert from 'node:assert/strict';
import { getSlipBuilderTierPolicy, getSlipScannerTierPolicy } from '../lib/tiers';

// Admin: no restrictions on the Slip builder or scanner, whatever tier is stored.
for (const tier of ['free', 'basic', 'pro', 'premium', undefined, null, 'garbage']) {
  const p = getSlipBuilderTierPolicy(tier as any, true);
  assert.equal(p.enabled, true, `admin must be enabled (tier=${String(tier)})`);
  assert.equal(p.isAdmin, true);
  assert.ok(p.dailyBuildLimit > 0);
  assert.deepEqual([...p.allowedStyles].sort(), ['balanced', 'bold', 'safe']);
  assert.equal(getSlipScannerTierPolicy(tier as any, true).enabled, true);
}

// Free and Basic: locked. Pro and Premium: enabled.
for (const tier of ['free', 'basic']) {
  assert.equal(getSlipBuilderTierPolicy(tier, false).enabled, false, `${tier} must be locked`);
}
for (const tier of ['pro', 'premium']) {
  const p = getSlipBuilderTierPolicy(tier, false);
  assert.equal(p.enabled, true, `${tier} must be enabled`);
  assert.ok(p.dailyBuildLimit > 0);
}

console.log('slip_builder_access: ok');
