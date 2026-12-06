-- Track every built slip through settlement with predicted hit chance and margin cost

CREATE TABLE IF NOT EXISTS public.built_slip_records (
  id TEXT PRIMARY KEY,
  record_date TEXT NOT NULL,
  target_odds DOUBLE PRECISION NOT NULL,
  style TEXT NOT NULL,
  odds_basis TEXT NOT NULL DEFAULT 'real',
  combined_odds DOUBLE PRECISION NOT NULL,
  combined_probability DOUBLE PRECISION NOT NULL,
  raw_joint_probability DOUBLE PRECISION,
  total_margin_cost_pct DOUBLE PRECISION,
  settled_odds DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'PENDING',
  legs_count INTEGER NOT NULL,
  active_legs_count INTEGER NOT NULL DEFAULT 0,
  voided_legs_count INTEGER NOT NULL DEFAULT 0,
  legs_json TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  first_kickoff_utc TEXT,
  settled_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_built_slip_records_date ON public.built_slip_records (record_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_built_slip_records_status ON public.built_slip_records (status);

ALTER TABLE public.daily_slip_sets ADD COLUMN IF NOT EXISTS record_date TEXT;
ALTER TABLE public.daily_slip_sets ADD COLUMN IF NOT EXISTS odds_basis TEXT NOT NULL DEFAULT 'real';
ALTER TABLE public.daily_slip_sets ADD COLUMN IF NOT EXISTS active_legs_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.daily_slip_sets ADD COLUMN IF NOT EXISTS voided_legs_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.daily_slip_sets ADD COLUMN IF NOT EXISTS raw_joint_probability DOUBLE PRECISION;
ALTER TABLE public.daily_slip_sets ADD COLUMN IF NOT EXISTS total_margin_cost_pct DOUBLE PRECISION;
