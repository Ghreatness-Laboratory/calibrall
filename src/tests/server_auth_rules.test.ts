import assert from 'node:assert/strict';
import { getEntitlements, normalizeTier, type ServerProfileRecord } from '../lib/supabase/serverAuth';

const base: ServerProfileRecord = {
  id: 'u1', email: 'a@b.c', displayName: null, role: 'user', tier: 'pro', storedTier: 'pro',
  tierExpiresAt: null, createdAt: new Date().toISOString(),
} as ServerProfileRecord;
const now = new Date('2026-12-28T12:00:00Z');

// Paid, no expiry (manual grant) stays paid.
assert.equal(getEntitlements(base, { now }).entitlements.status, 'paid');
// Paid with future expiry stays paid.
assert.equal(getEntitlements({ ...base, tierExpiresAt: '2027-01-30T00:00:00Z' }, { now }).effectiveTier, 'pro');
// Expired paid user becomes Free but keeps access (not locked out).
const exp = getEntitlements({ ...base, tierExpiresAt: '2026-12-01T00:00:00Z' }, { now });
assert.equal(exp.effectiveTier, 'free');
assert.equal(exp.entitlements.status, 'expired');
assert.equal(exp.entitlements.hasModelAccess, true);
// Suspended loses access; admin always allowed.
assert.equal(getEntitlements({ ...base, suspended: true }, { now }).entitlements.hasModelAccess, false);
assert.equal(getEntitlements({ ...base, role: 'admin' }, { now }).isAdmin, true);
assert.equal(normalizeTier('BASIC'), 'basic');
console.log('server_auth_rules: ok');

// Scheduled downgrades: callers pass a millisecond timestamp or a Date, admins are exempt,
// and a pending tier falls due when the paid period ends if no explicit date is set.
import { evaluateDuePendingTierTransition } from '../lib/supabase/serverAuth';
{
  const nowMs = Date.parse('2026-12-29T12:00:00Z');
  const past = '2026-12-28T00:00:00Z', future = '2027-01-10T00:00:00Z';
  assert.equal(evaluateDuePendingTierTransition({ role: 'user', tier: 'premium', pendingTier: 'pro', pendingTierEffectiveAt: past }, nowMs).due, true);
  assert.equal(evaluateDuePendingTierTransition({ role: 'user', tier: 'premium', pendingTier: 'pro', pendingTierEffectiveAt: past }, new Date(nowMs)).nextTier, 'pro');
  assert.equal(evaluateDuePendingTierTransition({ role: 'user', tier: 'premium', pendingTier: 'pro', tierExpiresAt: past }, nowMs).due, true);
  assert.equal(evaluateDuePendingTierTransition({ role: 'user', tier: 'premium', pendingTier: 'pro', tierExpiresAt: future }, nowMs).due, false);
  assert.equal(evaluateDuePendingTierTransition({ role: 'admin', tier: 'premium', pendingTier: 'pro', pendingTierEffectiveAt: past }, nowMs).due, false);
  console.log('pending tier transition: ok');
}
