import assert from 'node:assert/strict';
import { getSlipBuilderTierPolicy } from '../lib/tiers';
import { PLANS } from '../config/plans';

const free = getSlipBuilderTierPolicy('free');
assert.equal(free.enabled, false, 'Free has no Slip Builder');
assert.equal(free.dailyBuildLimit, 0);
const basic = getSlipBuilderTierPolicy('basic');
assert.equal(basic.enabled, false, 'Basic has no Slip Builder');
assert.equal(basic.dailyBuildLimit, 0);
assert.equal(getSlipBuilderTierPolicy('pro').enabled, true);
assert.equal(getSlipBuilderTierPolicy('premium').enabled, true);
assert.equal(getSlipBuilderTierPolicy('basic', true).enabled, true, 'Admin keeps access');
assert.ok(!PLANS.basic.features.some((f) => /slip builder/i.test(f)));
console.log('slip_builder_pro_and_above ok');
