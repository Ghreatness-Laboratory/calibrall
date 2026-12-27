-- ====================================================================
-- CALIBRALL: move leftover TRIAL accounts back to FREE (run by hand).
-- WARNING: an account you upgraded BY HAND (admin panel, no Paystack payment row) before
-- 27 Dec 2026 can look like a trial here. Read the PREVIEW list carefully and remove
-- any such person (or give them Pro again in the admin panel after running this).
-- Run the sections ONE AT A TIME in the Supabase SQL editor, in order:
--   1) PREVIEW   (read only)  -> check the lists
--   2) BACKUP    (creates a copy of the rows that will change)
--   3) UPDATE    (the only step that changes data)
--   4) ROLLBACK  (only if something looks wrong)
--
-- A TRIAL account = not admin, paid tier (pro/premium), NO paid expiry date
-- (tier_expires_at IS NULL), trial_ends_at is set, and no successful or manual
-- payment on record. Paying customers and admins are never touched.
-- ====================================================================


-- ============================ 1) PREVIEW ============================
-- Every non-free, non-admin account with a verdict.
SELECT
  p.id,
  p.email,
  p.tier,
  p.tier_expires_at,
  p.trial_ends_at,
  EXISTS (
    SELECT 1 FROM public.paystack_payments pp
    WHERE (pp.user_id = p.id OR (p.email IS NOT NULL AND pp.email IS NOT NULL
           AND LOWER(TRIM(pp.email)) = LOWER(TRIM(p.email))))
      AND (LOWER(COALESCE(pp.status, '')) IN ('success', 'manual_grant')
           OR COALESCE(pp.is_manual_grant, FALSE) = TRUE)
  ) AS has_payment,
  CASE
    WHEN p.tier_expires_at IS NOT NULL AND p.tier_expires_at > NOW() THEN 'KEEP (paid, active)'
    WHEN p.tier_expires_at IS NOT NULL                              THEN 'KEEP (paid, expired: app already shows Free)'
    WHEN p.trial_ends_at IS NOT NULL                                THEN 'DOWNGRADE (trial)'
    ELSE 'REVIEW (paid tier, no expiry, no trial: check by hand)'
  END AS verdict
FROM public.profiles p
WHERE LOWER(COALESCE(p.role, 'user')) <> 'admin'
  AND LOWER(COALESCE(p.tier, 'free')) <> 'free'
ORDER BY verdict, p.created_at DESC;

-- Counts per verdict
-- (run separately if you want a summary)
-- SELECT verdict, COUNT(*) FROM ( ...the query above... ) t GROUP BY verdict;


-- ============================ 2) BACKUP =============================
-- Copy of exactly the rows step 3 will change.
CREATE TABLE IF NOT EXISTS public.profiles_trial_reset_backup_20261226 AS
SELECT p.*
FROM public.profiles p
WHERE LOWER(COALESCE(p.role, 'user')) <> 'admin'
  AND LOWER(COALESCE(p.tier, 'free')) <> 'free'
  AND p.tier_expires_at IS NULL
  AND p.trial_ends_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.paystack_payments pp
    WHERE (pp.user_id = p.id OR (p.email IS NOT NULL AND pp.email IS NOT NULL
           AND LOWER(TRIM(pp.email)) = LOWER(TRIM(p.email))))
      AND (LOWER(COALESCE(pp.status, '')) IN ('success', 'manual_grant')
           OR COALESCE(pp.is_manual_grant, FALSE) = TRUE)
  );

SELECT COUNT(*) AS rows_backed_up FROM public.profiles_trial_reset_backup_20261226;


-- ============================ 3) UPDATE =============================
-- Only the backed-up rows are changed.
BEGIN;

SELECT COUNT(*) AS trial_accounts_before
FROM public.profiles
WHERE id IN (SELECT id FROM public.profiles_trial_reset_backup_20261226)
  AND LOWER(tier) <> 'free';

UPDATE public.profiles p
SET tier = 'free',
    trial_started_at = NULL,
    trial_ends_at = NULL,
    pending_tier = NULL,
    pending_tier_effective_at = NULL
WHERE p.id IN (SELECT id FROM public.profiles_trial_reset_backup_20261226);

SELECT COUNT(*) AS still_not_free_after
FROM public.profiles
WHERE id IN (SELECT id FROM public.profiles_trial_reset_backup_20261226)
  AND LOWER(tier) <> 'free';   -- should be 0

COMMIT;


-- ============================ 4) ROLLBACK ===========================
-- Only if something looks wrong. Puts the plan fields back as they were.
-- UPDATE public.profiles p
-- SET tier = b.tier,
--     trial_started_at = b.trial_started_at,
--     trial_ends_at = b.trial_ends_at,
--     pending_tier = b.pending_tier,
--     pending_tier_effective_at = b.pending_tier_effective_at
-- FROM public.profiles_trial_reset_backup_20261226 b
-- WHERE p.id = b.id;
