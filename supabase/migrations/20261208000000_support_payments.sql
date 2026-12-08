-- Support Calibrall voluntary payments (strictly separate from subscriptions)
CREATE TABLE IF NOT EXISTS public.support_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  email text NULL,
  amount_kobo integer NOT NULL CHECK (amount_kobo >= 10000),
  currency text NOT NULL DEFAULT 'NGN',
  reference text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  supporter_name text NULL,
  message text NULL,
  anonymous boolean NOT NULL DEFAULT false,
  paystack_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz NULL
);
ALTER TABLE public.support_payments ADD COLUMN IF NOT EXISTS supporter_name text NULL;
CREATE INDEX IF NOT EXISTS idx_support_payments_user_id ON public.support_payments(user_id);
CREATE INDEX IF NOT EXISTS idx_support_payments_created_at ON public.support_payments(created_at DESC);
ALTER TABLE public.support_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own support payments" ON public.support_payments;
CREATE POLICY "Users read own support payments" ON public.support_payments FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Admins read all support payments" ON public.support_payments;
CREATE POLICY "Admins read all support payments" ON public.support_payments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));
DROP POLICY IF EXISTS "Service role full access support payments" ON public.support_payments;
CREATE POLICY "Service role full access support payments" ON public.support_payments FOR ALL TO service_role USING (true) WITH CHECK (true);
