export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = ConfidenceTier | 'SAFE' | 'MODERATE' | 'RISKY' | 'HIGH_RISK' | 'LONGSHOT' | 'SPECULATIVE';
export type ModelConfidence = 'HIGH' | 'MEDIUM' | 'MODERATE' | 'LOW' | 'VERY_HIGH';
export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED_VALUE'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'NO_RECOMMENDATION'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'ABSTAINED'
  | 'SUPPRESSED'
  | 'EXPERIMENTAL';

export type MarketPeriod = 'REGULAR_TIME' | 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_GAME';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'corners'
  | 'bookings'
  | 'shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'team_shots_on_target'
  | 'highest_scoring_half'
  | 'first_half_goals'
  | 'second_half_result'
  | 'draw_no_bet'
  | 'asian_handicap'
  | 'european_handicap'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'corner_handicap'
  | 'team_bookings'
  | 'booking_points'
  | 'win_draw_combo'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type MarketCategory =
  | 'match_result'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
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
  | 'combos';

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'rest_fatigue'
  | 'schedule_fatigue'
  | 'tactical_matchup'
  | 'referee_profile'
  | 'referee_rules'
  | 'weather_pitch'
  | 'environment'
  | 'h2h_history'
  | 'manager_style'
  | 'market_odds'
  | string;

export type StateTag =
  | 'HIGH_TEMPO'
  | 'LOW_TEMPO'
  | 'MISMATCH'
  | 'PARITY'
  | 'DERBY'
  | 'ROTATION_RISK'
  | 'CONGESTED'
  | 'LOW_COVERAGE'
  | 'STALE_DATA'
  | 'INJURY_CRISIS'
  | 'STRICT_REFEREE'
  | 'LENIENT_REFEREE'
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
  | 'high-fatigue'
  | string;

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'experimental'
  | 'below threshold'
  | 'missing odds'
  | 'gated'
  | string;

export type FixtureProfile = string;

export interface MarketDefinition {
  marketCode: string;
  marketName: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  period: MarketPeriod;
  line?: number;
  selection?: string;
  settlementRule?: string;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl?: string;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface Team {
  id: string;
  providerTeamId?: number | string | null;
  competitionId?: string;
  name: string;
  shortName: string;
  tla: string;
  crestUrl: string;
  fallbackCrestUrl?: string;
  competitionCode?: string;
  sport?: Sport;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  provider?: string;
  bookmaker?: string;
  observedAt?: string;
  fetchedAt?: string;
  source?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15?: number;
  under15?: number;
  over25?: number;
  under25?: number;
  over35?: number;
  under35?: number;
  bttsYes?: number;
  bttsNo?: number;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  label?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  calibratedProb?: number;
  [key: string]: any;
}

export interface PickEvidence {
  marketCode?: string;
  label?: string;
  value?: string;
  sampleSizes?: any;
  referee?: any;
  walkForwardValidation?: any;
  whyLineChosen?: string;
  fittedStrengths?: any;
  expectedValue?: any;
  deviggedMarketProb?: any;
  derby?: any;
  h2h?: any;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  value?: number;
  standardizedScore?: number;
  weight?: number;
  shrinkage?: number;
  shrinkageApplied?: number;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  description?: string;
  note?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  impact?: number;
  weight?: number;
  magnitude?: number;
  direction: 'positive' | 'negative' | 'neutral';
  description?: string;
  impactDescription?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  factorName?: string;
  reason?: string;
  uncertaintyPenalty?: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description?: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: Array<MarketCategory | string>;
  hypothesis?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasReferee?: boolean;
  hasAsianHandicapPrices?: boolean;
  hasShots?: boolean;
  hasSot?: boolean;
  hasHalfTime?: boolean;
  hasOdds?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  [key: string]: any;
}

export interface GoalMarginDistribution {
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  [key: string]: any;
}

export interface PlayerContribution {
  [key: string]: any;
}

export interface SituationalPatternInsight {
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  [key: string]: any;
}

export interface SubstituteOption {
  [key: string]: any;
}

export interface H2HPanelData {
  [key: string]: any;
}

export interface PredictionExplanation {
  id?: string;
  predictionId?: string;
  headline?: string;
  summary: string;
  drivers?: string[];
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
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  direction?: 'up' | 'down' | 'neutral';
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability: number;
  calibratedProbability?: number;
  modelProbability?: number;
  confidenceTier: ConfidenceTier;
  tier?: ConfidenceTier;
  reason?: string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability?: number;
  calibratedProbability?: number | null;
  modelProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  marketOdds?: number | null;
  demarginedMarketProbability?: number | null;
  line?: number;
  isValidated?: boolean;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
  headlineSelectionReason?: string;
  activePickMarketCode?: string;
  activePickMarketScope?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  activePickTier?: ConfidenceTier;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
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

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  period: MarketPeriod;
  selection: string;
  line?: number;
  handicapLine?: number | null;
  modelProbability: number;
  calibratedProbability?: number;
  rawProbability?: number;
  rawModelProbability?: number;
  impliedProbability?: number;
  demarginedMarketProbability?: number | null;
  edge?: number;
  expectedValue?: number;
  marketOdds?: number | null;
  priceSource?: string;
  confidence?: ModelConfidence;
  modelConfidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  isTopPick?: boolean;
  isRecommended?: boolean;
  isExperimental?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  evidence?: PickEvidence;
  rankScore?: number;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  uncertaintyScore?: number;
  uncertaintySpread?: number;
  dataCoverageScore?: number;
  settlementStatus?: SettlementStatus;
  actualStatValue?: string | number | null;
  lineComparisonText?: string | null;
  liveStateStatus?: LiveStateStatus;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  pickEvidence?: PickEvidence;
  explanation?: PredictionExplanation;
  factors?: FactorContribution[];
  [key: string]: any;
}

export interface FixtureServerStats {
  homeMatchesCount?: number;
  awayMatchesCount?: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixture?: Fixture;
  fixtureId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  competitionCode?: string;
  competitionName?: string;
  kickoffTime?: string;
  homeExpectedGoals?: number;
  awayExpectedGoals?: number;
  homeXg?: number;
  awayXg?: number;
  homeExpectedCorners?: number;
  awayExpectedCorners?: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  homeExpectedCards?: number;
  awayExpectedCards?: number;
  expectedCards?: number;
  homeMatchesCount?: number;
  awayMatchesCount?: number;
  sampleSizeMatches?: number;
  dataCoverageScore: number | null;
  uncertaintyScore: number | null;
  isDerby?: boolean;
  referee?: string | null;
  refereeName?: string | null;
  refereeAvgCards?: number | null;
  stateTags?: StateTag[];
  capabilities?: LeagueColumnCapabilities;
  verifiedOdds?: VerifiedMatchOdds | null;
  noRecommendationReason?: string;
  h2h?: H2HPanelData;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  sport?: Sport;
  competitionId: string;
  competitionCode?: string;
  competitionName?: string;
  competition?: Competition;
  season?: string;
  seasonYear?: string;
  matchday?: number | null;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number | null;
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
  venue?: string | null;
  referee?: string | null;
  source?: string;
  licence?: string;
  dataFreshness?: string;
  lastCheckedAt?: string;
  verifiedOdds?: VerifiedMatchOdds | null;
  serverStats?: FixtureServerStats;
  writtenExplanation?: WrittenMatchExplanation;
  lineupState?: FixtureLineupState;
  basketballStats?: any;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId?: string;
  playerName?: string;
  name?: string;
  position?: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isCaptain?: boolean;
  isKeyPlayer?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId: string;
  teamName: string;
  formation?: string;
  status?: string;
  isConfirmed?: boolean;
  source?: string;
  updatedAt?: string;
  fetchedAt?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  rotationsCount?: number;
  rotationCount?: number;
  formationChanged: boolean;
  missingKeyPlayers: Array<string | LineupPlayer>;
  surpriseStarters?: Array<string | LineupPlayer>;
  addedPlayers?: Array<string | LineupPlayer>;
  missingPlayers?: Array<string | LineupPlayer>;
  impactSummary?: string[];
  summary?: string;
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'EXPECTED' | 'CONFIRMED' | 'NOT_RELEASED' | 'UNAVAILABLE' | string;
  statusLabel?: string;
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  homeComparison?: LineupComparison;
  awayComparison?: LineupComparison;
  needsReview?: boolean;
  reviewReason?: string;
  confirmedAt?: string | null;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  timestamp?: string;
  recordedAt?: string;
  kickoffTime?: string;
  previousSelection?: string;
  newSelection?: string;
  reason?: string;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation?: string;
  conference?: 'East' | 'West' | string;
  division?: string;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  possessions?: number;
  pace?: number;
  offensiveRating?: number;
  defensiveRating?: number;
  avgPointsFor?: number;
  avgPointsAgainst?: number;
  homePtsPerGame?: number;
  awayPtsPerGame?: number;
  gamesPlayed?: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
}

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

export interface UserPreferences {
  theme?: 'dark' | 'light' | 'system';
  monochrome?: boolean;
  defaultSport?: SportFilter;
  [key: string]: any;
}
