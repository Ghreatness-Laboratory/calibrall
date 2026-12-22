// MATCHMIND / CALIBRALL: Supported Options Catalogue
// Strictly defines the 10 supported option types. Any market outside this catalogue stays disabled by configuration.

import {
  SupportedOptionType,
  MarketPeriod,
  MarketCategory,
  MarketDefinition,
  RiskTier,
  MarketPrediction,
  MultiGoalsMeta,
} from '@/types';
import { cleanDisplayText, displayName } from '@/lib/utils/formatText';

export interface OptionTypeMetadata {
  type: SupportedOptionType;
  title: string;
  category: MarketCategory;
  period: MarketPeriod;
  description: string;
  defaultSelections: string[];
  supportedLines?: number[];
  settlementRule: string;
  dataRequirements: {
    requiresCornerData?: boolean;
    requiresDisciplinaryData?: boolean;
    requiresHalfLevelData?: boolean;
    minSampleSizeMatches: number;
    minDataCoverageScore: number;
    maxUncertaintyScore: number;
  };
  qualificationCriteria: {
    minProbability: number;
    drawSpecificThreshold?: boolean;
    minEv?: number;
    minEdge?: number;
  };
  isEnabled: boolean;
}

export const SUPPORTED_OPTIONS_CATALOGUE: Record<SupportedOptionType, OptionTypeMetadata> = {
  win: {
    type: 'win',
    title: 'Win (Regular Time)',
    category: 'match_result',
    period: 'REGULAR_TIME',
    description: 'Home win or away win determined strictly by regular time (90 minutes plus stoppage time). Extra time and penalty shootouts are excluded.',
    defaultSelections: ['Home Win', 'Away Win'],
    settlementRule: 'Regular time only. Extra time and penalties excluded. Settle won if selected team leads at the conclusion of regular time.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.50,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  draw: {
    type: 'draw',
    title: 'Draw (Draw Specific Threshold)',
    category: 'match_result',
    period: 'REGULAR_TIME',
    description: 'Level score at end of regular time. Enforces a strict draw specific threshold due to high outcome variance and empirical difficulty in forecasting parity.',
    defaultSelections: ['Draw'],
    settlementRule: 'Regular time 90 minutes plus injury time. Settle as Won if scores are level. Extra time excluded.',
    dataRequirements: {
      minSampleSizeMatches: 14,
      minDataCoverageScore: 0.88,
      maxUncertaintyScore: 0.14,
    },
    qualificationCriteria: {
      minProbability: 0.30, // Draw specific hurdle: requires >= 30% model probability (league average ~24-26%)
      drawSpecificThreshold: true,
      minEv: 0.06,
      minEdge: 0.04,
    },
    isEnabled: true,
  },
  double_chance: {
    type: 'double_chance',
    title: 'Double Chance ("Or" Options)',
    category: 'double_chance',
    period: 'REGULAR_TIME',
    description: 'Compound outcome covering two of the three 1X2 outcomes: Home or Draw (1X), Away or Draw (X2), Home or Away (12, meaning no draw). Derived strictly from the joint 1X2 distribution.',
    defaultSelections: ['Home or Draw', 'Away or Draw', 'Home or Away'],
    settlementRule: 'Regular time only. 1X settles won on home victory or draw; X2 settles won on away victory or draw; 12 settles won on any decisive win (loss if draw).',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.65,
      minEv: 0.035,
      minEdge: 0.025,
    },
    isEnabled: true,
  },
  over_under_goals: {
    type: 'over_under_goals',
    title: 'Over / Under Goals',
    category: 'total_goals',
    period: 'REGULAR_TIME',
    description: 'Total combined goals scored in regular time across supported half integer lines (0.5, 1.5, 2.5, 3.5, 4.5). Derived from Dixon Coles bivariate scoreline matrix. Whole number lines push if exact.',
    defaultSelections: ['Over Line', 'Under Line'],
    supportedLines: [0.5, 1.5, 2.0, 2.5, 3.0, 3.5, 4.5],
    settlementRule: 'Regular time 90 mins plus stoppage time. Extra time excluded. If whole number line matches total match goals exactly, settlement is Push (stake refund).',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.52,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  both_teams_to_score: {
    type: 'both_teams_to_score',
    title: 'Both Teams to Score (BTTS)',
    category: 'btts',
    period: 'REGULAR_TIME',
    description: 'Whether both teams score at least one goal in regular time. Derived directly from the joint scoreline distribution (P(BTTS Yes) = sum of matrix where h >= 1 and a >= 1; P(No) = 1 - P(Yes)).',
    defaultSelections: ['BTTS Yes', 'BTTS No'],
    settlementRule: 'Regular time only. Yes requires home goals >= 1 AND away goals >= 1. No requires either home goals == 0 OR away goals == 0.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.52,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  corners: {
    type: 'corners',
    title: 'Corners (Total & Team)',
    category: 'total_corners',
    period: 'REGULAR_TIME',
    description: 'Total corners over/under on supported lines (7.5, 8.5, 9.5, 10.5, 11.5). Requires verified corner statistics; engine abstains with Needs history if corner data is sparse.',
    defaultSelections: ['Total Corners Over', 'Total Corners Under'],
    supportedLines: [7.5, 8.5, 9.5, 10.5, 11.5],
    settlementRule: 'Corners taken in regular time only. Awarded but unexecuted corners do not count toward settlement.',
    dataRequirements: {
      requiresCornerData: true,
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.53,
      minEv: 0.045,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  bookings: {
    type: 'bookings',
    title: 'Cards (Total & Team)',
    category: 'bookings',
    period: 'REGULAR_TIME',
    description: 'Total cards over/under and team cards. Uses dedicated disciplinary model incorporating referee card averages, derby tension factor, and team historical cards. Requires verified card data, else abstains.',
    defaultSelections: ['Total Cards Over', 'Team Cards Over'],
    supportedLines: [2.5, 3.5, 4.5, 5.5, 6.5],
    settlementRule: 'Regular time only. Yellow card = 1 card; direct red = 2 cards; yellow-to-red = 2 cards (max 3 cards per player). Cards to coaching staff or bench do not count.',
    dataRequirements: {
      requiresDisciplinaryData: true,
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.18,
    },
    qualificationCriteria: {
      minProbability: 0.53,
      minEv: 0.045,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  shots: {
    type: 'shots',
    title: 'Match shots (Over / Under)',
    category: 'total_shots',
    period: 'REGULAR_TIME',
    description: 'Counts all shots by the team, including blocked ones. Modeled with correlated Negative Binomial shot counts for leagues with verified >= 85% coverage.',
    defaultSelections: ['Over 23.5 shots', 'Under 23.5 shots'],
    supportedLines: [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5, 30.5],
    settlementRule: 'Regular time only. Counts all official shots by both teams, including blocked ones. Void if either home or away shot count is missing.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.56,
      minEv: 0.0,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  team_shots: {
    type: 'team_shots',
    title: 'Team shots (Over / Under)',
    category: 'team_shots',
    period: 'REGULAR_TIME',
    description: 'Counts all shots by the team, including blocked ones. Modeled with Negative Binomial team shot rates for leagues with verified >= 85% coverage.',
    defaultSelections: ['Home Over 11.5 shots', 'Away Over 9.5 shots'],
    supportedLines: [7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5],
    settlementRule: 'Regular time only. Counts all shots by the selected team, including blocked ones. Void if either team shot count is missing.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.56,
      minEv: 0.0,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  shots_on_target: {
    type: 'shots_on_target',
    title: 'Match shots on target (Over / Under)',
    category: 'total_sot',
    period: 'REGULAR_TIME',
    description: 'Shots that hit the target or were saved, not blocked. Modeled with correlated Negative Binomial shots on target counts.',
    defaultSelections: ['Over 8.5 shots on target', 'Under 8.5 shots on target'],
    supportedLines: [6.5, 7.5, 8.5, 9.5, 10.5, 11.5],
    settlementRule: 'Regular time only. Counts shots that hit the target or were saved, not blocked. Void if either home or away shots on target count is missing.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.56,
      minEv: 0.0,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  team_shots_on_target: {
    type: 'team_shots_on_target',
    title: 'Team shots on target (Over / Under)',
    category: 'team_sot',
    period: 'REGULAR_TIME',
    description: 'Shots that hit the target or were saved, not blocked. Modeled with Negative Binomial team shots on target counts.',
    defaultSelections: ['Home Over 4.5 shots on target', 'Away Over 3.5 shots on target'],
    supportedLines: [2.5, 3.5, 4.5, 5.5, 6.5],
    settlementRule: 'Regular time only. Counts shots by the team that hit the target or were saved, not blocked. Void if either team shots on target count is missing.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.56,
      minEv: 0.0,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  highest_scoring_half: {
    type: 'highest_scoring_half',
    title: 'Highest Scoring Half',
    category: 'half_time',
    period: 'FULL_TIME',
    description: 'Compares goals in 1st half vs 2nd half (First Half, Second Half, or Equal). Derived from a calibrated half-by-half goals model. Requires sufficient half-level historical data or abstains.',
    defaultSelections: ['1st Half', '2nd Half', 'Equal'],
    settlementRule: 'Compares regular time goals scored in first half vs second half. First half goals include first half stoppage; second half goals include second half stoppage. Extra time excluded.',
    dataRequirements: {
      requiresHalfLevelData: true,
      minSampleSizeMatches: 12,
      minDataCoverageScore: 0.88,
      maxUncertaintyScore: 0.18,
    },
    qualificationCriteria: {
      minProbability: 0.45,
      minEv: 0.05,
      minEdge: 0.035,
    },
    isEnabled: true,
  },
  first_half_goals: {
    type: 'first_half_goals',
    title: 'First-Half Goals (Over / Under)',
    category: 'half_time',
    period: 'FIRST_HALF',
    description: 'Total goals scored in the first half over/under supported lines (0.5, 1.5). Utilizes first-half goals model with empirical tempo weighting. Requires half-level data, or abstains.',
    defaultSelections: ['Over 0.5 Goals (1H)', 'Under 0.5 Goals (1H)', 'Over 1.5 Goals (1H)', 'Under 1.5 Goals (1H)'],
    supportedLines: [0.5, 1.5],
    settlementRule: 'Goals scored from kickoff until half-time whistle (including 1st half stoppage time). Goals scored after half-time do not count.',
    dataRequirements: {
      requiresHalfLevelData: true,
      minSampleSizeMatches: 12,
      minDataCoverageScore: 0.88,
      maxUncertaintyScore: 0.18,
    },
    qualificationCriteria: {
      minProbability: 0.55,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  second_half_result: {
    type: 'second_half_result',
    title: 'Second-Half Result',
    category: 'half_time',
    period: 'SECOND_HALF',
    description: 'Result of the second half treated as a separate match (score 0-0 at restart): Home, Away, or Draw. Utilizes a half-split model. Settle on second-half score only.',
    defaultSelections: ['Home Win (2H)', 'Away Win (2H)', 'Draw (2H)'],
    settlementRule: 'Settles solely on goals scored in the second half (including 2nd half stoppage time). The score at half-time is disregarded for settlement.',
    dataRequirements: {
      requiresHalfLevelData: true,
      minSampleSizeMatches: 12,
      minDataCoverageScore: 0.88,
      maxUncertaintyScore: 0.18,
    },
    qualificationCriteria: {
      minProbability: 0.40,
      minEv: 0.05,
      minEdge: 0.035,
    },
    isEnabled: true,
  },
  draw_no_bet: {
    type: 'draw_no_bet',
    title: 'Draw No Bet (DNB - Substitute Only)',
    category: 'draw_no_bet',
    period: 'REGULAR_TIME',
    description: 'Home or away victory with full stake refund (push) if the match finishes level in regular time. Available strictly as a lower-variance substitute.',
    defaultSelections: ['Home DNB', 'Away DNB'],
    settlementRule: 'Regular time only. If regular time ends in a draw, the stake is pushed/refunded.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.65,
      minEv: 0.035,
      minEdge: 0.025,
    },
    isEnabled: true,
  },
  asian_handicap: {
    type: 'asian_handicap',
    title: 'Asian Handicap (Substitute Only)',
    category: 'handicap',
    period: 'REGULAR_TIME',
    description: 'Goal line handicap with half and whole goal margins (-1.5, -1, -0.5, 0, +0.5, +1, +1.5). Re-enabled strictly as a lower-variance substitute family.',
    defaultSelections: ['Home Handicap', 'Away Handicap'],
    supportedLines: [-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5],
    settlementRule: 'Computed from 90-minute joint scoreline distribution. Full push refund on integer margins matching the line.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.60,
      minEv: 0.035,
      minEdge: 0.045, // Handicap hurdle: requires >= 60% probability and +4.5% edge
    },
    isEnabled: true,
  },
  european_handicap: {
    type: 'european_handicap',
    title: 'European Handicap (Substitute Only)',
    category: 'handicap',
    period: 'REGULAR_TIME',
    description: 'Traditional 3-way handicap (-1, +1) with home win, handicap draw, and away win outcomes. Re-enabled strictly as a lower-variance substitute family.',
    defaultSelections: ['Home Win (-1)', 'Draw (-1)', 'Away Win (+1)', 'Home Win (+1)'],
    supportedLines: [-1.0, 1.0],
    settlementRule: '3-way settlement on regular time score after applying integer goal adjustment. No push.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.60, // Handicap hurdle: requires >= 60% probability
      minEv: 0.04,
      minEdge: 0.045, // Handicap hurdle: requires +4.5% edge
    },
    isEnabled: true,
  },
  goal_bounds: {
    type: 'goal_bounds',
    title: 'Goal Bounds (Total Match Ranges)',
    category: 'goal_bounds',
    period: 'REGULAR_TIME',
    description: 'Exact non-overlapping and bounded match goal ranges: 0-1, 0-2, 1-2, 1-3, 2-3, 2-4, 2+, 3+, 4+.',
    defaultSelections: ['1-3 Goals', '2-4 Goals', '2+ Goals', '0-2 Goals'],
    settlementRule: 'Regular time match total goals within specified numeric band. Probabilities sum to 100% across disjoint complete partitions.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.65,
      minEv: 0.035,
      minEdge: 0.025,
    },
    isEnabled: false,
  },
  team_goal_bounds: {
    type: 'team_goal_bounds',
    title: 'Team Goal Bounds',
    category: 'goal_bounds',
    period: 'REGULAR_TIME',
    description: 'Team-specific goal bounds (0-1, 1-2, 2+) derived directly from marginal scoreline distributions.',
    defaultSelections: ['Home 1-2 Goals', 'Away 0-1 Goals', 'Home 2+ Goals'],
    settlementRule: 'Regular time goals scored by specific team.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.65,
      minEv: 0.035,
      minEdge: 0.025,
    },
    isEnabled: false,
  },
  corner_handicap: {
    type: 'corner_handicap',
    title: 'Corner Handicap',
    category: 'team_corners',
    period: 'REGULAR_TIME',
    description: 'Differential corner winning lines (e.g. Home -1.5 corners, Away +1.5 corners).',
    defaultSelections: ['Home -1.5 Corners', 'Away +1.5 Corners'],
    supportedLines: [-1.5, 1.5],
    settlementRule: 'Regular time corners taken.',
    dataRequirements: {
      requiresCornerData: true,
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.55,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: false,
  },
  team_bookings: {
    type: 'team_bookings',
    title: 'Team Cards',
    category: 'bookings',
    period: 'REGULAR_TIME',
    description: 'Over disciplinary cards on specific teams.',
    defaultSelections: ['Home Over 1.5 Cards', 'Away Over 1.5 Cards'],
    supportedLines: [1.5, 2.5],
    settlementRule: 'Regular time cards shown to active players on pitch.',
    dataRequirements: {
      requiresDisciplinaryData: true,
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.18,
    },
    qualificationCriteria: {
      minProbability: 0.55,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: true,
  },
  booking_points: {
    type: 'booking_points',
    title: 'Card Points (10/25 rule)',
    category: 'bookings',
    period: 'REGULAR_TIME',
    description: 'Standard card points: Yellow card = 10 pts, Red card = 25 pts. Over/Under 35.5, 45.5 pts.',
    defaultSelections: ['Over 35.5 Card Pts', 'Over 45.5 Card Pts'],
    supportedLines: [35.5, 45.5],
    settlementRule: 'Regular time yellow = 10, red = 25. Max 35 points per player.',
    dataRequirements: {
      requiresDisciplinaryData: true,
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.85,
      maxUncertaintyScore: 0.18,
    },
    qualificationCriteria: {
      minProbability: 0.55,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: false,
  },
  win_draw_combo: {
    type: 'win_draw_combo',
    title: 'Win & Goal Combos',
    category: 'combos',
    period: 'REGULAR_TIME',
    description: 'Combined outcomes (e.g. Home or Draw + Over 1.5 goals, Home Win + Over 1.5 goals, Home Win & BTTS).',
    defaultSelections: ['Home or Draw & Over 1.5', 'Away or Draw & Over 1.5', 'Home Win & Over 1.5', 'Home Win & BTTS'],
    settlementRule: 'Both legs must be satisfied at regular time whistle.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.82,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.55,
      minEv: 0.04,
      minEdge: 0.03,
    },
    isEnabled: false,
  },
  multi_goals: {
    type: 'multi_goals',
    title: 'Multi goals (Full match)',
    category: 'multi_goals',
    period: 'REGULAR_TIME',
    description: 'Total match goals falling inside a tight goal band such as 2 to 4 goals.',
    defaultSelections: ['Multi goals 1 to 3', 'Multi goals 2 to 4', 'Multi goals 2 to 3', 'Multi goals 3 to 5'],
    settlementRule: 'Official 90 minute regular time total goals excluding extra time.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.60,
      minEv: 0.00,
      minEdge: 0.01,
    },
    isEnabled: true,
  },
  team_multi_goals: {
    type: 'team_multi_goals',
    title: 'Team multi goals',
    category: 'multi_goals',
    period: 'REGULAR_TIME',
    description: 'Home or away team goals falling inside an exact target band such as 1 to 2 goals.',
    defaultSelections: ['Home multi goals 1 to 2', 'Away multi goals 0 to 1', 'Home multi goals 1 to 3'],
    settlementRule: 'Official 90 minute team goals excluding extra time.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.60,
      minEv: 0.00,
      minEdge: 0.01,
    },
    isEnabled: true,
  },
  first_half_multi_goals: {
    type: 'first_half_multi_goals',
    title: '1st half multi goals',
    category: 'multi_goals',
    period: 'FIRST_HALF',
    description: 'First half total goals falling inside 0 to 1 or 1 to 2 goals when half time data is verified.',
    defaultSelections: ['1st half multi goals 0 to 1', '1st half multi goals 1 to 2'],
    settlementRule: 'First half goals scored before the half time whistle.',
    dataRequirements: {
      requiresHalfLevelData: true,
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.60,
      minEv: 0.00,
      minEdge: 0.01,
    },
    isEnabled: true,
  },
  goal_runs: {
    type: 'goal_runs',
    title: 'Goal runs (Experimental)',
    category: 'goal_runs',
    period: 'REGULAR_TIME',
    description: 'Any team scores 2 or 3 consecutive unanswered goals in regular time. Derived from Dixon Coles goal rates assuming independent goals with no in game score effects.',
    defaultSelections: [
      'Any team scores 2 goals in a row: Yes',
      'Any team scores 2 goals in a row: No',
      'Any team scores 3 goals in a row: Yes',
      'Any team scores 3 goals in a row: No',
    ],
    settlementRule: 'Regular time only. Settled from chronological goal events with minute and team, deterministic final score bounds when conclusive, or Awaiting goal data otherwise.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.22,
    },
    qualificationCriteria: {
      minProbability: 0.60,
      minEv: 0.00,
      minEdge: 0.01,
    },
    isEnabled: true,
  },
  moneyline: {
    type: 'moneyline',
    title: 'Moneyline (Winner)',
    category: 'moneyline',
    period: 'REGULAR_TIME',
    description: 'Straight-up match winner based on final score including overtime.',
    defaultSelections: ['Home Win', 'Away Win'],
    settlementRule: 'Official final score including overtime. Winner takes all.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.52,
      minEv: 0.03,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  spread: {
    type: 'spread',
    title: 'Point Spread (Against the Spread)',
    category: 'spread',
    period: 'REGULAR_TIME',
    description: 'Point spread line comparison derived from possessions and net efficiency ratings.',
    defaultSelections: ['Home Cover', 'Away Cover'],
    settlementRule: 'Official final score with handicap applied. Push if exact margin.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.52,
      minEv: 0.03,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  total_points: {
    type: 'total_points',
    title: 'Total Points (Over / Under)',
    category: 'total_points',
    period: 'REGULAR_TIME',
    description: 'Game total points over/under comparison against sportsbook lines.',
    defaultSelections: ['Over', 'Under'],
    settlementRule: 'Official combined final score including overtime.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.52,
      minEv: 0.03,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
  team_totals: {
    type: 'team_totals',
    title: 'Team Total Points',
    category: 'team_totals',
    period: 'REGULAR_TIME',
    description: 'Individual team points over/under comparison against projected score.',
    defaultSelections: ['Home Team Over', 'Away Team Over'],
    settlementRule: 'Official individual team final score including overtime.',
    dataRequirements: {
      minSampleSizeMatches: 10,
      minDataCoverageScore: 0.80,
      maxUncertaintyScore: 0.20,
    },
    qualificationCriteria: {
      minProbability: 0.52,
      minEv: 0.03,
      minEdge: 0.02,
    },
    isEnabled: true,
  },
};

// Configuration guard: list of all authorized option types
export const AUTHORIZED_OPTION_TYPES: SupportedOptionType[] = Object.keys(
  SUPPORTED_OPTIONS_CATALOGUE
) as SupportedOptionType[];

/**
 * Checks if an option type is enabled in the configuration
 */
export function isOptionTypeEnabled(type: string): boolean {
  const metadata = SUPPORTED_OPTIONS_CATALOGUE[type as SupportedOptionType];
  return !!metadata && metadata.isEnabled;
}

/**
 * Identifies families that are designated strictly as lower-variance substitute options
 * (e.g. Asian Handicap, European Handicap, Draw No Bet)
 */
export function isSubstituteOnly(type: string): boolean {
  return type === 'asian_handicap' || type === 'european_handicap' || type === 'draw_no_bet';
}

/**
 * Returns user-facing clean label for option types
 */
export function getOptionTypeLabel(type: SupportedOptionType | string): string {
  switch (type) {
    case 'win':
      return 'Win';
    case 'draw':
      return 'Draw';
    case 'double_chance':
      return 'Double chance';
    case 'over_under_goals':
      return 'Over / under goals';
    case 'both_teams_to_score':
      return 'Both teams to score';
    case 'corners':
      return 'Corners';
    case 'bookings':
      return 'Cards';
    case 'highest_scoring_half':
      return 'Highest scoring half';
    case 'first_half_goals':
      return '1st half goals';
    case 'second_half_result':
      return '2nd half result';
    case 'draw_no_bet':
      return 'Draw no bet';
    case 'asian_handicap':
      return 'Asian handicap';
    case 'european_handicap':
      return 'European handicap';
    case 'goal_bounds':
      return 'Goal bounds';
    case 'team_goal_bounds':
      return 'Team goal bounds';
    case 'corner_handicap':
      return 'Corner handicap';
    case 'team_bookings':
      return 'Team cards';
    case 'booking_points':
      return 'Card points';
    case 'win_draw_combo':
      return 'Win & goal combos';
    case 'multi_goals':
      return 'Multi goals';
    case 'team_multi_goals':
      return 'Team multi goals';
    case 'first_half_multi_goals':
      return '1st half multi goals';
    case 'goal_runs':
      return 'Goal runs';
    case 'shots':
      return 'Match shots';
    case 'team_shots':
      return 'Team shots';
    case 'shots_on_target':
      return 'Match shots on target';
    case 'team_shots_on_target':
      return 'Team shots on target';
    default:
      return type ? type.replace(/_/g, ' ') : '';
  }
}


export interface ScopedMarketLabel {
  marketScope: string;
  marketName: string;
  selection: string;
}

function extractOverUnderClause(raw: string, fallbackLine?: number): string {
  const m = raw.match(/\b(Over|Under)\s+(\d+(?:\.\d+)?)(?:\s*(?:goals?|corners?|cards?|shots on target|shots|pts|points))?/i);
  if (m) {
    const dir = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    return `${dir} ${m[2]}`;
  }
  if (typeof fallbackLine === 'number' && Number.isFinite(fallbackLine)) {
    const dir = /\bunder\b/i.test(raw) ? 'Under' : 'Over';
    return `${dir} ${fallbackLine}`;
  }
  return cleanDisplayText(raw);
}

function extractBandClause(raw: string, meta?: MultiGoalsMeta): string {
  if (meta && Number.isFinite(meta.minGoals) && Number.isFinite(meta.maxGoals)) {
    return `${meta.minGoals} to ${meta.maxGoals}`;
  }
  const m = raw.match(/(\d+)\s*(?:to|-)\s*(\d+)/i);
  if (m) return `${m[1]} to ${m[2]}`;
  if (meta?.band) return cleanDisplayText(meta.band);
  return cleanDisplayText(raw);
}

/**
 * Resolves explicit scope ("Match goals", "Elche goals", "1st half match goals", etc.),
 * scoped marketName, and unambiguous scoped selection title for football markets.
 */
export function resolveFootballMarketLabelAndScope(params: {
  marketCode?: string;
  optionType?: string;
  marketCategory?: string;
  rawMarketName?: string;
  rawSelection: string;
  homeTeam?: string;
  awayTeam?: string;
  side?: string;
  line?: number;
  period?: MarketPeriod | string;
  multiGoalsMeta?: MultiGoalsMeta;
}): ScopedMarketLabel {
  const code = String(params.marketCode || '').toUpperCase();
  const opt = String(params.optionType || '').toLowerCase();
  const cat = String(params.marketCategory || '').toLowerCase();
  const rawSel = String(params.rawSelection || '').trim();
  const rawName = String(params.rawMarketName || '').trim();
  const home = cleanDisplayText(displayName(params.homeTeam) || params.homeTeam || 'Home');
  const away = cleanDisplayText(displayName(params.awayTeam) || params.awayTeam || 'Away');

  const isHomeTeamCode = /_HOME_|^TEAM_.*_HOME/.test(code);
  const isAwayTeamCode = /_AWAY_|^TEAM_.*_AWAY/.test(code);
  const isFirstHalf =
    params.period === 'FIRST_HALF' ||
    opt === 'first_half_goals' ||
    opt === 'first_half_multi_goals' ||
    code.startsWith('FH_') ||
    /\b1st half\b/i.test(rawSel) ||
    params.multiGoalsMeta?.scope === 'first_half';

  const detectTeamSide = (): 'home' | 'away' | null => {
    if (params.side === 'home') return 'home';
    if (params.side === 'away') return 'away';
    if (isHomeTeamCode) return 'home';
    if (isAwayTeamCode) return 'away';
    if (params.multiGoalsMeta?.scope === 'home') return 'home';
    if (params.multiGoalsMeta?.scope === 'away') return 'away';
    const selLower = rawSel.toLowerCase();
    const nameLower = rawName.toLowerCase();
    if (home && home !== 'Home' && (selLower.startsWith(home.toLowerCase()) || nameLower.startsWith(home.toLowerCase()))) {
      return 'home';
    }
    if (away && away !== 'Away' && (selLower.startsWith(away.toLowerCase()) || nameLower.startsWith(away.toLowerCase()))) {
      return 'away';
    }
    return null;
  };

  // 1. Multi goals (match, team, 1st half)
  if (
    opt === 'multi_goals' ||
    opt === 'team_multi_goals' ||
    opt === 'first_half_multi_goals' ||
    cat === 'multi_goals' ||
    code.includes('MULTI_GOALS')
  ) {
    const band = extractBandClause(rawSel, params.multiGoalsMeta);
    const side = detectTeamSide();
    if (isFirstHalf) {
      if (side === 'home' || side === 'away') {
        const team = side === 'home' ? home : away;
        return {
          marketScope: cleanDisplayText(`1st half ${team} multi goals`),
          marketName: cleanDisplayText(`1st half ${team} team multi goals`),
          selection: cleanDisplayText(`1st half ${team} team multi goals: ${band}`),
        };
      }
      return {
        marketScope: '1st half match multi goals',
        marketName: '1st half match multi goals',
        selection: cleanDisplayText(`1st half match multi goals: ${band}`),
      };
    }
    if (side === 'home' || side === 'away' || opt === 'team_multi_goals') {
      const team = side === 'away' ? away : home;
      return {
        marketScope: cleanDisplayText(`${team} multi goals`),
        marketName: cleanDisplayText(`${team} team multi goals`),
        selection: cleanDisplayText(`${team} team multi goals: ${band}`),
      };
    }
    return {
      marketScope: 'Match multi goals',
      marketName: 'Match multi goals',
      selection: cleanDisplayText(`Match multi goals: ${band}`),
    };
  }

  // 2. Goal lines (match, team, 1st half)
  if (
    opt === 'first_half_goals' ||
    code.startsWith('FH_GOALS_') ||
    (opt === 'over_under_goals' && isFirstHalf)
  ) {
    const ou = extractOverUnderClause(rawSel, params.line);
    const side = detectTeamSide();
    if (side === 'home' || side === 'away') {
      const team = side === 'home' ? home : away;
      return {
        marketScope: cleanDisplayText(`1st half ${team} goals`),
        marketName: cleanDisplayText(`1st half ${team} team goals`),
        selection: cleanDisplayText(`1st half ${team} team goals: ${ou}`),
      };
    }
    return {
      marketScope: '1st half match goals',
      marketName: '1st half match goals',
      selection: cleanDisplayText(`1st half match goals: ${ou}`),
    };
  }

  if (
    cat === 'team_goals' ||
    code.startsWith('TEAM_GOALS_') ||
    (opt === 'over_under_goals' && (isHomeTeamCode || isAwayTeamCode))
  ) {
    const side = detectTeamSide();
    const team = side === 'away' ? away : home;
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: cleanDisplayText(`${team} goals`),
      marketName: cleanDisplayText(`${team} team goals`),
      selection: cleanDisplayText(`${team} team goals: ${ou}`),
    };
  }

  if (opt === 'over_under_goals' || cat === 'total_goals' || code.startsWith('TOTAL_GOALS_')) {
    const ou = extractOverUnderClause(rawSel, params.line);
    const pushSuffix = /push at 2/i.test(rawSel) || code.includes('PUSH') ? ' (push at 2)' : '';
    return {
      marketScope: 'Match goals',
      marketName: 'Match goals',
      selection: cleanDisplayText(`Match goals: ${ou} goals${pushSuffix}`),
    };
  }

  // 2b. Goal in both halves
  if (code.startsWith('GIBH_')) {
    const isYes = code === 'GIBH_YES' || /\byes\b/i.test(rawSel);
    return {
      marketScope: 'Both halves goals',
      marketName: 'Goal in both halves',
      selection: isYes ? 'Goal in both halves: Yes' : 'Goal in both halves: No',
    };
  }

  // 2c. Any team to score 2+ / 3+ goals (exact full time score matrix, distinct from consecutive goal runs)
  if (code.startsWith('ANY_TEAM_2PLUS_') || code.startsWith('ANY_TEAM_3PLUS_')) {
    const k = code.startsWith('ANY_TEAM_3PLUS_') ? 3 : 2;
    const isYes = code.endsWith('_YES') || /\byes\b/i.test(rawSel);
    return {
      marketScope: 'Match team goals',
      marketName: `Any team to score ${k} or more goals`,
      selection: `Any team ${k}+ goals: ${isYes ? 'Yes' : 'No'}`,
    };
  }

  // 2d. 1st half goal bounds
  if (code.startsWith('FH_GB_')) {
    const suffix = code.replace('FH_GB_', '');
    const boundLabel =
      suffix === '3PLUS'
        ? '3+ goals'
        : suffix.includes('_')
        ? `${suffix.replace('_', ' to ')} goals`
        : `${suffix} ${suffix === '1' ? 'goal' : 'goals'}`;
    return {
      marketScope: '1st half goal bounds',
      marketName: '1st half goal bounds',
      selection: cleanDisplayText(`1st half goals: ${boundLabel}`),
    };
  }

  // 3. Corners (corners 1X2, corner handicap, team corners, match corners)
  if (code.startsWith('CORNERS_1X2_')) {
    const selLabel =
      code === 'CORNERS_1X2_HOME'
        ? `${home} most corners`
        : code === 'CORNERS_1X2_AWAY'
        ? `${away} most corners`
        : 'Equal corners (Draw)';
    return {
      marketScope: 'Match corners 1X2',
      marketName: 'Corners 1X2',
      selection: cleanDisplayText(`Corners 1X2: ${selLabel}`),
    };
  }
  if (opt === 'corner_handicap' || code.startsWith('CORNER_HANDICAP_')) {
    return {
      marketScope: 'Match corner handicap',
      marketName: 'Match corner handicap',
      selection: cleanDisplayText(formatSelectionName(rawSel)),
    };
  }
  if (
    code.startsWith('TEAM_CORNERS_') ||
    (cat === 'team_corners' && opt === 'corners') ||
    (opt === 'corners' && (isHomeTeamCode || isAwayTeamCode))
  ) {
    const side = detectTeamSide();
    const team = side === 'away' ? away : home;
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: cleanDisplayText(`${team} corners`),
      marketName: cleanDisplayText(`${team} team corners`),
      selection: cleanDisplayText(`${team} team corners: ${ou}`),
    };
  }
  if (opt === 'corners' || cat === 'total_corners' || code.startsWith('TOTAL_CORNERS_') || code.startsWith('CORNERS_')) {
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: 'Match corners',
      marketName: 'Match corners',
      selection: cleanDisplayText(`Match corners: ${ou} corners`),
    };
  }

  // 4. Cards (booking_points -> card points, team cards, match cards)
  if (opt === 'booking_points' || code.startsWith('BOOKING_POINTS_')) {
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: 'Match card points',
      marketName: 'Match card points',
      selection: cleanDisplayText(`Match card points: ${ou}`),
    };
  }
  if (opt === 'team_bookings' || code.startsWith('TEAM_CARDS_')) {
    const side = detectTeamSide();
    const team = side === 'away' ? away : home;
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: cleanDisplayText(`${team} cards`),
      marketName: cleanDisplayText(`${team} team cards`),
      selection: cleanDisplayText(`${team} team cards: ${ou}`),
    };
  }
  if (opt === 'bookings' || cat === 'bookings' || code.startsWith('CARDS_')) {
    if (code === 'CARDS_UNDER' || /^Under\s+cards$/i.test(rawSel)) {
      return {
        marketScope: 'Match cards',
        marketName: 'Match cards (Under)',
        selection: 'Match cards: Under cards',
      };
    }
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: 'Match cards',
      marketName: 'Match cards',
      selection: cleanDisplayText(`Match cards: ${ou} cards`),
    };
  }

  // 4b. Shots and Shots on Target (Team & Match)
  if (opt === 'team_shots' || cat === 'team_shots' || code.startsWith('TEAM_SHOTS_')) {
    const side = detectTeamSide();
    const team = side === 'away' ? away : home;
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: cleanDisplayText(`${team} shots`),
      marketName: cleanDisplayText(`${team} team shots`),
      selection: cleanDisplayText(`${team} team shots: ${ou} shots`),
    };
  }
  if (opt === 'shots' || cat === 'total_shots' || code.startsWith('SHOTS_')) {
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: 'Match shots',
      marketName: 'Match shots',
      selection: cleanDisplayText(`Match shots: ${ou} shots`),
    };
  }
  if (opt === 'team_shots_on_target' || cat === 'team_sot' || code.startsWith('TEAM_SOT_')) {
    const side = detectTeamSide();
    const team = side === 'away' ? away : home;
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: cleanDisplayText(`${team} shots on target`),
      marketName: cleanDisplayText(`${team} team shots on target`),
      selection: cleanDisplayText(`${team} team shots on target: ${ou}`),
    };
  }
  if (opt === 'shots_on_target' || cat === 'total_sot' || code.startsWith('SOT_')) {
    const ou = extractOverUnderClause(rawSel, params.line);
    return {
      marketScope: 'Match shots on target',
      marketName: 'Match shots on target',
      selection: cleanDisplayText(`Match shots on target: ${ou}`),
    };
  }

  // 5. Goal runs
  if (opt === 'goal_runs' || cat === 'goal_runs' || code.startsWith('GOAL_RUN_')) {
    return {
      marketScope: 'Match goal runs',
      marketName: cleanDisplayText(rawName || 'Any team scores 2 goals in a row'),
      selection: cleanDisplayText(rawSel),
    };
  }

  // 6. Goal bounds
  if (opt === 'team_goal_bounds' || code.startsWith('TGB_')) {
    const side = detectTeamSide();
    const team = side === 'away' ? away : home;
    const bandMatch = rawSel.match(/(\d+\s*(?:to|-)\s*\d+|\d+\+)/i);
    const band = bandMatch ? bandMatch[1].replace(/-/g, ' to ') : cleanDisplayText(rawSel);
    return {
      marketScope: cleanDisplayText(`${team} goal bounds`),
      marketName: cleanDisplayText(`${team} team goal bounds`),
      selection: cleanDisplayText(`${team} team goal bounds: ${band}`),
    };
  }
  if (opt === 'goal_bounds' || cat === 'goal_bounds' || code.startsWith('GB_')) {
    const bandMatch = rawSel.match(/(\d+\s*(?:to|-)\s*\d+|\d+\+)/i);
    const band = bandMatch ? bandMatch[1].replace(/-/g, ' to ') : cleanDisplayText(rawSel);
    return {
      marketScope: 'Match goal bounds',
      marketName: 'Match goal bounds',
      selection: cleanDisplayText(`Match goal bounds: ${band} goals`),
    };
  }

  // 7. Match / other football markets
  let scope = 'Match market';
  if (cat === 'match_result' || opt === 'win' || opt === 'draw' || code.startsWith('1X2_')) {
    scope = 'Match result';
  } else if (cat === 'double_chance' || opt === 'double_chance' || code.startsWith('DC_')) {
    scope = 'Double chance';
  } else if (cat === 'draw_no_bet' || opt === 'draw_no_bet' || code.startsWith('DNB_')) {
    scope = 'Draw no bet';
  } else if (cat === 'btts' || opt === 'both_teams_to_score' || code.startsWith('BTTS_')) {
    scope = 'Both teams to score';
  } else if (opt === 'asian_handicap' || code.startsWith('AH_')) {
    scope = 'Match Asian handicap';
  } else if (opt === 'european_handicap' || code.startsWith('EH_')) {
    scope = 'Match European handicap';
  } else if (opt === 'highest_scoring_half' || code.startsWith('HSH_')) {
    scope = 'Highest scoring half';
  } else if (opt === 'second_half_result' || code.startsWith('2H_RESULT') || code.startsWith('2H_DC_')) {
    scope = '2nd half result';
  } else if (code === 'COMBO_BTTS_YES_O25' || code === 'COMBO_BTTS_NO_U25') {
    scope = 'BTTS and goals combo';
  } else if (cat === 'combos' || opt === 'win_draw_combo' || code.startsWith('COMBO_')) {
    scope = 'Match combos';
  }

  return {
    marketScope: scope,
    marketName: cleanDisplayText(rawName || scope),
    selection: cleanDisplayText(formatSelectionName(rawSel)),
  };
}

/**
 * Resolves explicit scope, marketName, and unambiguous scoped selection title for basketball markets.
 */
export function resolveBasketballMarketLabelAndScope(params: {
  marketCode?: string;
  marketCategory: string;
  side?: 'game' | 'home' | 'away';
  isOver?: boolean;
  line?: number;
  rawSelection?: string;
  homeTeam?: string;
  awayTeam?: string;
}): ScopedMarketLabel {
  const cat = String(params.marketCategory || '').toLowerCase();
  const home = cleanDisplayText(displayName(params.homeTeam) || params.homeTeam || 'Home');
  const away = cleanDisplayText(displayName(params.awayTeam) || params.awayTeam || 'Away');
  const rawSel = String(params.rawSelection || '').trim();

  const inferredOver =
    typeof params.isOver === 'boolean'
      ? params.isOver
      : !/\bunder\b/i.test(rawSel);
  const lineMatch = rawSel.match(/(\d+(?:\.\d+)?)\s*(?:pts|points)?$/i) || rawSel.match(/\b(?:Over|Under)\s+(\d+(?:\.\d+)?)/i);
  const lineVal =
    typeof params.line === 'number' && Number.isFinite(params.line)
      ? params.line
      : lineMatch
      ? Number(lineMatch[1])
      : undefined;
  const lineClause = lineVal !== undefined && Number.isFinite(lineVal) ? ` ${lineVal.toFixed(1)}` : '';
  const dir = inferredOver ? 'Over' : 'Under';

  if (cat === 'moneyline' || cat === 'h1_moneyline') {
    const isH1 = cat === 'h1_moneyline';
    const isAway =
      params.side === 'away' ||
      String(params.marketCode || '').includes('AWAY') ||
      (away && away !== 'Away' && rawSel.toLowerCase().includes(away.toLowerCase()) && !rawSel.toLowerCase().includes(home.toLowerCase()));
    const team = isAway ? away : home;
    const prefix = isH1 ? '1st half moneyline' : 'Moneyline';
    return {
      marketScope: isH1 ? '1st half moneyline' : 'Moneyline',
      marketName: prefix,
      selection: cleanDisplayText(`${prefix}: ${team} to win`),
    };
  }
  if (cat === 'spread' || cat === 'h1_spread') {
    const isH1 = cat === 'h1_spread';
    const isAway =
      params.side === 'away' ||
      String(params.marketCode || '').includes('AWAY');
    const team = isAway ? away : home;
    const signedLine =
      lineVal !== undefined && Number.isFinite(lineVal)
        ? `${lineVal > 0 ? '+' : ''}${lineVal.toFixed(1)}`
        : '';
    const prefix = isH1 ? '1st half spread' : 'Spread';
    return {
      marketScope: prefix,
      marketName: prefix,
      selection: cleanDisplayText(`${prefix}: ${team}${signedLine ? ` ${signedLine}` : ''}`),
    };
  }
  if (cat === 'home_total') {
    return {
      marketScope: cleanDisplayText(`${home} points`),
      marketName: cleanDisplayText(`${home} team total`),
      selection: cleanDisplayText(`${home} team total: ${dir}${lineClause} pts`),
    };
  }
  if (cat === 'away_total') {
    return {
      marketScope: cleanDisplayText(`${away} points`),
      marketName: cleanDisplayText(`${away} team total`),
      selection: cleanDisplayText(`${away} team total: ${dir}${lineClause} pts`),
    };
  }
  if (cat === 'h1_team_total') {
    const team =
      params.side === 'away' || (away && away !== 'Away' && rawSel.toLowerCase().includes(away.toLowerCase()))
        ? away
        : home;
    return {
      marketScope: cleanDisplayText(`1st half ${team} points`),
      marketName: cleanDisplayText(`1st half ${team} team total`),
      selection: cleanDisplayText(`1st half ${team} team total: ${dir}${lineClause} pts`),
    };
  }
  if (cat === 'h1_game_total') {
    return {
      marketScope: '1st half game total',
      marketName: '1st half game total',
      selection: cleanDisplayText(`1st half game total: ${dir}${lineClause} pts`),
    };
  }
  return {
    marketScope: 'Game total',
    marketName: 'Game total',
    selection: cleanDisplayText(`Game total: ${dir}${lineClause} pts`),
  };
}

export interface ConfidenceTierGroups {
  high: MarketPrediction[];
  medium: MarketPrediction[];
  low: MarketPrediction[];
  total: number;
}

/**
 * Single source of truth for grouping predictions into the 3 displayed confidence tiers
 * (High, Medium, Low / Speculative) so summary cards and collapsible sections always match.
 */
export function groupPredictionsByConfidenceTier(predictions: MarketPrediction[]): ConfidenceTierGroups {
  const high: MarketPrediction[] = [];
  const medium: MarketPrediction[] = [];
  const low: MarketPrediction[] = [];

  for (const p of predictions) {
    const isInsufficient =
      p.qualificationStatus === 'UNQUALIFIED_HIGH_UNCERTAINTY' &&
      (p.evidenceTier?.includes('Insufficient Data') ||
        p.explanation?.dataLimitations?.some((d) => d.includes('Insufficient')));

    const tier = (p.confidenceTier || p.riskTier || '').toUpperCase();

    if (isInsufficient) {
      low.push(p);
    } else if (tier === 'VERY_HIGH' || tier === 'HIGH' || tier === 'SAFE') {
      high.push(p);
    } else if (tier === 'MEDIUM' || tier === 'MODERATE') {
      medium.push(p);
    } else {
      low.push(p);
    }
  }

  const byProbDesc = (a: MarketPrediction, b: MarketPrediction) =>
    (b.calibratedProbability ?? b.modelProbability) - (a.calibratedProbability ?? a.modelProbability);

  return {
    high: high.sort(byProbDesc),
    medium: medium.sort(byProbDesc),
    low: low.sort(byProbDesc),
    total: predictions.length,
  };
}

export function getRiskTierBadge(
  tier?: RiskTier | string,
  options?: { isSpeculative?: boolean; isExperimental?: boolean }
): { label: string; badgeClass: string } {
  if (options?.isExperimental) {
    return {
      label: 'Experimental',
      badgeClass: 'bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30',
    };
  }
  if (options?.isSpeculative) {
    return {
      label: 'Speculative',
      badgeClass: 'bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30',
    };
  }
  const normalized = (tier || '').toUpperCase();
  switch (normalized) {
    case 'VERY_HIGH':
    case 'HIGH':
    case 'SAFE':
      return {
        label: normalized === 'VERY_HIGH' ? 'Very High' : 'High',
        badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30',
      };
    case 'MEDIUM':
    case 'MODERATE':
      return {
        label: 'Medium',
        badgeClass: 'bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30',
      };
    case 'LOW':
    case 'RISKY':
    case 'LONGSHOT':
      return {
        label: 'Low',
        badgeClass: 'bg-[var(--muted-soft)] text-[var(--muted)] border border-[var(--line)]',
      };
    default:
      return {
        label: 'Analysis',
        badgeClass: 'bg-[var(--surface-2)] text-[var(--text-2)] border border-[var(--line)]',
      };
  }
}

export function getConfidenceTierBadge(
  tier?: string,
  options?: { isSpeculative?: boolean; isExperimental?: boolean }
): { label: string; badgeClass: string } {
  return getRiskTierBadge(tier, options);
}

/**
 * Returns human-readable period label
 */
export function getPeriodLabel(period?: MarketPeriod | string): string {
  switch (period) {
    case 'FIRST_HALF':
      return '1st half';
    case 'SECOND_HALF':
      return '2nd half';
    case 'FULL_TIME':
      return 'Full time';
    case 'REGULAR_TIME':
    default:
      return 'Regular time';
  }
}

/**
 * Clean selection name into readable sentence case with short team names, dropping "FC", "CF", etc.
 */
export function formatSelectionName(name: string): string {
  if (!name) return '';
  let cleaned = name
    .replace(/\bFootball Club\b/gi, '')
    .replace(/\bFC\b/gi, '')
    .replace(/\bCF\b/gi, '')
    .replace(/\bAFC\b/gi, '')
    .replace(/\bBSC\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Sentence case for Win outcomes
  if (/ to Win 2nd Half$/i.test(cleaned)) {
    cleaned = cleaned.replace(/ to Win 2nd Half$/i, ' win (2nd half)');
  } else if (/ to Win$/i.test(cleaned)) {
    cleaned = cleaned.replace(/ to Win$/i, ' win');
  } else if (/ Win$/i.test(cleaned)) {
    cleaned = cleaned.replace(/ Win$/i, ' win');
  } else if (/ or Draw$/i.test(cleaned)) {
    cleaned = cleaned.replace(/ or Draw$/i, ' or draw');
  } else if (/ or Away$/i.test(cleaned)) {
    cleaned = cleaned.replace(/ or Away$/i, ' or away');
  }

  // Draw
  if (/^Draw$/i.test(cleaned)) {
    cleaned = 'Draw';
  }

  // Both teams to score
  if (/^BTTS [- ]?Yes/i.test(cleaned)) {
    cleaned = 'BTTS: yes';
  } else if (/^BTTS [- ]?No/i.test(cleaned)) {
    cleaned = 'BTTS: no';
  }

  // Total lines: lowercase "goals", "corners", "cards"
  cleaned = cleaned
    .replace(/Over ([0-9.]+) Goals/gi, 'Over $1 goals')
    .replace(/Under ([0-9.]+) Goals/gi, 'Under $1 goals')
    .replace(/Over ([0-9.]+) Corners/gi, 'Over $1 corners')
    .replace(/Under ([0-9.]+) Corners/gi, 'Under $1 corners')
    .replace(/Over ([0-9.]+) (?:Bookings|Cards)/gi, 'Over $1 cards')
    .replace(/Under ([0-9.]+) (?:Bookings|Cards)/gi, 'Under $1 cards')
    .replace(/Highest Scoring Half: 2nd Half/gi, 'Highest scoring half: 2nd half')
    .replace(/Highest Scoring Half: 1st Half/gi, 'Highest scoring half: 1st half')
    .replace(/1st Half Over ([0-9.]+) Goals/gi, '1st half over $1 goals')
    .replace(/1st Half Under ([0-9.]+) Goals/gi, '1st half under $1 goals')
    .replace(/(Multi goals|multi goals|1st half multi goals)(?::)?\s+(\d+)-(\d+)/gi, (_m, prefix, a, b) => `${prefix} ${a} to ${b}`);

  return cleanDisplayText(cleaned);
}

/**
 * Format signed Expected Value:
 * Positive: "+23.5%" in lime (#b8e63a)
 * Negative: "−27.5%" in soft red (#e06a5f) using true minus
 * Zero: "0.0%" in muted (#8fa69a)
 * Missing: "n/a" in muted (#8fa69a)
 */
export function formatExpectedValue(ev?: number | null): { text: string; colorClass: string } {
  if (ev === undefined || ev === null || isNaN(ev)) {
    return { text: '—', colorClass: 'text-[var(--text-2)]' };
  }
  const pct = ev * 100;
  if (pct > 0.05) {
    return { text: `+${pct.toFixed(1)}%`, colorClass: 'text-[var(--accent)]' };
  } else if (pct < -0.05) {
    return { text: `−${Math.abs(pct).toFixed(1)}%`, colorClass: 'text-[var(--danger)]' };
  } else {
    return { text: `${pct.toFixed(1)}%`, colorClass: 'text-[var(--text-2)]' };
  }
}

/**
 * Format decimal odds, returning "—" if unavailable per Requirement 5
 */
export function formatOdds(odds?: number | null): string {
  if (odds === undefined || odds === null || isNaN(odds) || odds <= 1.0) {
    return '—';
  }
  return odds.toFixed(2);
}
