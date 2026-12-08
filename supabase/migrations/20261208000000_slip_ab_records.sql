-- Shadow A/B slip comparison table (Builder vs Fixtures headline picks control)
CREATE TABLE IF NOT EXISTS public.slip_ab_records (
  id TEXT PRIMARY KEY,
  parent_source TEXT NOT NULL DEFAULT 'built_slip',
  record_date TEXT NOT NULL,
  odds_band TEXT NOT NULL,
  target_odds DOUBLE PRECISION NOT NULL,
  risk_level TEXT NOT NULL DEFAULT 'safe',
  odds_basis TEXT NOT NULL DEFAULT 'real',
  served_variant TEXT NOT NULL DEFAULT 'control',
  builder_combined_odds DOUBLE PRECISION NOT NULL,
  builder_combined_probability DOUBLE PRECISION NOT NULL,
  builder_legs_json JSONB NOT NULL,
  builder_status TEXT NOT NULL DEFAULT 'PENDING',
  builder_settled_odds DOUBLE PRECISION,
  control_combined_odds DOUBLE PRECISION NOT NULL,
  control_combined_probability DOUBLE PRECISION NOT NULL,
  control_legs_json JSONB NOT NULL,
  control_status TEXT NOT NULL DEFAULT 'PENDING',
  control_settled_odds DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_slip_ab_records_date_band
  ON public.slip_ab_records (record_date DESC, odds_band);

CREATE INDEX IF NOT EXISTS idx_slip_ab_records_status
  ON public.slip_ab_records (builder_status, control_status);
