-- Idempotent reconciliation for public.scanned_slips, slip_scan_usage, daily_slip_sets,
-- slip_build_usage, saved_fixtures, admin_audit_log, profiles trial columns, and trial_claims.
-- Privacy contract: public.scanned_slips never stores images or booking codes.

CREATE TABLE IF NOT EXISTS public.scanned_slips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  legs JSONB NOT NULL,
  total_odds NUMERIC(10,3),
  total_odds_read NUMERIC(10,3),
  total_odds_recomputed NUMERIC(10,3),
  stake NUMERIC(12,2),
  bookmaker_name TEXT,
  source TEXT,
  status TEXT,
  confirmed_for_stage2 BOOLEAN NOT NULL DEFAULT TRUE
);

ALTER TABLE public.scanned_slips
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS total_odds NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS total_odds_read NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS total_odds_recomputed NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS stake NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS bookmaker_name TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT,
  ADD COLUMN IF NOT EXISTS confirmed_for_stage2 BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_scanned_slips_user_created
  ON public.scanned_slips (user_id, created_at DESC);

ALTER TABLE public.scanned_slips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users select own scanned_slips" ON public.scanned_slips;
CREATE POLICY "Users select own scanned_slips"
  ON public.scanned_slips FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users insert own scanned_slips" ON public.scanned_slips;
CREATE POLICY "Users insert own scanned_slips"
  ON public.scanned_slips FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users update own scanned_slips" ON public.scanned_slips;
CREATE POLICY "Users update own scanned_slips"
  ON public.scanned_slips FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users delete own scanned_slips" ON public.scanned_slips;
CREATE POLICY "Users delete own scanned_slips"
  ON public.scanned_slips FOR DELETE TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins select all scanned_slips" ON public.scanned_slips;
CREATE POLICY "Admins select all scanned_slips"
  ON public.scanned_slips FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

DROP POLICY IF EXISTS "Service role full access scanned_slips" ON public.scanned_slips;
CREATE POLICY "Service role full access scanned_slips"
  ON public.scanned_slips FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

CREATE TABLE IF NOT EXISTS public.slip_scan_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  scan_count INTEGER NOT NULL DEFAULT 0,
  last_scan_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_slip_scan_usage_user_date
  ON public.slip_scan_usage (user_id, usage_date);

ALTER TABLE public.slip_scan_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users select own slip_scan_usage" ON public.slip_scan_usage;
CREATE POLICY "Users select own slip_scan_usage"
  ON public.slip_scan_usage FOR SELECT TO authenticated
  USING (user_id = auth.uid()::TEXT);

DROP POLICY IF EXISTS "Service role full access slip_scan_usage" ON public.slip_scan_usage;
CREATE POLICY "Service role full access slip_scan_usage"
  ON public.slip_scan_usage FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

CREATE TABLE IF NOT EXISTS public.scanned_slip_analyses (
  id TEXT PRIMARY KEY,
  analyzed_date TEXT NOT NULL,
  total_legs INTEGER NOT NULL DEFAULT 0,
  analysed_legs INTEGER NOT NULL DEFAULT 0,
  keep_count INTEGER NOT NULL DEFAULT 0,
  remove_count INTEGER NOT NULL DEFAULT 0,
  change_count INTEGER NOT NULL DEFAULT 0,
  cant_analyse_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scanned_slip_analyses_date
  ON public.scanned_slip_analyses (analyzed_date DESC, created_at DESC);

ALTER TABLE public.scanned_slip_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_scanned_slip_analyses ON public.scanned_slip_analyses;
CREATE POLICY service_role_all_scanned_slip_analyses
  ON public.scanned_slip_analyses FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

CREATE TABLE IF NOT EXISTS public.daily_slip_sets (
  id TEXT PRIMARY KEY,
  slip_date TEXT,
  record_date TEXT,
  sport_scope TEXT NOT NULL DEFAULT 'all',
  target_odds DOUBLE PRECISION NOT NULL,
  rank_index INTEGER NOT NULL DEFAULT 1,
  style TEXT NOT NULL DEFAULT 'safest',
  odds_basis TEXT NOT NULL DEFAULT 'real',
  status TEXT NOT NULL DEFAULT 'PENDING',
  combined_odds DOUBLE PRECISION NOT NULL,
  settled_odds DOUBLE PRECISION,
  combined_probability DOUBLE PRECISION NOT NULL,
  legs_count INTEGER NOT NULL,
  active_legs_count INTEGER NOT NULL DEFAULT 0,
  voided_legs_count INTEGER NOT NULL DEFAULT 0,
  includes_model_fair BOOLEAN NOT NULL DEFAULT FALSE,
  first_kickoff_utc TEXT,
  legs_json TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);

ALTER TABLE public.daily_slip_sets
  ADD COLUMN IF NOT EXISTS record_date TEXT,
  ADD COLUMN IF NOT EXISTS odds_basis TEXT NOT NULL DEFAULT 'real',
  ADD COLUMN IF NOT EXISTS active_legs_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voided_legs_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE IF EXISTS public.daily_slip_sets
  ALTER COLUMN slip_date DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_daily_slip_sets_record_date
  ON public.daily_slip_sets (record_date DESC, target_odds ASC);

ALTER TABLE public.daily_slip_sets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read daily_slip_sets" ON public.daily_slip_sets;
CREATE POLICY "Public read daily_slip_sets"
  ON public.daily_slip_sets FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "Service role full access daily_slip_sets" ON public.daily_slip_sets;
CREATE POLICY "Service role full access daily_slip_sets"
  ON public.daily_slip_sets FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

CREATE TABLE IF NOT EXISTS public.slip_build_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  build_count INTEGER NOT NULL DEFAULT 0,
  last_build_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_slip_build_usage_user_date
  ON public.slip_build_usage (user_id, usage_date);

ALTER TABLE public.slip_build_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users select own slip_build_usage" ON public.slip_build_usage;
CREATE POLICY "Users select own slip_build_usage"
  ON public.slip_build_usage FOR SELECT TO authenticated
  USING (user_id = auth.uid()::TEXT);

DROP POLICY IF EXISTS "Service role full access slip_build_usage" ON public.slip_build_usage;
CREATE POLICY "Service role full access slip_build_usage"
  ON public.slip_build_usage FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

CREATE TABLE IF NOT EXISTS public.saved_fixtures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  fixture_id TEXT NOT NULL,
  notes TEXT,
  alert_on_line_movement BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, fixture_id)
);

ALTER TABLE public.saved_fixtures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own saved_fixtures" ON public.saved_fixtures;
CREATE POLICY "Users manage own saved_fixtures"
  ON public.saved_fixtures FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Service role full access saved_fixtures" ON public.saved_fixtures;
CREATE POLICY "Service role full access saved_fixtures"
  ON public.saved_fixtures FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_email TEXT,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'user',
  entity_id TEXT,
  before_state JSONB,
  after_state JSONB,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created_at
  ON public.admin_audit_log (created_at DESC);

ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read admin_audit_log" ON public.admin_audit_log;
CREATE POLICY "Admins read admin_audit_log"
  ON public.admin_audit_log FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));

DROP POLICY IF EXISTS "Service role full access admin_audit_log" ON public.admin_audit_log;
CREATE POLICY "Service role full access admin_audit_log"
  ON public.admin_audit_log FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tier_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days'),
  ADD COLUMN IF NOT EXISTS trial_reminder_5d_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS trial_ended_email_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending_tier TEXT,
  ADD COLUMN IF NOT EXISTS pending_tier_effective_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS renewal_reminder_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_reason TEXT;

CREATE TABLE IF NOT EXISTS public.trial_claims (
  email_normalized TEXT PRIMARY KEY,
  first_user_id UUID,
  trial_started_at TIMESTAMPTZ NOT NULL,
  trial_ends_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.trial_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access trial_claims" ON public.trial_claims;
CREATE POLICY "Service role full access trial_claims"
  ON public.trial_claims FOR ALL TO service_role
  USING (TRUE) WITH CHECK (TRUE);

NOTIFY pgrst, 'reload schema';
