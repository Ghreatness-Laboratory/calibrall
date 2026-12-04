-- Add real odds provenance, line, and cryptographic fingerprint columns to football_picks and bb_picks
ALTER TABLE IF EXISTS public.football_picks
  ADD COLUMN IF NOT EXISTS line DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS bookmaker_odds DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS bookmaker_name TEXT,
  ADD COLUMN IF NOT EXISTS odds_recorded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS record_hash TEXT;

ALTER TABLE IF EXISTS public.bb_picks
  ADD COLUMN IF NOT EXISTS bookmaker_name TEXT,
  ADD COLUMN IF NOT EXISTS odds_recorded_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_football_picks_recorded_at
  ON public.football_picks(recorded_at DESC);
