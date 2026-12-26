import assert from 'node:assert/strict';
import { isLegacyTrialProfile } from '../lib/auth/legacyTrial';

const future = new Date(Date.now() + 15 * 86400_000).toISOString();
const past = new Date(Date.now() - 15 * 86400_000).toISOString();

// Leftover trial: paid tier, no paid expiry, trial_ends_at set -> must count as Free.
assert.equal(isLegacyTrialProfile({ tier: 'pro', tierExpiresAt: null, trialEndsAt: future }), true);
assert.equal(isLegacyTrialProfile({ tier: 'pro', tierExpiresAt: null, trialEndsAt: past }), true);
assert.equal(isLegacyTrialProfile({ tier: 'PRO', tierExpiresAt: undefined, trialEndsAt: future }), true);
assert.equal(isLegacyTrialProfile({ tier: 'premium', tierExpiresAt: null, trialEndsAt: future }), true);

// Real paid plans carry a paid expiry date -> never treated as a trial.
assert.equal(isLegacyTrialProfile({ tier: 'pro', tierExpiresAt: future, trialEndsAt: future }), false);
assert.equal(isLegacyTrialProfile({ tier: 'basic', tierExpiresAt: future, trialEndsAt: null }), false);
assert.equal(isLegacyTrialProfile({ tier: 'pro', tierExpiresAt: past, trialEndsAt: past }), false);

// Free users and paid users with no trial data are left alone by this rule.
assert.equal(isLegacyTrialProfile({ tier: 'free', tierExpiresAt: null, trialEndsAt: future }), false);
assert.equal(isLegacyTrialProfile({ tier: null, tierExpiresAt: null, trialEndsAt: future }), false);
assert.equal(isLegacyTrialProfile({ tier: 'pro', tierExpiresAt: null, trialEndsAt: null }), false);

console.log('legacy_trial_free: ok');
