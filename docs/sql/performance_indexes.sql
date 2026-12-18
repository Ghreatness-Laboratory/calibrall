-- Calibrall Performance Indexes (Postgres / Supabase & SQLite compatible)
CREATE INDEX IF NOT EXISTS idx_fixtures_kickoff_status_comp
  ON fixtures (kickoff_time ASC, status, competition_id);

CREATE INDEX IF NOT EXISTS idx_fixtures_comp_kickoff
  ON fixtures (competition_id, kickoff_time ASC);

CREATE INDEX IF NOT EXISTS idx_fixtures_status_kickoff
  ON fixtures (status, kickoff_time ASC);

CREATE INDEX IF NOT EXISTS idx_football_picks_fixture
  ON football_picks (fixture_id);

CREATE INDEX IF NOT EXISTS idx_football_picks_kickoff_recorded
  ON football_picks (kickoff_time DESC, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_football_picks_market
  ON football_picks (market_code);
