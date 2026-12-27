-- Allow the Basic plan (NGN 500) in profiles.tier and pending_tier.
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_tier_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_tier_check CHECK (tier IN ('free', 'basic', 'pro', 'premium'));

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_pending_tier_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pending_tier_check CHECK (pending_tier IS NULL OR pending_tier IN ('basic', 'pro', 'premium'));
