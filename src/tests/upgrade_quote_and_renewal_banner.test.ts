import assert from 'node:assert/strict';
import { calculatePlanUpgradeQuote, getPaidRenewalBannerState, TIER_RULES } from '../lib/tiers';

const now = Date.UTC(2026, 11, 29, 12, 0, 0);
const day = 86_400_000;

// Upgrade Basic -> Pro with 15 of 30 days left: charge is Pro price minus half of Basic price.
const q = calculatePlanUpgradeQuote({
  currentTier: 'basic', targetTier: 'pro',
  tierExpiresAt: new Date(now + 15 * day).toISOString(), nowMs: now,
});
const basic = TIER_RULES.basic.monthlyPriceNgn, pro = TIER_RULES.pro.monthlyPriceNgn;
assert.equal(q.basePriceNgn, pro);
assert.equal(q.creditNgn, Math.round(basic / 2));
assert.equal(q.chargeNgn, pro - Math.round(basic / 2));
assert.equal(q.chargeKobo, q.chargeNgn * 100);
assert.equal(q.remainingWholeDays, 15);
assert.ok(Number.isFinite(Date.parse(q.newExpiryIso)));

// Banner: expired and expiring-soon show a renew button; far-future hides it.
const expired = getPaidRenewalBannerState({ tier: 'pro', storedTier: 'pro', tierExpiresAt: new Date(now - day).toISOString(), nowMs: now });
assert.equal(expired.showRenewButton, true);
assert.equal(expired.showRenewalBanner, true);
assert.ok(expired.label.length > 0);
const soon = getPaidRenewalBannerState({ tier: 'pro', storedTier: 'pro', tierExpiresAt: new Date(now + 3 * day).toISOString(), nowMs: now });
assert.equal(soon.showRenewButton, true);
const far = getPaidRenewalBannerState({ tier: 'pro', storedTier: 'pro', tierExpiresAt: new Date(now + 20 * day).toISOString(), nowMs: now });
assert.equal(far.showRenewalBanner, false);
const free = getPaidRenewalBannerState({ tier: 'free' });
assert.equal(free.showRenewalBanner, false);
const admin = getPaidRenewalBannerState({ tier: 'pro', isAdmin: true, tierExpiresAt: new Date(now - day).toISOString(), nowMs: now });
assert.equal(admin.showRenewalBanner, false);
console.log('upgrade_quote_and_renewal_banner: ok');
