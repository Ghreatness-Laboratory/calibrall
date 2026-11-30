-- Add logo_url and logo_source columns to bb_teams so NBA & NCAAB ESPN logos
-- persist in Supabase Storage / local crests identically to football teams.

ALTER TABLE bb_teams ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE bb_teams ADD COLUMN IF NOT EXISTS logo_source TEXT;
CREATE INDEX IF NOT EXISTS idx_bb_teams_league_logo ON bb_teams(league, logo_url);
