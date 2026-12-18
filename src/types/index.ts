export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | 'football' | 'basketball';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | string;
export type RiskTier = 'Low' | 'Medium' | 'High' | string;

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_LOW_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'NO_RECOMMENDATION'
  | string;

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'LOST'
  | 'PUSH'
  | 'VOID'
  | string;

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
  | 'team_totals'
  | string;

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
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
  | 'draw_no_bet'
  | 'handicap'
  | 'goal_bounds'
  | 'combos'
  | 'multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
  | 'total_goals_range'
  | string;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | string;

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
  | 'low-sample'
  | 'lineup-unconfirmed'
  | 'derby'
  | 'high-stakes'
  | 'dead-rubber'
  | 'key-absences'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'weather-impact'
  | 'new-manager'
  | 'high-uncertainty'
  | 'odds-drift'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  tla: string;
  crestUrl: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  leagueCode?: string;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  provider?: string;
  bookmaker?: string;
  observedAt?: string | null;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15Goals?: number;
  under15Goals?: number;
  over25Goals?: number;
  under25Goals?: number;
  over35Goals?: number;
  under35Goals?: number;
  bttsYes?: number;
  bttsNo?: number;
  dc1X?: number;
  dcX2?: number;
  dc12?: number;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  homeAttackRating?: number;
  homeDefenseRating?: number;
  awayAttackRating?: number;
  awayDefenseRating?: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  sampleSizeMatches: number;
  dataCoverageScore: number | null;
  uncertaintyScore: number | null;
  lineupConfirmed?: boolean;
  stateTags?: StateTag[];
  recentFormHome?: any;
  recentFormAway?: any;
  rollingCardsBaseline?: {
    avgTotalCards: number;
    avgTeamCards: number;
    o25Rate: number;
    o35Rate: number;
    o45Rate: number;
    o55Rate: number;
    homeO15Rate: number;
    homeO25Rate: number;
    awayO15Rate: number;
    awayO25Rate: number;
  };
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'home' | 'away' | 'first_half' | 'full_match';
  minGoals: number;
  maxGoals: number;
  bandLabel?: string;
  calibratedProb?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  kind?: string;
  minGoals?: number;
  threshold?: number;
  targetTeam?: 'home' | 'away' | 'match';
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  calibratedProb?: number;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  optionType: SupportedOptionType;
  category: MarketCategory;
  name: string;
  period: MarketPeriod;
  line?: number;
  side?: 'home' | 'away' | 'match';
  settlementRule?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary: string;
  keyReasons?: string[];
  modelDrivers?: Array<{ label: string; value: string; impact?: string }>;
  riskNote?: string;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'neutral' | 'positive' | 'caution';
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market'
  | 'uncertainty cap'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketCategory: MarketCategory;
  optionType?: SupportedOptionType;
  marketName: string;
  marketScope?: string;
  selection: string;
  line?: number | null;
  side?: 'home' | 'away' | 'match';
  modelProbability?: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  marketOdds?: number | null;
  impliedProbability?: number | null;
  expectedValue?: number | null;
  rankingScore?: number | null;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketCategory?: MarketCategory;
  optionType?: SupportedOptionType;
  marketName?: string;
  marketScope?: string;
  selection: string;
  line?: number | null;
  probability: number;
  calibratedProbability?: number;
  confidenceTier: ConfidenceTier;
  reason?: string;
  marketOdds?: number | null;
  expectedValue?: number | null;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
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
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  [key: string]: any;
}

export interface PickEvidence {
  walkForwardValidation?: { matches?: number; [key: string]: any };
  dataPoints?: Array<{ metricName: string; value: any }>;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  marketScope?: string;
  selection: string;
  period: MarketPeriod;
  side?: 'home' | 'away' | 'match';
  line?: number;
  handicapLine?: number;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  calibrationSlope?: number;
  confidenceTier?: ConfidenceTier;
  confidence?: ModelConfidence;
  modelConfidence?: ModelConfidence;
  confidenceReason?: string;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  qualificationStatus: QualificationStatus;
  riskTier?: RiskTier;
  rankingScore?: number;
  abstainReason?: string;
  sanityTripwire?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  edge?: number;
  fairOdds?: number;
  priceSource?: string;
  uncertaintySpread?: number;
  scorecardChecksPassed?: number;
  scorecardTotalChecks?: number;
  h2hConflictDetected?: boolean;
  h2hAdjustmentDelta?: number;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  explanation?: PredictionExplanation;
  writtenExplanation?: WrittenMatchExplanation;
  evidence?: PickEvidence;
  factorContributions?: FactorContribution[];
  [key: string]: any;
}

export interface LineupPlayer {
  playerId?: string;
  id?: string;
  name?: string;
  playerName?: string;
  position?: string;
  shirtNumber?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  goalShare?: number;
  status?: 'confirmed_starter' | 'expected_starter' | 'bench' | 'absent' | 'doubtful' | string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string | null;
  status?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  missing?: LineupPlayer[];
  source?: string;
  confirmedAt?: string | null;
  fetchedAt?: string | null;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  status?: string;
  expectedFormation?: string | null;
  confirmedFormation?: string | null;
  formationChanged?: boolean;
  rotationCount?: number;
  changesCount?: number;
  missingExpected?: LineupPlayer[];
  unexpectedStarters?: LineupPlayer[];
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId?: string;
  status: 'confirmed' | 'expected' | 'unavailable' | 'pending' | 'unreleased_late' | string;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  home: {
    expected: TeamLineup;
    confirmed?: TeamLineup | null;
    comparison?: LineupComparison | null;
  };
  away: {
    expected: TeamLineup;
    confirmed?: TeamLineup | null;
    comparison?: LineupComparison | null;
  };
  updatedAt?: string;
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

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId?: string;
  revisionNumber?: number;
  label?: string;
  revisionType?: string;
  reason?: string;
  previousMarketCode?: string;
  nextMarketCode?: string;
  previousProb?: number;
  nextProb?: number;
  recordedAt?: string;
  kickoffTime?: string;
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  odds?: number | null;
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
  createdAt?: string;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  filteredRecentCount?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  resultsSummary?: string;
  sameVenueSummary?: string;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  weightStrength?: string;
  effectLine?: string;
  conflictRiskLine?: string;
  activeMode?: string;
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  avgGoalDifference?: number;
  shrunkGoalDifference?: number;
  summaryText?: string;
  resultsSummaryText?: string;
  conflictDetected?: boolean;
  meetings?: any[];
  [key: string]: any;
}

export interface Fixture {
  id: string;
  externalId?: string;
  sport?: Sport;
  competitionId?: string;
  competition: Competition;
  season?: string;
  matchday?: number;
  kickoffTime: string;
  status: MatchStatus;
  venue?: string;
  referee?: string;
  homeTeam: Team;
  awayTeam: Team;
  score?: {
    home: number | null;
    away: number | null;
    halfTime?: { home: number | null; away: number | null };
    [key: string]: any;
  };
  verifiedOdds?: VerifiedMatchOdds;
  serverStats?: FixtureServerStats;
  topPick?: MarketPrediction | null;
  predictions?: MarketPrediction[];
  writtenExplanation?: WrittenMatchExplanation;
  insufficientData?: boolean;
  insufficientDataReason?: string;
  lineupState?: FixtureLineupState;
  revisions?: PickRevisionRecord[];
  basketballStats?: {
    league?: string;
    sportsbookTotal?: number | null;
    homeProjected?: number | null;
    awayProjected?: number | null;
    gameTotalMean?: number | null;
    [key: string]: any;
  };
  h2hPanel?: H2HPanelData;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasShots?: boolean;
  hasSot?: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasXg?: boolean;
  hasReferee: boolean;
  hasHalfStats?: boolean;
  hasAsianHandicapPrices?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  competitionCode: string;
  homeTeamName: string;
  awayTeamName: string;
  homeXg: number;
  awayXg: number;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  sampleSizeMatches?: number;
  dataCoverageScore?: number;
  uncertaintyScore?: number;
  insufficientData?: boolean;
  lineupConfirmed?: boolean;
  isDerby?: boolean;
  stateTags?: StateTag[];
  leagueCapabilities?: LeagueColumnCapabilities;
  referee?: string;
  homeManagerAppointedDate?: string;
  awayManagerAppointedDate?: string;
  h2hPanel?: H2HPanelData;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode?: FactorCode;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description?: string;
  marketWeights?: Partial<Record<string, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  code?: FactorCode;
  name?: string;
  score?: number;
  confidence?: number;
  available?: boolean;
  summary?: string;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode?: FactorCode;
  factorName?: string;
  impactDescription?: string;
  magnitude?: number;
  factor?: FactorCode;
  label?: string;
  weight?: number;
  rawDelta?: number;
  contribution?: number;
  direction?: 'positive' | 'negative' | 'neutral';
  summary?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode?: FactorCode;
  factorName?: string;
  factor?: FactorCode;
  reason: string;
  uncertaintyPenalty: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'info' | 'warning' | 'critical';
  description?: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
}

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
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

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeScoringReliability?: number;
  awayScoringReliability?: number;
  homeXgOverperformanceShrunk?: number;
  awayXgOverperformanceShrunk?: number;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  homeKeyAttackerStatus?: string;
  awayKeyAttackerStatus?: string;
  homeDefensiveAbsences?: boolean;
  awayDefensiveAbsences?: boolean;
  matchupAdvantageScore?: number;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  id?: string;
  name?: string;
  category?: string;
  title?: string;
  description: string;
  sampleSize: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  effectPct?: number;
  shrunkEffectPct?: number;
  confidence?: ModelConfidence;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  similarMatchesCount?: number;
  similarMatches?: Array<{ fixtureName: string; date: string; score: string; similarityScore: number }>;
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  homeWinRate?: number;
  summary?: string;
  matches?: any[];
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName: string;
  selection: string;
  optionType?: SupportedOptionType;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number | null;
  impliedProbability?: number | null;
  expectedValue?: number | null;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reasonForSwap?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  brierScore?: number;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference: 'East' | 'West' | string;
  division: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season: string;
  lastUpdated: string;
  source: string;
}

export interface UserPreferences {
  defaultSport: SportFilter;
  defaultConfidenceFilter: 'ALL' | ConfidenceTier;
  compactCards: boolean;
  hideInsufficientData: boolean;
  showModelDrivers: boolean;
  [key: string]: any;
}
