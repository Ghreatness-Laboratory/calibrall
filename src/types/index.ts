export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'SUSPENDED'
  | 'AWARDED'
  | string;

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoSource?: string;
  leagueCode?: string;
  attackRating?: number;
  defenseRating?: number;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  emblemUrl?: string;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive: boolean;
}

export interface VerifiedMatchOdds {
  matchId?: string;
  provider?: string;
  bookmaker: string;
  marketCode?: string;
  selection?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over25?: number;
  under25?: number;
  over15?: number;
  over35?: number;
  bttsYes?: number;
  bttsNo?: number;
  decimalOdds?: number;
  observedAt: string;
  source?: string;
  isLive?: boolean;
  snapshotType?: string;
}

export interface LeagueColumnCapabilities {
  competitionCode: string;
  hasHalfTimeScores: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasShots: boolean;
  hasShotsOnTarget: boolean;
  hasReferee: boolean;
  sampleMatchesCount: number;
  capabilitiesScore?: number;
}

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

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'corners'
  | 'bookings'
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
  | 'shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'team_shots_on_target';

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_GAME';

export type MarketCategory =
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
  | 'match_result'
  | 'half_time'
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'goal_bounds'
  | 'combos'
  | 'multi_goals'
  | 'goal_runs';

export type RiskTier = 'SAFE' | 'MODERATE' | 'HIGH_RISK' | 'LOW_VARIANCE' | 'ELEVATED_VARIANCE';
export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'SPECULATIVE' | 'INSUFFICIENT_DATA';
export type SettlementStatus = 'PENDING' | 'WON' | 'LOST' | 'VOID' | 'PUSH';
export type LiveStateStatus = 'PRE_MATCH' | 'LIVE' | 'PAUSED' | 'FINISHED' | 'UNKNOWN';

export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_SPECULATIVE'
  | 'UNQUALIFIED_NO_ODDS'
  | 'UNQUALIFIED_BELOW_MIN_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_INSUFFICIENT_EDGE'
  | 'ABSTAINED';

export interface MultiGoalsMeta {
  rangeLabel?: string;
  minGoals?: number;
  maxGoals?: number;
  side?: 'match' | 'home' | 'away';
  period?: 'REGULAR_TIME' | 'FIRST_HALF';
}

export interface GoalRunsMeta {
  teamSide?: 'home' | 'away';
  runLength?: number;
}

export interface ContextFactorMeasurement {
  code: FactorCode;
  name?: string;
  rawValue: number;
  normalizedScore: number;
  confidence: number;
  shrinkageApplied?: number;
  summary: string;
  missingData?: boolean;
  dataSource?: string;
}

export interface FactorContribution {
  code: FactorCode;
  name: string;
  weight: number;
  impactScore: number;
  direction: 'positive' | 'negative' | 'neutral';
  summary: string;
  shrinkageNote?: string;
}

export interface MissingFactorFlag {
  code: FactorCode;
  reason: string;
  penaltyApplied: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier: number;
  affectedMarkets: MarketCategory[];
  hypothesis: string;
}

export interface FixtureContext {
  fixtureId?: string;
  competitionCode: string;
  homeTeam: string;
  awayTeam: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXgAvg: number;
  awayXgAvg: number;
  homeCornersAvg: number;
  awayCornersAvg: number;
  homeCardsAvg: number;
  awayCardsAvg: number;
  homeShotsAvg?: number;
  awayShotsAvg?: number;
  homeSotAvg?: number;
  awaySotAvg?: number;
  leagueAvgGoals: number;
  leagueAvgCorners: number;
  leagueAvgCards: number;
  refereeName?: string;
  refereeAvgCards?: number;
  refereeSampleMatches?: number;
  isDerby?: boolean;
  derbyName?: string;
  stateTags?: StateTag[];
  homeFormLast5?: string;
  awayFormLast5?: string;
  homeDaysRest?: number;
  awayDaysRest?: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  dataCoverageScore: number;
  uncertaintyScore: number;
  lineupConfirmed?: boolean;
  homeMissingPlayers?: string[];
  awayMissingPlayers?: string[];
  leagueCapabilities?: LeagueColumnCapabilities;
  h2hMeetingsCount?: number;
  h2hMeetings?: any[];
  shotsModel?: any;
  isDataInsufficient?: boolean;
  dataInsufficientReason?: string;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  homeScore?: number | null;
  awayScore?: number | null;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore: number;
  dataCoverageScore: number;
  sampleMatchesCount: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  stateTags?: StateTag[];
  refereeName?: string;
  refereeAvgCards?: number;
  isDerby?: boolean;
  lineupConfirmed?: boolean;
  isDataInsufficient?: boolean;
  dataInsufficientReason?: string;
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  period: MarketPeriod;
  marketName: string;
  selection: string;
  line?: number;
  description?: string;
  settlementRule?: string;
}

export interface PredictionExplanation {
  headline: string;
  summary: string;
  supportingFacts: string[];
  factorContributions?: FactorContribution[];
  cautions?: string[];
  [key: string]: any;
}

export interface PickEvidence {
  summaryText?: string;
  keyStats?: string[];
  factorContributions?: FactorContribution[];
  h2hNote?: string;
  uncertaintyNote?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  period?: MarketPeriod;
  marketName: string;
  marketScopeLabel?: string;
  selection: string;
  line?: number | null;
  side?: 'home' | 'away' | 'match';
  modelProbability: number;
  rawModelProbability?: number;
  rawProbability?: number;
  calibratedProbability?: number;
  impliedProbability?: number | null;
  marketOdds?: number | null;
  fairOdds?: number;
  expectedValue?: number | null;
  edge?: number | null;
  confidenceTier: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  qualificationStatus?: QualificationStatus;
  settlementStatus?: SettlementStatus;
  settledAt?: string | null;
  actualOutcome?: string | null;
  isTopPick?: boolean;
  isRecommended?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  isValidated?: boolean;
  abstainReason?: string | null;
  sanityTripwire?: boolean;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string | null;
  h2hSupported?: boolean;
  bookmakerName?: string | null;
  oddsRecordedAt?: string | null;
  priceSource?: string | null;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  handicapType?: 'asian' | 'european' | string;
  checksPassed?: number;
  totalChecks?: number;
  uncertaintyBand?: number;
  modelVersion?: string;
  [key: string]: any;
}

export interface MarketBoardReason {
  code?: string;
  label: string;
  detail?: string;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScopeLabel?: string;
  optionType?: SupportedOptionType;
  marketCategory?: MarketCategory;
  selection: string;
  line?: number | null;
  calibratedProbability: number;
  rawProbability?: number;
  confidenceTier: ConfidenceTier;
  recommended: boolean;
  isTopPick?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason | string;
  bookmakerOdds?: number | null;
  bookmakerName?: string | null;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warning';
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScopeLabel?: string;
  selection: string;
  line?: number | null;
  calibratedProbability: number;
  confidenceTier: ConfidenceTier;
  reason?: string;
  marketOdds?: number | null;
  bookmakerName?: string | null;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  recentMeetings?: any[];
  summary?: string;
  conflictDetected?: boolean;
  conflictReason?: string | null;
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
  h2hPanel?: H2HPanelData;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  source?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  competitionCode?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  matchday?: number | null;
  venue?: string | null;
  referee?: string | null;
  homeScore?: number | null;
  awayScore?: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  homeCorners?: number | null;
  awayCorners?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  verifiedOdds?: VerifiedMatchOdds | null;
  oddsSnapshots?: VerifiedMatchOdds[];
  stats?: FixtureServerStats | null;
  context?: FixtureContext | null;
  predictions?: MarketPrediction[];
  topPick?: MarketPrediction | null;
  explanation?: WrittenMatchExplanation | null;
  lastCheckedAt?: string | null;
  dataFreshness?: string | null;
  isDemo?: boolean;
  [key: string]: any;
}

export interface FixtureProfile {
  archetype: string;
  label: string;
  description: string;
  expectedTempo?: 'low' | 'balanced' | 'high';
  dominanceSkew?: 'balanced' | 'home_heavy' | 'away_heavy';
}

export interface GoalMarginDistribution {
  favWinsBy1: number;
  favWinsBy2: number;
  favWinsBy3Plus: number;
  drawProb: number;
  underdogWinProb: number;
  under15Prob: number;
  exact2Prob: number;
  exact3Prob: number;
  over35Prob: number;
  fragilityScore?: number;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense: number;
  awayAttackVsHomeDefense: number;
  summary: string;
  edges?: string[];
}

export interface SituationalPatternInsight {
  tag?: StateTag | string;
  title: string;
  description: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  sampleSize?: number;
}

export interface SimilarFixturesComparison {
  sampleCount: number;
  avgTotalGoals: number;
  avgCorners: number;
  avgCards: number;
  bttsRate: number;
  over25Rate: number;
  homeWinRate: number;
  drawRate: number;
  awayWinRate: number;
  summary: string;
}

export interface SubstituteOption {
  marketCode: string;
  marketName: string;
  selection: string;
  calibratedProbability: number;
  confidenceTier: ConfidenceTier;
  reason: string;
}

export interface PlayerContribution {
  playerId: string;
  playerName: string;
  team: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  minutesPlayed: number;
  goals: number;
  assists: number;
  xG: number;
  goalShare: number;
  isPenaltyTaker: boolean;
  isCornerTaker: boolean;
  status: 'confirmed_starter' | 'bench' | 'injured' | 'suspended' | 'doubtful' | string;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  count: number;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber?: number;
  isStarter: boolean;
  isCaptain?: boolean;
  isKeyPlayer?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  isConfirmed: boolean;
  label: string;
  updatedAt?: string;
}

export interface LineupComparison {
  homeChangesCount: number;
  awayChangesCount: number;
  homeFormationChanged: boolean;
  awayFormationChanged: boolean;
  missingKeyPlayers: {
    team: 'home' | 'away';
    playerName: string;
    role?: string;
  }[];
  impactLevel: 'none' | 'minor' | 'significant';
  notes: string[];
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'pre_lineup' | 'confirmed' | 'unavailable';
  statusLabel: string;
  expectedReleaseTimeFormatted?: string;
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  comparison?: LineupComparison | null;
  lastPolledAt?: string;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  revisionNumber: number;
  recordedAt: string;
  marketCode: string;
  selection: string;
  probability: number;
  lineupStatus: 'pre-lineup' | 'confirmed';
  changeSummary: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
}

export interface NBATeamStats {
  teamAbbr: string;
  teamName: string;
  season: string;
  offRating: number;
  defRating: number;
  pace: number;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  homeOffRating?: number;
  homeDefRating?: number;
  awayOffRating?: number;
  awayDefRating?: number;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: MarketCategory[];
  preferredOptionTypes: SupportedOptionType[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
  [key: string]: any;
}
