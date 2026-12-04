-- Anonymized Stage 2 scanned slip analysis aggregate counter (zero user/team/bookmaker PII)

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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'scanned_slip_analyses'
      AND policyname = 'service_role_all_scanned_slip_analyses'
  ) THEN
    CREATE POLICY service_role_all_scanned_slip_analyses
      ON public.scanned_slip_analyses
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
