-- Performance indexes for hot filtered and sorted queries across fixtures, picks, odds, lineups, and basketball tables

CREATE INDEX IF NOT EXISTS idx_fixtures_comp_kickoff ON fixtures(competition_id, kickoff_time ASC);
CREATE INDEX IF NOT EXISTS idx_fixtures_comp_code_kickoff ON fixtures(competition_code, kickoff_time ASC);
CREATE INDEX IF NOT EXISTS idx_fixtures_status_kickoff ON fixtures(status, kickoff_time ASC);
CREATE INDEX IF NOT EXISTS idx_fixtures_comp_status_kickoff ON fixtures(competition_id, status, kickoff_time ASC);

CREATE INDEX IF NOT EXISTS idx_football_picks_kickoff ON football_picks(kickoff_time DESC);
CREATE INDEX IF NOT EXISTS idx_football_picks_comp_kickoff ON football_picks(competition_code, kickoff_time DESC);
CREATE INDEX IF NOT EXISTS idx_football_picks_tier ON football_picks(confidence_tier);
CREATE INDEX IF NOT EXISTS idx_football_picks_market_kickoff ON football_picks(market_code, kickoff_time DESC);

CREATE INDEX IF NOT EXISTS idx_matches_comp_kickoff ON matches(competition_code, kickoff_time DESC);
CREATE INDEX IF NOT EXISTS idx_odds_snapshots_match_obs ON odds_snapshots(match_id, snapshot_type, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_odds_snapshots_obs ON odds_snapshots(observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_lineups_fixture ON lineups(fixture_id);

CREATE INDEX IF NOT EXISTS idx_bb_games_date_status ON bb_games(game_date, status);
CREATE INDEX IF NOT EXISTS idx_bb_games_league_date ON bb_games(league, game_date DESC);
CREATE INDEX IF NOT EXISTS idx_bb_games_kickoff ON bb_games(kickoff_utc);
CREATE INDEX IF NOT EXISTS idx_bb_picks_game_top ON bb_picks(game_id, is_top_pick);
CREATE INDEX IF NOT EXISTS idx_bb_picks_league_kickoff ON bb_picks(league, kickoff_utc DESC);
CREATE INDEX IF NOT EXISTS idx_bb_picks_market ON bb_picks(market_category, kickoff_utc DESC);
CREATE INDEX IF NOT EXISTS idx_bb_settlements_status ON bb_settlements(settlement_status);
CREATE INDEX IF NOT EXISTS idx_bb_settlements_game ON bb_settlements(game_id);
CREATE INDEX IF NOT EXISTS idx_bb_odds_game ON bb_odds_snapshots(game_id, observed_at DESC);
