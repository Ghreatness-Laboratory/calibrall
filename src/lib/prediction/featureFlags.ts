// CALIBRALL: Global Feature Flags
// Free sources architecture: team_news_enabled = false (zero lineup/injury dependencies)

export interface PlatformFeatureFlags {
  team_news_enabled: boolean;
  dixon_coles_v25: boolean;
  multi_goals_enabled: boolean;
  // Phase 2 model upgrade flags (keep live behaviour unchanged until passing acceptance rule)
  phase2_expanded_history_enabled: boolean;
  phase2_time_decay_enabled: boolean;
  phase2_elo_blend_enabled: boolean;
  phase2_recalibration_enabled: boolean;
  phase2_rest_congestion_enabled: boolean;
  phase2_odds_input_approved: boolean;
  drop_highest_scoring_half: boolean;
}

export const FEATURE_FLAGS: PlatformFeatureFlags = {
  // FREE TIER DEFAULT: false.
  // When false:
  // - Lineups, injuries, suspensions, and rotation features are disabled.
  // - Neutral values are assigned without guessing or estimation.
  // - Data coverage indicator is displayed instead of lineup badges.
  // - Confidence tier is capped: NO HIGH TIER ALLOWED without team news.
  team_news_enabled: false,
  dixon_coles_v25: true,
  // Walk-forward backtest validated (BSS +0.0103, 31 passing leagues enabled; 7 failing leagues gated SPECULATIVE_ONLY).
  multi_goals_enabled: true,
  phase2_expanded_history_enabled: false,
  phase2_time_decay_enabled: false,
  phase2_elo_blend_enabled: false,
  phase2_recalibration_enabled: false,
  phase2_rest_congestion_enabled: false,
  // Strictly forbidden as model input until licence review approved
  phase2_odds_input_approved: false,
  // Highest scoring half failed walk-forward validation. It is generated only as an
  // Experimental, not validated market for the Markets page; it can never be a pick,
  // headline, slip leg or alternate (see DISABLED_RECOMMENDATIONS and checkMarketGating).
  drop_highest_scoring_half: false,
};

export const isTeamNewsEnabled = (): boolean => FEATURE_FLAGS.team_news_enabled;
export const setTeamNewsEnabled = (enabled: boolean): void => {
  FEATURE_FLAGS.team_news_enabled = enabled;
};

export const isDixonColesV25Active = (): boolean => FEATURE_FLAGS.dixon_coles_v25;
export const setDixonColesV25Active = (active: boolean): void => {
  FEATURE_FLAGS.dixon_coles_v25 = active;
};

export const isMultiGoalsEnabled = (): boolean => FEATURE_FLAGS.multi_goals_enabled;
export const setMultiGoalsEnabled = (enabled: boolean): void => {
  FEATURE_FLAGS.multi_goals_enabled = enabled;
};

export const isPhase2ExpandedHistoryEnabled = (): boolean =>
  FEATURE_FLAGS.phase2_expanded_history_enabled;
export const isHighestScoringHalfDropped = (): boolean =>
  FEATURE_FLAGS.drop_highest_scoring_half;
export const isPhase2OddsInputApproved = (): boolean =>
  FEATURE_FLAGS.phase2_odds_input_approved;
