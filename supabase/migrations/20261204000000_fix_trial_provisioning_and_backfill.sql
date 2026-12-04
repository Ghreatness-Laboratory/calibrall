-- ====================================================================
-- CALIBRALL: Single-Point Server-Side Pro Trial Provisioning,
--            Same-Email Idempotency (trial_claims), Existing-User Backfill,
--            and Admin Status RPC Updates
-- Migration: 20261204000000_fix_trial_provisioning_and_backfill.sql
-- ====================================================================

BEGIN;

-- 1. TRIAL CLAIMS TABLE (prevents repeat trials on the same email, even after account deletion)
CREATE TABLE IF NOT EXISTS public.trial_claims (
    email_normalized TEXT PRIMARY KEY,
    first_user_id UUID NULL,
    trial_started_at TIMESTAMPTZ NOT NULL,
    trial_ends_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.trial_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_claims FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.trial_claims TO service_role;

-- Seed existing non-null trial claims idempotently
INSERT INTO public.trial_claims (
    email_normalized,
    first_user_id,
    trial_started_at,
    trial_ends_at,
    created_at
)
SELECT
    LOWER(TRIM(p.email)),
    p.id,
    COALESCE(p.trial_started_at, p.created_at, NOW()),
    p.trial_ends_at,
    COALESCE(p.created_at, NOW())
FROM public.profiles p
WHERE p.email IS NOT NULL
  AND TRIM(p.email) <> ''
  AND p.trial_ends_at IS NOT NULL
ON CONFLICT (email_normalized) DO NOTHING;

-- 2. CONSOLIDATE TRIAL PROVISIONING INTO ONE TRIGGER ON FIRST PROFILE CREATION
DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
DROP FUNCTION IF EXISTS public.handle_user_email_confirmed();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    initial_name TEXT;
    norm_email TEXT;
    claim_rec RECORD;
    assigned_tier TEXT;
    start_ts TIMESTAMPTZ;
    end_ts TIMESTAMPTZ;
BEGIN
    initial_name := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'display_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
        NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), '')
    );

    norm_email := LOWER(TRIM(COALESCE(NEW.email, '')));
    start_ts := COALESCE(NEW.created_at, NOW());
    end_ts := start_ts + INTERVAL '7 days';
    assigned_tier := 'pro';

    IF norm_email <> '' THEN
        INSERT INTO public.trial_claims (
            email_normalized,
            first_user_id,
            trial_started_at,
            trial_ends_at,
            created_at
        )
        VALUES (
            norm_email,
            NEW.id,
            start_ts,
            end_ts,
            NOW()
        )
        ON CONFLICT (email_normalized) DO NOTHING;

        SELECT tc.trial_started_at, tc.trial_ends_at
        INTO claim_rec
        FROM public.trial_claims tc
        WHERE tc.email_normalized = norm_email
        LIMIT 1;

        IF FOUND AND claim_rec.trial_ends_at IS NOT NULL THEN
            start_ts := COALESCE(claim_rec.trial_started_at, start_ts);
            end_ts := claim_rec.trial_ends_at;
            IF end_ts > NOW() THEN
                assigned_tier := 'pro';
            ELSE
                assigned_tier := 'free';
            END IF;
        END IF;
    END IF;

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
        assigned_tier,
        NULL,
        start_ts,
        end_ts,
        COALESCE(NEW.created_at, NOW())
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

-- 3. IDEMPOTENT EXISTING-USER BACKFILL (7-day Pro trial for unpaid non-admins with NULL trial_ends_at)
DO $$
DECLARE
    backfilled_ids UUID[];
    updated_count INTEGER := 0;
BEGIN
    WITH eligible AS (
        SELECT p.id
        FROM public.profiles p
        WHERE LOWER(COALESCE(p.role, 'user')) <> 'admin'
          AND p.trial_ends_at IS NULL
          AND p.tier_expires_at IS NULL
          AND LOWER(COALESCE(p.tier, 'free')) = 'free'
          AND NOT EXISTS (
              SELECT 1
              FROM public.paystack_payments pp
              WHERE (
                  pp.user_id = p.id
                  OR (
                      p.email IS NOT NULL
                      AND pp.email IS NOT NULL
                      AND LOWER(TRIM(pp.email)) = LOWER(TRIM(p.email))
                  )
              )
              AND (
                  LOWER(COALESCE(pp.status, '')) IN ('success', 'manual_grant')
                  OR COALESCE(pp.is_manual_grant, FALSE) = TRUE
              )
          )
    ),
    updated AS (
        UPDATE public.profiles p
        SET
            tier = 'pro',
            trial_started_at = COALESCE(p.trial_started_at, NOW()),
            trial_ends_at = NOW() + INTERVAL '7 days'
        FROM eligible e
        WHERE p.id = e.id
        RETURNING p.id, p.email, p.trial_started_at, p.trial_ends_at
    ),
    recorded_claims AS (
        INSERT INTO public.trial_claims (
            email_normalized,
            first_user_id,
            trial_started_at,
            trial_ends_at,
            created_at
        )
        SELECT
            LOWER(TRIM(u.email)),
            u.id,
            u.trial_started_at,
            u.trial_ends_at,
            NOW()
        FROM updated u
        WHERE u.email IS NOT NULL
          AND TRIM(u.email) <> ''
        ON CONFLICT (email_normalized) DO NOTHING
    )
    SELECT ARRAY_AGG(u.id), COUNT(*)::INTEGER
    INTO backfilled_ids, updated_count
    FROM updated u;

    IF COALESCE(updated_count, 0) > 0 THEN
        INSERT INTO public.admin_audit_log (
            id,
            admin_id,
            admin_email,
            target_user_id,
            action,
            entity_type,
            entity_id,
            before_state,
            after_state,
            note,
            created_at
        )
        VALUES (
            gen_random_uuid(),
            NULL,
            'system@calibrall.migration',
            NULL,
            'BULK_TRIAL_BACKFILL',
            'system',
            '20261204000000_fix_trial_provisioning_and_backfill',
            jsonb_build_object(
                'condition', 'role <> admin AND trial_ends_at IS NULL AND tier = free AND tier_expires_at IS NULL AND never_paid'
            ),
            jsonb_build_object(
                'updated_count', updated_count,
                'trial_tier', 'pro',
                'trial_days', 7,
                'user_ids', to_jsonb(backfilled_ids)
            ),
            format(
                'Granted 7-day Pro trial to %s existing unpaid non-admin user(s) with NULL trial_ends_at.',
                updated_count
            ),
            NOW()
        );
    END IF;
END $$;

-- 4. UPDATE ADMIN USER RPCs TO DISTINGUISH PRO TRIALS, PAID PLANS, EXPIRED, AND NO_TRIAL
CREATE OR REPLACE FUNCTION public.get_admin_users_page(
    p_search TEXT DEFAULT '',
    p_tier TEXT DEFAULT 'all',
    p_role TEXT DEFAULT 'all',
    p_status TEXT DEFAULT 'all',
    p_limit INTEGER DEFAULT 25,
    p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    jwt_role TEXT := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
    safe_limit INTEGER := GREATEST(1, LEAST(100, COALESCE(p_limit, 25)));
    safe_offset INTEGER := GREATEST(0, COALESCE(p_offset, 0));
    search_pat TEXT := '%' || LOWER(TRIM(COALESCE(p_search, ''))) || '%';
    total_count INTEGER := 0;
    user_rows JSONB := '[]'::JSONB;
BEGIN
    IF NOT (
        current_user IN ('postgres', 'supabase_admin', 'service_role')
        OR jwt_role = 'service_role'
        OR public.is_current_user_admin()
    ) THEN
        RAISE EXCEPTION 'Forbidden: Admin access required';
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO total_count
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    WHERE (
        TRIM(COALESCE(p_search, '')) = ''
        OR LOWER(COALESCE(p.email, u.email, '')) LIKE search_pat
        OR LOWER(COALESCE(p.display_name, '')) LIKE search_pat
        OR p.id::TEXT ILIKE search_pat
    )
    AND (LOWER(COALESCE(p_tier, 'all')) = 'all' OR p.tier = LOWER(p_tier))
    AND (LOWER(COALESCE(p_role, 'all')) = 'all' OR p.role = LOWER(p_role))
    AND (
        LOWER(COALESCE(p_status, 'all')) = 'all'
        OR (LOWER(p_status) = 'suspended' AND COALESCE(p.suspended, false) = true)
        OR (LOWER(p_status) = 'active' AND COALESCE(p.suspended, false) = false)
        OR (
            LOWER(p_status) = 'paid'
            AND p.role = 'user'
            AND p.tier IN ('pro', 'premium')
            AND COALESCE(p.suspended, false) = false
            AND (
                (p.tier_expires_at IS NOT NULL AND p.tier_expires_at > NOW())
                OR (p.tier_expires_at IS NULL AND p.trial_ends_at IS NULL)
            )
        )
        OR (
            LOWER(p_status) = 'trial'
            AND p.role = 'user'
            AND COALESCE(p.suspended, false) = false
            AND p.tier_expires_at IS NULL
            AND p.trial_ends_at IS NOT NULL
            AND p.trial_ends_at > NOW()
        )
        OR (
            LOWER(p_status) = 'no_trial'
            AND p.role = 'user'
            AND p.tier = 'free'
            AND p.tier_expires_at IS NULL
            AND p.trial_ends_at IS NULL
            AND COALESCE(p.suspended, false) = false
        )
        OR (
            LOWER(p_status) = 'expired'
            AND p.role = 'user'
            AND COALESCE(p.suspended, false) = false
            AND (
                (p.tier_expires_at IS NOT NULL AND (p.tier NOT IN ('pro', 'premium') OR p.tier_expires_at <= NOW()))
                OR (p.tier_expires_at IS NULL AND p.trial_ends_at IS NOT NULL AND p.trial_ends_at <= NOW())
            )
        )
        OR (
            LOWER(p_status) = 'expiring'
            AND p.role = 'user'
            AND p.tier IN ('pro', 'premium')
            AND COALESCE(p.suspended, false) = false
            AND p.tier_expires_at IS NOT NULL
            AND p.tier_expires_at > NOW()
            AND p.tier_expires_at <= NOW() + INTERVAL '7 days'
        )
        OR (
            LOWER(p_status) = 'trial_ending_3d'
            AND p.role = 'user'
            AND COALESCE(p.suspended, false) = false
            AND p.tier_expires_at IS NULL
            AND p.trial_ends_at IS NOT NULL
            AND p.trial_ends_at > NOW()
            AND p.trial_ends_at <= NOW() + INTERVAL '3 days'
        )
    );

    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::JSONB)
    INTO user_rows
    FROM (
        SELECT
            p.id,
            COALESCE(p.email, u.email) AS email,
            p.display_name AS "displayName",
            p.role,
            p.tier,
            p.tier_expires_at AS "tierExpiresAt",
            p.pending_tier AS "pendingTier",
            p.pending_tier_effective_at AS "pendingTierEffectiveAt",
            COALESCE(p.cancel_at_period_end, false) AS "cancelAtPeriodEnd",
            p.trial_started_at AS "trialStartedAt",
            p.trial_ends_at AS "trialEndsAt",
            COALESCE(p.suspended, false) AS suspended,
            p.suspended_at AS "suspendedAt",
            p.suspended_reason AS "suspendedReason",
            p.created_at AS "createdAt",
            u.last_sign_in_at AS "lastSignInAt",
            u.email_confirmed_at AS "emailConfirmedAt"
        FROM public.profiles p
        LEFT JOIN auth.users u ON u.id = p.id
        WHERE (
            TRIM(COALESCE(p_search, '')) = ''
            OR LOWER(COALESCE(p.email, u.email, '')) LIKE search_pat
            OR LOWER(COALESCE(p.display_name, '')) LIKE search_pat
            OR p.id::TEXT ILIKE search_pat
        )
        AND (LOWER(COALESCE(p_tier, 'all')) = 'all' OR p.tier = LOWER(p_tier))
        AND (LOWER(COALESCE(p_role, 'all')) = 'all' OR p.role = LOWER(p_role))
        AND (
            LOWER(COALESCE(p_status, 'all')) = 'all'
            OR (LOWER(p_status) = 'suspended' AND COALESCE(p.suspended, false) = true)
            OR (LOWER(p_status) = 'active' AND COALESCE(p.suspended, false) = false)
            OR (
                LOWER(p_status) = 'paid'
                AND p.role = 'user'
                AND p.tier IN ('pro', 'premium')
                AND COALESCE(p.suspended, false) = false
                AND (
                    (p.tier_expires_at IS NOT NULL AND p.tier_expires_at > NOW())
                    OR (p.tier_expires_at IS NULL AND p.trial_ends_at IS NULL)
                )
            )
            OR (
                LOWER(p_status) = 'trial'
                AND p.role = 'user'
                AND COALESCE(p.suspended, false) = false
                AND p.tier_expires_at IS NULL
                AND p.trial_ends_at IS NOT NULL
                AND p.trial_ends_at > NOW()
            )
            OR (
                LOWER(p_status) = 'no_trial'
                AND p.role = 'user'
                AND p.tier = 'free'
                AND p.tier_expires_at IS NULL
                AND p.trial_ends_at IS NULL
                AND COALESCE(p.suspended, false) = false
            )
            OR (
                LOWER(p_status) = 'expired'
                AND p.role = 'user'
                AND COALESCE(p.suspended, false) = false
                AND (
                    (p.tier_expires_at IS NOT NULL AND (p.tier NOT IN ('pro', 'premium') OR p.tier_expires_at <= NOW()))
                    OR (p.tier_expires_at IS NULL AND p.trial_ends_at IS NOT NULL AND p.trial_ends_at <= NOW())
                )
            )
            OR (
                LOWER(p_status) = 'expiring'
                AND p.role = 'user'
                AND p.tier IN ('pro', 'premium')
                AND COALESCE(p.suspended, false) = false
                AND p.tier_expires_at IS NOT NULL
                AND p.tier_expires_at > NOW()
                AND p.tier_expires_at <= NOW() + INTERVAL '7 days'
            )
            OR (
                LOWER(p_status) = 'trial_ending_3d'
                AND p.role = 'user'
                AND COALESCE(p.suspended, false) = false
                AND p.tier_expires_at IS NULL
                AND p.trial_ends_at IS NOT NULL
                AND p.trial_ends_at > NOW()
                AND p.trial_ends_at <= NOW() + INTERVAL '3 days'
            )
        )
        ORDER BY p.created_at DESC, p.id ASC
        LIMIT safe_limit
        OFFSET safe_offset
    ) t;

    RETURN jsonb_build_object(
        'users', user_rows,
        'total', total_count
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_user_detail(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    jwt_role TEXT := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
    result JSONB;
BEGIN
    IF NOT (
        current_user IN ('postgres', 'supabase_admin', 'service_role')
        OR jwt_role = 'service_role'
        OR public.is_current_user_admin()
    ) THEN
        RAISE EXCEPTION 'Forbidden: Admin access required';
    END IF;

    SELECT jsonb_build_object(
        'id', p.id,
        'email', COALESCE(p.email, u.email),
        'displayName', p.display_name,
        'role', p.role,
        'tier', p.tier,
        'tierExpiresAt', p.tier_expires_at,
        'pendingTier', p.pending_tier,
        'pendingTierEffectiveAt', p.pending_tier_effective_at,
        'cancelAtPeriodEnd', COALESCE(p.cancel_at_period_end, false),
        'trialStartedAt', p.trial_started_at,
        'trialEndsAt', p.trial_ends_at,
        'suspended', COALESCE(p.suspended, false),
        'suspendedAt', p.suspended_at,
        'suspendedReason', p.suspended_reason,
        'createdAt', p.created_at,
        'lastSignInAt', u.last_sign_in_at,
        'emailConfirmedAt', u.email_confirmed_at
    )
    INTO result
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    WHERE p.id = p_user_id
    LIMIT 1;

    RETURN result;
END;
$$;

COMMIT;
