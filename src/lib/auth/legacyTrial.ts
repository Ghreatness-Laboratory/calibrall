/**
 * The 7-day Pro trial no longer exists. Older accounts created while it was live
 * (and any account created by the old database trigger) look like this:
 *   tier is paid (pro/premium), there is NO paid expiry date, and trial_ends_at is set.
 *
 * Real paid plans always carry tier_expires_at, because the Paystack webhook sets a
 * 30 day period. So this pattern is never a paying customer and must count as Free.
 * Admins are handled before this check and are never affected.
 */
export function isLegacyTrialProfile(profile: {
  tier?: string | null;
  tierExpiresAt?: string | null;
  trialEndsAt?: string | null;
}): boolean {
  const tier = String(profile.tier ?? 'free').trim().toLowerCase();
  if (tier === 'free' || tier === '') return false;
  return !profile.tierExpiresAt && Boolean(profile.trialEndsAt);
}
