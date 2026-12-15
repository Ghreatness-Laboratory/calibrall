export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'HALFTIME'
  | 'LIVE'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'CANCELED'
  | 'AWARDED'
  | 'UNKNOWN';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = ConfidenceTier;
export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'half_time'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'handicap'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
  | 'basketball_result'
  | 'basketball_totals'
  | 'basketball_handicap'
  | 'basketball_team_totals';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'over_under_goals'
  | 'team_goals'
  | 'both_teams_to_score'
  | 'btts'
  | 'first_half_goals'
  | 'highest_scoring_half'
  | 'second_half_result'
  | 'asian_handicap'
  | 'european_handicap'
  | 'corners'
  | 'over_under_corners'
  | 'team_corners'
  | 'corner_handicap'
  | 'bookings'
  | 'over_under_cards'
  | 'team_bookings'
  | 'team_cards'
  | 'booking_points'
  | 'shots'
  | 'over_under_shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'over_under_sot'
  | 'team_shots_on_target'
  | 'team_sot'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'win_draw_combo'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
  | 'basketball_result'
  | 'basketball_totals'
  | 'basketball_spread'
  | 'basketball_team_totals';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_GAME'
  | 'FIRST_QUARTER'
  | 'FIRST_HALF_BB';

export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED_SPECULATIVE'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_NO_ODDS'
  | 'UNQUALIFIED_BELOW_MIN_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_INSUFFICIENT_EDGE'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_DISABLED'
  | 'NO_RECOMMENDATION'
  | 'NEEDS_HISTORY';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive';

export type StateTag =
  | 'derby'
  | 'rivalry'
  | 'lineup-confirmed'
  | 'lineup-unconfirmed'
  | 'key-absences'
  | 'high-rotation'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'heavy-weather'
  | 'wind-impact'
  | 'title-race'
  | 'relegation-battle'
  | 'dead-rubber'
  | 'new-manager'
  | 'referee-strict'
  | 'referee-lenient'
  | 'missing-critical-data'
  | 'sparse-history'
  | 'back-to-back'
  | 'pace-mismatch'
  | 'playoff-intensity';

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'schedule_fatigue'
  | 'match_stakes'
  | 'tactical_matchup'
  | 'referee_rules'
  | 'environment'
  | 'head_to_head'
  | 'managerial_regime'
  | 'market_odds';

export interface PlayerContribution {
  playerId: string;
  playerName: string;
  team: string;
  position: string;
  minutesPlayed: number;
  goals: number;
  assists: number;
  xG: number;
  goalShare: number;
  isPenaltyTaker: boolean;
  isCornerTaker: boolean;
  status: string;
}

export interface AttackingDefendingMatchup {
  homeScoringReliability: number;
  awayScoringReliability: number;
  homeXgOverperformanceShrunk: number;
  awayXgOverperformanceShrunk: number;
  homeScorerDependence: number;
  awayScorerDependence: number;
  homeKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  awayKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  homeDefensiveAbsences: boolean;
  awayDefensiveAbsences: boolean;
  matchupAdvantageScore: number;
  summary: string;
}

export interface PredictionExplanation {
  id: string;
  predictionId: string;
  headline: string;
  summary: string;
  keySupportingFactors: string[];
  counterarguments: string[];
  dataLimitations: string[];
  alternativeComparisons: {
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }[];
  whyRankedAboveAlternatives: string;
  modelType: string;
  sampleSize: number;
  generatedAt: string;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  emblemUrl?: string;
  sport?: Sport;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  fixtureCount?: number;
  storedMatchCount?: number;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
  aliases?: string[];
  sortOrder?: number;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  competitionId?: string;
  homeMatchesCount?: number;
  awayMatchesCount?: number;
  storedMatchCount?: number;
  matchesInLast120Days?: number;
  lastMatchDate?: string;
  daysSinceLastMatch?: number;
  attackRating?: number;
  defenseRating?: number;
  xgPerGame?: number;
  xgaPerGame?: number;
  cornersPerGame?: number;
  cardsPerGame?: number;
  form?: string;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  abbreviation?: string;
  conference?: string;
  division?: string;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  possessions?: number;
  season?: string;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  pace?: number;
  ppg?: number;
  oppg?: number;
  last5Ppg?: number;
  last5Oppg?: number;
  homePpg?: number;
  awayPpg?: number;
  daysRest?: number;
  isBackToBack?: boolean;
  wins?: number;
  losses?: number;
  winPct?: number;
  sampleSize?: number;
  source?: string;
  lastUpdated?: string;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  bookmakerName?: string;
  provider?: string;
  observedAt?: string;
  snapshotType?: string;
  source?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15?: number;
  under15?: number;
  over15Goals?: number;
  under15Goals?: number;
  over25?: number;
  under25?: number;
  over25Goals?: number;
  under25Goals?: number;
  over35?: number;
  under35?: number;
  over35Goals?: number;
  under35Goals?: number;
  over45?: number;
  under45?: number;
  bttsYes?: number;
  bttsNo?: number;
  over25AndBttsYes?: number;
  under25AndBttsNo?: number;
  doubleChance1X?: number;
  doubleChanceX2?: number;
  doubleChance12?: number;
  drawNoBetHome?: number;
  drawNoBetAway?: number;
  cornersOver85?: number;
  cornersUnder85?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  over95Corners?: number;
  under95Corners?: number;
  cornersOver105?: number;
  cornersUnder105?: number;
  cardsOver25?: number;
  over25Cards?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  over35Cards?: number;
  cardsOver45?: number;
  over45Cards?: number;
  over55Cards?: number;
  asianHandicap?: Record<string, { home?: number; away?: number }>;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  asianHandicapLine?: number;
  allMarketLines?: Array<{
    marketCode: string;
    selection: string;
    decimalOdds: number;
    bookmaker?: string;
    observedAt?: string;
  }>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode: string;
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasOdds?: boolean;
  cornersCoveragePct?: number;
  cardsCoveragePct?: number;
  shotsCoveragePct?: number;
  sotCoveragePct?: number;
  refereeCoveragePct?: number;
  halfTimeCoveragePct?: number;
  hasReliableCorners?: boolean;
  hasReliableCards?: boolean;
  hasReliableShots?: boolean;
  hasReliableHalfTime?: boolean;
  hasReliableReferees?: boolean;
  disciplineRegime?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY' | string;
  sampleMatches?: number;
  [key: string]: any;
}

export interface FixtureGoalEvent {
  minute: number;
  extraTime?: number;
  teamId?: string;
  teamSide?: 'home' | 'away';
  scorerName?: string;
  assistName?: string;
  type?: string;
}

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeTeamMatchCount?: number;
  awayTeamMatchCount?: number;
  homeScoredLast5?: number[];
  homeConcededLast5?: number[];
  awayScoredLast5?: number[];
  awayConcededLast5?: number[];
  homeFormLast5?: string;
  awayFormLast5?: string;
  h2hMeetingsCount?: number;
  h2hSummary?: string;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  source?: string;
  sport?: Sport;
  competitionId: string;
  competition: Competition;
  season?: string;
  matchweek?: number | null;
  round?: string;
  kickoffTime: string;
  status: MatchStatus;
  statusDetail?: string;
  venue?: string;
  referee?: string | null;
  refereeName?: string | null;
  refereeAnnounced?: boolean;
  isDerby?: boolean;
  derbyName?: string;
  homeTeam: Team;
  awayTeam: Team;
  homeScore?: number | null;
  awayScore?: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  homeCorners?: number | null;
  awayCorners?: number | null;
  homeFirstHalfCorners?: number | null;
  awayFirstHalfCorners?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  goalEvents?: FixtureGoalEvent[];
  goalMinutes?: number[];
  homeGoalMinutes?: number[];
  awayGoalMinutes?: number[];
  odds?: VerifiedMatchOdds | null;
  serverStats?: FixtureServerStats;
  homeLineup?: TeamLineup;
  awayLineup?: TeamLineup;
  missingDataFlags?: MissingFactorFlag[];
  basketballStats?: {
    homeTeamStats?: NBATeamStats;
    awayTeamStats?: NBATeamStats;
    homeQuarterScores?: number[];
    awayQuarterScores?: number[];
    overtime?: boolean;
    projectedTotal?: number;
    projectedSpread?: number;
    projectedHomeScore?: number;
    projectedAwayScore?: number;
    [key: string]: any;
  };
  basketballMeta?: {
    league?: 'NBA' | 'NCAAB' | 'EUROLEAGUE';
    homeQuarterScores?: number[];
    awayQuarterScores?: number[];
    overtime?: boolean;
    homeStats?: NBATeamStats;
    awayStats?: NBATeamStats;
    projectedTotal?: number;
    projectedSpread?: number;
    [key: string]: any;
  };
  dataFreshness?: string;
  lineupConfirmed?: boolean;
  topPick?: MarketPrediction | null;
  predictions?: MarketPrediction[];
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionId?: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  refereeName?: string | null;
  refereeAvgCards?: number | null;
  refereeStrictnessIndex?: number | null;
  refereeMatchesCount?: number;
  sampleSizeMatches: number;
  homeMatchesCount?: number;
  awayMatchesCount?: number;
  daysSinceLastMatchHome?: number;
  daysSinceLastMatchAway?: number;
  lineupConfirmed?: boolean;
  keyPlayerOutHome?: boolean;
  keyPlayerOutAway?: boolean;
  isDerby?: boolean;
  weatherSeverity?: number;
  leagueAvgGoals?: number;
  leagueAvgCorners?: number;
  leagueAvgCards?: number;
  leagueCapabilities?: LeagueColumnCapabilities;
  odds?: VerifiedMatchOdds | null;
  stateTags?: StateTag[];
  uncertaintyScore?: number;
  standingsContext?: {
    homePosition?: number;
    awayPosition?: number;
    homePoints?: number;
    awayPoints?: number;
    homePointsFromTop?: number;
    homePointsFromRelegation?: number;
    awayPointsFromTop?: number;
    awayPointsFromRelegation?: number;
    totalTeams?: number;
    matchweek?: number;
    totalMatchweeks?: number;
    homeHasTitleStakes?: boolean;
    homeHasRelegationStakes?: boolean;
    awayHasTitleStakes?: boolean;
    awayHasRelegationStakes?: boolean;
    [key: string]: any;
  };
  h2hStats?: {
    meetingsCount: number;
    homeWins: number;
    draws: number;
    awayWins: number;
    avgTotalGoals?: number;
    avgTotalCorners?: number;
    avgTotalCards?: number;
    bttsRate?: number;
    over15Rate?: number;
    over25Rate?: number;
    over35Rate?: number;
    sameVenueMeetings?: number;
    recentMeetings?: Array<{
      date: string;
      homeTeam: string;
      awayTeam: string;
      homeScore: number;
      awayScore: number;
      corners?: number | null;
      cards?: number | null;
    }>;
  };
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'home' | 'away' | 'full_match' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span: number;
  band: string;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
}

export interface GoalRunsMeta {
  teamSide: 'home' | 'away' | 'either';
  teamName: string;
  targetGoals: number;
  conditionType: 'exact_goal_window' | 'consecutive_goals' | 'streak' | string;
  windowLength?: number;
  empiricalRate?: number;
  experimentalWarning: string;
}

export interface SubstituteOption {
  id?: string;
  marketCode: string;
  marketName: string;
  selection: string;
  probability: number;
  modelProbability?: number;
  varianceReductionPct: number;
  reason?: string;
}

export interface GoalMarginDistribution {
  homeBy3Plus: number;
  homeBy2: number;
  homeBy1: number;
  draw: number;
  awayBy1: number;
  awayBy2: number;
  awayBy3Plus: number;
}

export interface SimilarFixturesComparison {
  similarMatches: number;
  similarMatchesCount?: number;
  marketSampleSize?: number;
  marketHitRate: number;
  avgGoals?: number;
  avgCorners?: number;
  bttsRate?: number;
  over25Rate?: number;
  divergenceFromModel?: number;
  divergenceWarning?: string | null;
  ci95?: [number, number];
  summary: string;
}

export interface LiveStateStatus {
  matchStarted: boolean;
  matchFinished: boolean;
  outcomeDecided: boolean;
  liveSettlement?: SettlementStatus;
  progressLabel?: string;
  currentValue?: number | string;
  targetValue?: number | string;
  remainingNeeded?: number | string;
  minute?: number | null;
  statusText?: string;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  description?: string;
  label?: string;
  homeValue?: number | string | null;
  awayValue?: number | string | null;
  rawValue?: number | string | null;
  normalizedImpact?: number;
  weight?: number;
  shrinkageApplied?: number;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  available?: boolean;
  isMissing?: boolean;
  source?: string;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  label?: string;
  factorName?: string;
  category?: string;
  weight: number;
  contribution?: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription?: string;
  magnitude?: number;
  detail?: string;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  factorName?: string;
  label?: string;
  reason: string;
  impactOnUncertainty: string;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  severity?: 'info' | 'warning' | 'critical';
  uncertaintyPenalty?: number;
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
}

export interface SituationalPatternInsight {
  patternCode?: string;
  code?: string;
  name?: string;
  title?: string;
  description: string;
  sampleSize: number;
  empiricalRate?: number;
  shrunkHitRate?: number;
  leagueBaseline?: number;
  confidenceInterval95?: [number, number];
  lift: number;
  confidenceTier?: ConfidenceTier;
}

export interface PickEvidence {
  teamHistory?: {
    homeMatches: number;
    awayMatches: number;
    homeHitRate?: number;
    awayHitRate?: number;
    summary: string;
  };
  h2h?: {
    summary: string;
    weightApplied: number;
    meetingsCount?: number;
    resultsSummary?: string;
    sameVenueSummary?: string;
    avgTotalGoals?: number;
    avgTotalCorners?: number;
    avgTotalCards?: number;
    bttsRate?: number;
    over15Rate?: number;
    over25Rate?: number;
    over35Rate?: number;
    effectLine?: string;
    shrunkGoalDiff?: number;
    activeMode?: 'h2h' | 'league_baseline' | string;
  };
  referee?: {
    name?: string;
    announced: boolean;
    leagueBaseline: number;
    shrunkRate?: number;
    rawAvgCardsPerMatch?: number;
    shrunkCardsPerMatch?: number;
    explanation: string;
  };
  cardsEvidence?: {
    rawAvgCardsPerMatch?: number;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    refereeName?: string;
    refereeStrictness?: string;
    summary?: string;
    [key: string]: any;
  };
  derbyOrStakes?: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied: number;
  };
  lineupContext?: {
    status: 'confirmed' | 'pending' | 'unavailable';
    notes: string;
  };
  sampleSizes: {
    homeMatches: number;
    awayMatches: number;
    leagueMatches: number;
    walkForwardMatches: number;
    h2hMeetings?: number;
    refereeMatches?: number;
  };
  marketComparison?: {
    bookmaker?: string;
    odds?: number;
    demarginedProbability?: number;
    modelVsMarketDiff?: number;
    observedAt?: string;
    agreementLabel?: string;
  };
  situationalPatterns?: SituationalPatternInsight[];
  similarFixtures?: SimilarFixturesComparison;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warning';
  detail?: string;
}

export interface MarketBoardReason {
  marketCode: string;
  marketName: string;
  selection: string;
  calibratedProbability: number | null;
  reasonNotRecommended: string;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType | string;
  marketCategory: MarketCategory | string;
  selection: string;
  line?: number | null;
  probability?: number | null;
  calibratedProbability: number | null;
  rawProbability?: number | null;
  baseRate?: number | null;
  liftOverBaseRate?: number | null;
  confidenceTier?: ConfidenceTier | null;
  recommended: boolean;
  isTopPick: boolean;
  isValidated?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: string;
  h2hDelta?: number | null;
  h2hPromoted?: boolean;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  tierLocked?: boolean;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  probability: number;
  calibratedProbability?: number;
  confidenceTier: ConfidenceTier;
  reason?: string;
  checksPassed?: number | null;
  totalChecks?: number | null;
  isSpeculative?: boolean;
  isExperimental?: boolean;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory: boolean;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  resultsSummary?: string;
  sameVenueSummary?: string;
  effectLine?: string;
  conflictRiskLine?: string;
  activeMode?: 'h2h' | 'league_baseline' | string;
  summary?: string;
  recentMeetings?: Array<{
    date: string;
    homeTeam: string;
    awayTeam: string;
    homeScore: number;
    awayScore: number;
  }>;
  h2hProbWithH2H?: number | null;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  fixtureId?: string;
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
  headlineSelectionReason?: string;
  activePickMarketCode?: string;
  activePickMarketScope?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  activePickTier?: ConfidenceTier;
  reasoning: {
    headline?: string;
    summary?: string;
    supportingReasons?: string[];
    keySupportingFactors?: string[];
    counterarguments?: string[];
    dataLimitations?: string[];
    alternativeComparisons?: {
      alternative: string;
      modelProbability: number;
      reasonRejected: string;
    }[];
    sampleSize?: number;
    generatedAt?: string;
    [key: string]: any;
  };
  alternates: WrittenMatchAlternate[];
  marketBoard: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: any;
  recordedAt?: string;
  generatedAt: string;
  confidenceTier: ConfidenceTier;
  confidenceReason?: string;
  rawProbability?: number;
  calibratedProbability?: number;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  modeNotice?: string;
}

export interface MarketPrediction {
  id: string;
  fixtureId: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  line?: number | null;
  handicapLine?: number | null;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  rawProbability?: number;
  calibratedProbability?: number;
  baseRate?: number;
  liftOverBaseRate?: number;
  rankingScore?: number;
  marketOdds?: number | null;
  impliedProbability?: number | null;
  demarginedMarketProbability?: number | null;
  expectedValue?: number | null;
  edge?: number | null;
  confidenceTier: ConfidenceTier;
  modelConfidence?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  evidenceTier?: 'STRONG' | 'MODERATE' | 'WEAK';
  dataQualityScore?: number;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  uncertaintyBandWidth?: number;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  abstainReason?: string | null;
  sanityTripwire?: boolean;
  tripwireReason?: string | null;
  h2hConflictDetected?: boolean;
  headlineSelectionReason?: string;
  checksPassed?: number | null;
  totalChecks?: number | null;
  scorecardChecks?: Array<{
    name: string;
    passed: boolean;
    detail?: string;
  }>;
  stateTags?: StateTag[];
  lineupStatus?: 'confirmed' | 'pre-lineup' | 'unavailable' | 'unreleased_late';
  topFactorContributions?: FactorContribution[];
  correlationWarnings?: string[];
  alternativesRejected?: {
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }[];
  dataPoints?: { metricName: string; value: string | number }[];
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  writtenExplanation?: WrittenMatchExplanation;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  substituteOption?: SubstituteOption | null;
  fragilityScore?: number;
  fragilityFlags?: string[];
  goalMarginDistribution?: GoalMarginDistribution;
  settlementStatus?: SettlementStatus;
  actualStatValue?: string | number | null;
  lineComparisonText?: string | null;
  liveStateStatus?: LiveStateStatus;
  isBasketball?: boolean;
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  selection: string;
  period: MarketPeriod;
  line?: number;
  settlementRule: string;
  description?: string;
  isExperimental?: boolean;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: string;
  isStarter: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  rating?: number;
  status?: string;
}

export interface TeamLineup {
  teamId: string;
  teamName: string;
  formation: string;
  status: 'expected' | 'confirmed' | 'predicted';
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
  source?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamName: string;
  expectedFormation: string;
  confirmedFormation?: string;
  formationChanged: boolean;
  rotationCount: number;
  rotationsCount?: number;
  missingKeyPlayers: LineupPlayer[];
  surpriseStarters: LineupPlayer[];
  addedPlayers: LineupPlayer[];
  missingPlayers: LineupPlayer[];
  impactSummary: string[];
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'expected' | 'confirmed' | 'unavailable' | 'unreleased_late';
  isWithin30MinsOfKickoff: boolean;
  expectedReleaseTimeFormatted: string;
  home: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  away: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  combinedImpactSummary: string[];
  lastCheckedAt?: string;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  pickId?: string;
  revisionNumber: number;
  recordedAt: string;
  trigger?: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  label?: string;
  probability: number;
  odds?: number;
  confidenceTier?: ConfidenceTier;
  settlementStatus?: SettlementStatus;
  brierError?: number;
  lineupStatus?: 'confirmed' | 'pre-lineup';
  changeSummary: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  minProb?: number;
  maxProb?: number;
  expectedCalibrationError?: number;
}

export interface UserPreferences {
  defaultSport?: SportFilter;
  favoriteCompetitions?: string[];
  favoriteLeagues?: string[];
  oddsFormat?: 'decimal' | 'fractional' | 'american';
  timezone?: string;
  compactCards?: boolean;
  showSecondaryMarkets?: boolean;
  hideLowConfidence?: boolean;
  emailAlertsEnabled?: boolean;
  [key: string]: any;
}
