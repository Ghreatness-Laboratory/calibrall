export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'AWARDED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'LOST'
  | 'VOID'
  | 'PUSH'
  | 'HALF_WON'
  | 'HALF_LOST'
  | 'AWAITING_GOAL_DATA';

export interface LiveStateStatus {
  isLive: boolean;
  minute?: number;
  homeScore?: number;
  awayScore?: number;
  homeRedCards: number;
  awayRedCards: number;
  isSupersededByRedCard: boolean;
  statusNotice: string;
}
export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | 'low'
  | 'medium'
  | 'high';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'MEDIUM' | 'LOW';
export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'NO_RECOMMENDATION'
  | 'ABSTAINED'
  | 'NOT_QUALIFIED'
  | 'DISABLED';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_TIME'
  | 'FULL_GAME';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'half_time'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
  | 'combos'
  | 'correct_score'
  | 'basketball'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'win_draw_combo'
  | 'double_chance'
  | 'over_under_goals'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'both_teams_to_score'
  | 'corners'
  | 'corner_handicap'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'highest_scoring_half'
  | 'first_half_goals'
  | 'second_half_result'
  | 'shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'team_shots_on_target'
  | 'asian_handicap'
  | 'european_handicap'
  | 'draw_no_bet'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'schedule_fatigue'
  | 'tactical_matchup'
  | 'referee_rules'
  | 'environment'
  | 'head_to_head'
  | 'managerial_changes'
  | 'market_signals';

export type StateTag =
  | 'high-stakes'
  | 'derby'
  | 'dead-rubber'
  | 'fixture-congested'
  | 'key-absences'
  | 'new-manager'
  | 'low-sample'
  | 'lineup-unconfirmed'
  | 'wing-heavy'
  | 'slow-starter'
  | 'high-fatigue';

export interface Team {
  id: string;
  providerTeamId?: string;
  name: string;
  shortName: string;
  tla: string;
  crestUrl: string;
  fallbackCrestUrl?: string;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  emblemUrl: string;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive: boolean;
  sport?: Sport;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  source?: string;
  bookmaker?: string;
  observedAt?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over25?: number;
  under25?: number;
  over15?: number;
  under15?: number;
  bttsYes?: number;
  bttsNo?: number;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  competitionId: string;
  competition: Competition;
  seasonYear?: string;
  sport?: Sport;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  matchday?: number;
  status: MatchStatus;
  homeScore: number | null;
  awayScore: number | null;
  htHomeScore?: number | null;
  htAwayScore?: number | null;
  venue?: string;
  referee?: string | null;
  dataFreshness?: string;
  verifiedOdds?: VerifiedMatchOdds | null;
  basketballStats?: Record<string, any>;
  predictionSummary?: Record<string, any>;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeTeamMatches?: number;
  awayTeamMatches?: number;
  homeForm?: string;
  awayForm?: string;
  homeGoalsForAvg?: number;
  homeGoalsAgainstAvg?: number;
  awayGoalsForAvg?: number;
  awayGoalsAgainstAvg?: number;
  homeCornersAvg?: number;
  awayCornersAvg?: number;
  homeCardsAvg?: number;
  awayCardsAvg?: number;
  homeShotsAvg?: number;
  awayShotsAvg?: number;
  homeSotAvg?: number;
  awaySotAvg?: number;
  lastUpdated?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  leagueCode?: string;
  competitionCode?: string;
  leagueGroup: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasSot?: boolean;
  hasLineups?: boolean;
  hasReferee?: boolean;
  hasAsianHandicapPrices?: boolean;
  hasTeamShots?: boolean;
  hasTeamSot?: boolean;
  [key: string]: any;
}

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
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  competitionCode: string;
  competitionId?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  homeSampleSize?: number;
  awaySampleSize?: number;
  stateTags?: StateTag[];
  leagueCapabilities?: LeagueColumnCapabilities;
  h2hPanel?: H2HPanelData;
  verifiedOdds?: VerifiedMatchOdds | null;
  referee?: string | null;
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  selection: string;
  period: MarketPeriod;
  line?: number | null;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'home' | 'away' | 'first_half' | 'full_match';
  minGoals: number;
  maxGoals: number;
  span: number;
  band: string;
  expectedTotalGoals: number;
  last10Hits?: number;
  last10Total?: number;
  min?: number;
  max?: number;
  label?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  streakLength: 2 | 3;
  outcome: 'YES' | 'NO' | string;
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal: number;
  streakProb: number;
  calibratedProb: number;
  assumptionNote: string;
  targetGoals?: number;
  exact?: boolean;
  scope?: 'match' | 'home' | 'away';
  [key: string]: any;
}

export interface PickEvidence {
  sampleMatchesCount?: number;
  h2h?: {
    summary?: string;
    weightApplied: number;
    meetings?: number;
    [key: string]: any;
  };
  derby?: {
    isDerby?: boolean;
    name?: string;
    cardsMultiplierApplied: number;
    [key: string]: any;
  };
  walkForwardValidation?: {
    matches?: number;
    hitRate?: number;
    brierScore?: number;
    ci95Lower: number;
    ci95Upper: number;
    allowed: boolean;
    [key: string]: any;
  };
  baseRate?: number;
  liftOverBaseRate?: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName?: string;
  category?: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  magnitude?: number;
  weight?: number;
  explanation?: string;
  isAvailable?: boolean;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category: string;
  homeValue?: string | number;
  awayValue?: string | number;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  reason: string;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier: number;
  affectedMarkets: MarketCategory[];
  hypothesis: string;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketScope?: string;
  side?: 'home' | 'away' | 'match';
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  handicapLine?: number;
  marketName: string;
  selection: string;
  line?: number | null;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  modelConfidence?: ModelConfidence | string;
  qualificationStatus?: QualificationStatus;
  settlementStatus?: SettlementStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isRecommended?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  abstainReason?: string;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  impliedProbability?: number | null;
  decimalOdds?: number | null;
  bookmakerOdds?: number | null;
  marketOdds?: number | null;
  priceSource?: string | null;
  expectedValue?: number | null;
  edge?: number | null;
  baseRate?: number | null;
  liftOverBaseRate?: number | null;
  uncertaintySpread?: number | null;
  evidenceTier?: string;
  dataQualityScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  topFactorContributions?: FactorContribution[];
  evidence?: PickEvidence;
  h2hWeightApplied?: number | null;
  h2hDelta?: number | null;
  baselineProbabilityWithoutH2H?: number | null;
  h2hAdjustedProbability?: number | null;
  factors?: FactorContribution[];
  scorecard?: Record<string, any>;
  [key: string]: any;
}

export interface PredictionExplanation {
  id?: string;
  predictionId?: string;
  headline?: string;
  summary: string;
  keyDrivers?: string[];
  keySupportingFactors?: string[];
  counterarguments?: string[];
  dataLimitations?: string[];
  alternativeComparisons?: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }>;
  whyRankedAboveAlternatives?: string;
  modelType?: string;
  sampleSize?: number;
  generatedAt?: string;
  cautionNotes?: string[];
  [key: string]: any;
}

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive';

export interface GoalMarginDistribution {
  favWinsBy1Prob: number;
  favWinsBy2Prob: number;
  favWinsBy3PlusProb: number;
  drawProb: number;
  underdogWinProb: number;
  totalGoalsDist: {
    under15Prob: number;
    exact2Prob: number;
    exact3Prob: number;
    over35Prob: number;
  };
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeScoringReliability: number;
  awayScoringReliability: number;
  homeXgOverperformanceShrunk: number;
  awayXgOverperformanceShrunk: number;
  homeScorerDependence: number;
  awayScorerDependence: number;
  homeKeyAttackerStatus: string;
  awayKeyAttackerStatus: string;
  homeDefensiveAbsences: boolean;
  awayDefensiveAbsences: boolean;
  matchupAdvantageScore: number;
  summary: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  name?: string;
  category?: string;
  tag?: StateTag | string;
  title?: string;
  description: string;
  sampleSize?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval?: [number, number];
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  similarMatchesCount?: number;
  similarMatches: Array<{
    fixtureName: string;
    date: string;
    score: string;
    similarityScore: number;
    [key: string]: any;
  }>;
  marketHitRate: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  sampleSize?: number;
  matches?: Array<Record<string, any>>;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode?: string;
  marketName: string;
  selection: string;
  modelProbability: number;
  calibratedProbability?: number;
  varianceReductionPct?: number;
  edgeOverBaseline?: number;
  odds?: number;
  riskReduction?: number;
  reason?: string;
  reasonForSwap?: string;
  [key: string]: any;
}

export interface H2HPanelData {
  totalMeetings?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  meetingsCount?: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  resultsSummary?: string;
  sameVenueSummary?: string;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  recentMeetings?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral';
  detail?: string;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  calibratedProbability: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  calibratedProbability?: number;
  probability?: number;
  confidenceTier: ConfidenceTier;
  oneLineWhy?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  headlineSelectionReason?: string;
  activePickMarketCode?: string;
  activePickMarketScope?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  activePickTier?: ConfidenceTier;
  reasoning?: Record<string, any>;
  alternates: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  generatedAt?: string;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  rawProbability?: number;
  calibratedProbability?: number;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId?: string;
  playerName?: string;
  position?: string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation: string;
  status?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  isConfirmed?: boolean;
  fetchedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  rotationsCount?: number;
  rotationCount?: number;
  formationChanged: boolean;
  expectedFormation?: string;
  confirmedFormation?: string;
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  playersOut?: LineupPlayer[];
  playersIn?: LineupPlayer[];
  impactSummary: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'expected_only' | 'confirmed' | 'unreleased_late' | string;
  expectedReleaseTimeFormatted: string;
  isWithin30MinsOfKickoff: boolean;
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
  anyKeyPlayerOut: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired: boolean;
  impactSummaries: string[];
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  recordedAt?: string;
  kickoffTime?: string;
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  odds?: number;
  lineupStatus?: string;
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
  previousPick?: string;
  revisedPick?: string;
  reason?: string;
  revisedAt?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  binStart?: number;
  binEnd?: number;
  count?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference?: string;
  division?: string;
  teamAbbr?: string;
  name?: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: string[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
  [key: string]: any;
}
