-- CALIBRALL: Voluntary Support Payments via Paystack (strictly separate from subscriptions/tiers)
-- Migration: 20261208010000_support_payments.sql

CREATE TABLE IF NOT EXISTS public.support_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    email TEXT,
    amount_kobo INTEGER NOT NULL CHECK (amount_kobo >= 10000 AND amount_kobo <= 50000000),
    currency TEXT NOT NULL DEFAULT 'NGN',
    reference TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed', 'abandoned')),
    supporter_name TEXT,
    message TEXT,
    anonymous BOOLEAN NOT NULL DEFAULT FALSE,
    paystack_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_payments_user_id
    ON public.support_payments(user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_payments_created_at
    ON public.support_payments(created_at DESC);

ALTER TABLE public.support_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Support users read own rows" ON public.support_payments;
CREATE POLICY "Support users read own rows" ON public.support_payments
    FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Support admins read all rows" ON public.support_payments;
CREATE POLICY "Support admins read all rows" ON public.support_payments
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1
            FROM public.profiles
            WHERE profiles.id = auth.uid()
              AND profiles.role = 'admin'
        )
    );

REVOKE INSERT, UPDATE, DELETE ON public.support_payments FROM anon, authenticated;
GRANT SELECT ON public.support_payments TO authenticated;
GRANT ALL ON public.support_payments TO service_role;
