-- ====================================================================
-- CALIBRALL: New accounts start on the FREE plan. No trial, ever.
-- Migration: 20261226000000_new_users_free_no_trial.sql
--
-- Replaces public.handle_new_user() (previously 20261204000000), which
-- gave every new user tier = 'pro' with a 7 day trial_ends_at and no expiry.
-- Existing accounts are NOT touched here. Use
-- supabase/manual/20261226_reset_trial_accounts_to_free.sql (preview first).
-- ====================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    initial_name TEXT;
BEGIN
    initial_name := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'display_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
        NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), '')
    );

    INSERT INTO public.profiles (
        id,
        email,
        display_name,
        role,
        tier,
        tier_expires_at,
        trial_started_at,
        trial_ends_at,
        created_at
    )
    VALUES (
        NEW.id,
        NEW.email,
        initial_name,
        'user',
        'free',
        NULL,
        NULL,
        NULL,
        COALESCE(NEW.created_at, NOW())
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

-- Make sure the trigger exists and points at the function above.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

COMMIT;
