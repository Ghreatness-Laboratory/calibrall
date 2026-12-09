// Domain types for Calibrall

export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'HALFTIME'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'ABANDONED'
  | 'CANCELED'
  | 'CANCELLED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | 'SPECULATIVE';
export type ModelConfidence =
  | 'VERY_HIGH'
  | 'HIGH'
  | 'MODERATE'
  | 'MEDIUM'
  | 'LOW'
  | 'SPECULATIVE';
export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'ABSTAINED'
  | 'DISQUALIFIED'
  | 'LOW_COVERAGE'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'NO_RECOMMENDATION';
export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_GAME' | string;

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'draw_no_bet'
  | 'handicap'
  | 'goal_bounds'
  | 'combos'
  | 'multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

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

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive';

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  aliases?: string[];
  sortOrder?: number;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  logoSource?: string;
  competitionCode?: string;
  competitionId?: string;
  canonicalId?: string;
  canonicalName?: string;
  providerTeamId?: string | number;
  storedMatchCount?: number;
  daysSinceLastMatch?: number;
  matchesInLast120Days?: number;
  lastMatchDate?: string;
  hasRealTeamStrength?: boolean;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  recentForm?: ('W' | 'D' | 'L')[] | string;
  isPromoted?: boolean;
}

export interface VerifiedMatchOdds {
  provider?: string;
  bookmaker?: string;
  bookmakerName?: string;
  fetchedAt?: string;
  timestamp?: string;
  isRealOdds?: boolean;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over25?: number;
  under25?: number;
  over15?: number;
  under15?: number;
  over35?: number;
  under35?: number;
  bttsYes?: number;
  bttsNo?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  sentiment?: 'positive' | 'negative' | 'neutral';
  factorCode?: string;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below probability threshold'
  | 'stale data'
  | 'missing league capability'
  | 'conflict detected'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType | string;
  marketCategory: MarketCategory | string;
  selection: string;
  calibratedProbability: number | null;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  h2hDelta?: number;
  h2hPromoted?: boolean;
  confidenceTier?: ConfidenceTier;
  line?: number;
  isValidated?: boolean;
  odds?: number | null;
  bookmaker?: string | null;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory: boolean;
  resultsSummary: string;
  sameVenueSummary?: string;
  avgTotalGoals: number | null;
  avgTotalCorners: number | null;
  avgTotalCards: number | null;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  weightStrength: 'none' | 'low' | 'moderate' | 'strong' | string;
  effectLine: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  activeMode?: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  recentMeetings?: Array<{
    date?: string;
    homeTeam?: string;
    awayTeam?: string;
    homeGoals?: number;
    awayGoals?: number;
    competitionCode?: string;
  }>;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability: number;
  confidenceTier?: ConfidenceTier;
  odds?: number;
  bookmaker?: string;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reason?: string;
  line?: number;
  period?: MarketPeriod;
  side?: 'home' | 'away' | 'match';
  multiGoalsMeta?: MultiGoalsMeta;
  checksPassed?: number;
  totalChecks?: number;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    activeMode: 'baseline' | 'h2h';
    baselineHeadline?: string;
    h2hHeadline?: string;
    changedByH2H: boolean;
    meetingsCount: number;
  };
  headlineSelectionReason?: string;
  activePickMarketCode?: string;
  activePickMarketScope?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  activePickTier?: ConfidenceTier;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  rawProbability?: number;
  calibratedProbability?: number;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  modelVersion?: string;
  tierLocked?: boolean;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  competitionId?: string;
  competition: Competition;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number;
  matchday?: number;
  venue?: string;
  referee?: string;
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
  goalEvents?: any[];
  odds?: VerifiedMatchOdds | null;
  verifiedOdds?: VerifiedMatchOdds | null;
  basketballStats?: any;
  writtenExplanation?: WrittenMatchExplanation;
  providerId?: string;
  providerName?: string;
  source?: string;
  fetchTime?: string;
  updatedAt?: string;
  season?: string;
  stage?: string;
  round?: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  variant?: string;
  scope?: 'home' | 'away' | 'first_half' | 'full_match';
  span?: number;
  band?: string;
  minGoals: number;
  maxGoals: number;
  exact?: number;
  isRange?: boolean;
  isExact?: boolean;
  side?: 'home' | 'away' | 'match';
  period?: 'FT' | '1H' | '2H' | string;
  last10Hits?: number;
  last10Total?: number;
  expectedTotalGoals?: number;
}

export interface GoalRunsMeta {
  variant?: string;
  team?: 'home' | 'away';
  threshold?: number;
  unansweredCount?: number;
  targetSide?: 'home' | 'away' | 'either';
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  calibratedProb?: number;
  pHomeGoal?: number;
  assumptionNote?: string;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  hasGoals?: boolean;
  hasHalfTimeScores?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasXg?: boolean;
  hasReferees?: boolean;
  hasOdds?: boolean;
  tier?: number;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  available?: boolean;
  isMeasured?: boolean;
  isMissing?: boolean;
  coverage?: number;
  rawSignal?: number;
  shrunkSignal?: number;
  shrinkageApplied?: number;
  summary?: string;
  dataPointsCount?: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName?: string;
  weight: number;
  direction: 'positive' | 'negative' | 'neutral' | string;
  magnitude: number;
  impactDescription?: string;
  ablationGainBrier?: number;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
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
  fixtureId: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  competitionName?: string;
  kickoffTime?: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  expectedCards?: number;
  refereeName?: string;
  refereeAvgCards?: number;
  homeRestDays?: number;
  awayRestDays?: number;
  sampleMatchesHome?: number;
  sampleMatchesAway?: number;
  dataCoverageScore?: number;
  uncertaintyScore?: number;
  lineupConfirmed?: boolean;
  stateTags?: StateTag[];
  odds?: VerifiedMatchOdds | null;
  verifiedOdds?: VerifiedMatchOdds | null;
  leagueCapabilities?: LeagueColumnCapabilities;
  h2hMeetingsCount?: number;
  h2hAvgTotalGoals?: number;
  h2hHistory?: any[];
  factors?: Record<string, any>;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  id?: string;
  predictionId?: string;
  headline?: string;
  summary: string;
  keyReasons?: string[];
  keySupportingFactors?: string[];
  counterarguments?: string[];
  dataLimitations?: string[];
  alternativeComparisons?: any[];
  whyRankedAboveAlternatives?: string;
  modelType?: string;
  riskWarnings?: string[];
  dataEvidence?: string[];
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName: string;
  selection: string;
  probability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  optionType: SupportedOptionType | string;
  reason?: string;
  varianceReduction?: number;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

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
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefenseScore?: number;
  awayAttackVsHomeDefenseScore?: number;
  homeScoringReliability?: number;
  awayScoringReliability?: number;
  homeXgOverperformanceShrunk?: number;
  awayXgOverperformanceShrunk?: number;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  summary: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleSize: number;
  observedRate?: number;
  observedHitRate?: number;
  baselineRate?: number;
  leagueBaseline?: number;
  shrunkRate?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  relevantMarkets?: MarketCategory[];
  [key: string]: any;
}

export type PickEvidence = Record<string, any>;

export interface SimilarFixturesComparison {
  sampleSize?: number;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  bttsRate?: number;
  over25Rate?: number;
  examples?: any[];
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  side?: 'home' | 'away' | 'match';
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  rawProbability?: number;
  impliedProbability?: number;
  odds?: number;
  marketOdds?: number;
  bookmaker?: string;
  priceSource?: string;
  expectedValue?: number;
  edge?: number;
  confidence?: ModelConfidence;
  modelConfidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus?: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isRecommended?: boolean;
  isValidated?: boolean;
  isExperimental?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  uncertaintySpread?: number;
  headlineSelectionReason?: string;
  evidenceTier?: string;
  dataQualityScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  liveStateStatus?: LiveStateStatus;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  plainEnglishReason?: string;
  explanation?: PredictionExplanation;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string;
  lineComparisonText?: string;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  h2hPromotedForMarket?: boolean;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  fragilityScore?: number;
  fragilityFlags?: string[];
  substitutes?: SubstituteOption[];
  evidence?: Record<string, any>;
  dataPoints?: Array<{ metricName: string; value: string | number; benchmark?: string | number }>;
  factorContributions?: FactorContribution[];
  topFactorContributions?: FactorContribution[];
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  description?: string;
  settlementRule?: string;
  supportedLines?: number[];
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: string;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation?: string;
  isConfirmed?: boolean;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  goalkeeper?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  rotationsCount?: number;
  rotationCount?: number;
  formationChanged: boolean;
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  missingPlayers: LineupPlayer[];
  addedPlayers: LineupPlayer[];
  impactSummary: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'pending' | 'confirmed' | 'unreleased_late';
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
}

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber: number;
  timestamp?: string;
  recordedAt?: string;
  kickoffTime?: string;
  lineupStatus: 'pre-lineup' | 'confirmed' | string;
  marketCode: string;
  marketName?: string;
  selection: string;
  label?: string;
  probability: number;
  odds?: number;
  confidenceTier?: ConfidenceTier;
  changeSummary: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: 'PENDING' | 'GRADED' | string;
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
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
  status: string;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  abbreviation: string;
  name?: string;
  season?: string;
  conference?: 'East' | 'West' | string;
  division?: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  pace?: number;
  avgPointsFor?: number;
  avgPointsAgainst?: number;
  homeOffensiveEfficiency?: number;
  awayOffensiveEfficiency?: number;
  sampleGames?: number;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  bucketLabel?: string;
  predictedProb?: number;
  observedRate?: number;
  brierScore?: number;
  minProb?: number;
  maxProb?: number;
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
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: string[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
}
