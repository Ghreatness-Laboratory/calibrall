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
