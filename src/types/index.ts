export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'LIVE'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'HALFTIME'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'AWARDED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';
export type RiskTier = 'VERY_HIGH' | 'HIGH' | 'MEDIUM' | 'MODERATE' | 'LOW' | 'SAFE' | 'SPECULATIVE' | string;
export type QualificationStatus =
  | 'QUALIFIED'
  | 'NO_RECOMMENDATION'
  | 'WITHHELD'
  | 'ABSTAIN'
  | 'BLOCKED'
  | 'EXPERIMENTAL'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | string;

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'draw_no_bet'
  | 'win_draw_combo'
  | 'both_teams_to_score'
  | 'over_under_goals'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'btts'
  | 'team_goals'
  | 'first_half_goals'
  | 'second_half_result'
  | 'highest_scoring_half'
  | 'corners'
  | 'corner_handicap'
  | 'over_under_corners'
  | 'bookings'
  | 'team_bookings'
  | 'over_under_cards'
  | 'asian_handicap'
  | 'european_handicap'
  | 'handicap'
  | 'half_time_result'
  | 'half_time_goals'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'shots'
  | 'team_shots'
  | 'total_shots'
  | 'shots_on_target'
  | 'team_shots_on_target'
  | 'total_sot'
  | 'combos'
  | string;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_GAME'
  | 'BOTH_HALVES'
  | string;

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'handicap'
  | 'goal_bounds'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'combos'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'h1_game_total'
  | 'h1_team_total'
  | string;

export type StateTag =
  | 'DERBY'
  | 'HIGH_STAKES'
  | 'TITLE_RACE'
  | 'RELEGATION_BATTLE'
  | 'CONGESTED_SCHEDULE'
  | 'KEY_ABSENCES'
  | 'ROTATION_RISK'
  | 'FRESH_LEGS'
  | 'WEATHER_FACTOR'
  | 'NEW_MANAGER'
  | 'STRICT_REFEREE'
  | 'LENIENT_REFEREE'
  | 'derby'
  | 'dead-rubber'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'key-absences'
  | 'lineup-unconfirmed'
  | string;

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'fixture_stakes'
  | 'schedule_fatigue'
  | 'fatigue_rest'
  | 'tactical_matchup'
  | 'referee_profile'
  | 'weather_environment'
  | 'h2h_history'
  | 'manager_style'
  | 'market_benchmark'
  | string;

export interface LiveStateStatus {
  isLive: boolean;
  minute?: number;
  homeScore?: number;
  awayScore?: number;
  homeRedCards: number;
  awayRedCards: number;
  isSupersededByRedCard: boolean;
  statusNotice: string;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  country?: string;
  competitionCode?: string;
  competitionId?: string;
  providerTeamId?: string | number | null;
  storedMatchCount?: number;
  attackRating?: number;
  defenseRating?: number;
  isCanonical?: boolean;
  [key: string]: any;
}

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
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string | null;
  aliases?: string[];
  sortOrder?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  leagueKey?: string;
  hasHalfTimeScores?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasSot?: boolean;
  hasXg?: boolean;
  hasOdds?: boolean;
  hasGoalMinutes?: boolean;
  hasLineups?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  source?: string;
  bookmaker?: string;
  bookmakerName?: string;
  snapshotAt?: string;
  capturedAt?: string;
  observedAt?: string;
  ageMinutes?: number;
  isFresh?: boolean;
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
  dc1X?: number;
  dcX2?: number;
  dc12?: number;
  totalPointsLine?: number;
  totalOverOdds?: number;
  totalUnderOdds?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  abbreviation?: string;
  pace?: number;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  ppg?: number;
  oppPpg?: number;
  h1Ppg?: number;
  h1OppPpg?: number;
  gamesPlayed?: number;
  restDays?: number;
  isBackToBack?: boolean;
  record?: string;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'accent' | 'warning';
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  marketScope?: string;
  selection: string;
  probability?: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  line?: number;
  decimalOdds?: number;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'insufficient history'
  | 'low sample size'
  | 'no recommendation'
  | 'below threshold'
  | 'blocked by gate'
  | 'missing data'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  category?: MarketCategory;
  marketCategory?: MarketCategory;
  optionType?: SupportedOptionType;
  selection: string;
  line?: number;
  probability?: number;
  calibratedProbability: number | null;
  impliedProbability?: number;
  decimalOdds?: number;
  bookmaker?: string;
  confidenceTier?: ConfidenceTier;
  qualificationStatus?: QualificationStatus;
  recommended?: boolean;
  reasonNotRecommended?: MarketBoardReason;
  reason?: string;
  isTopPick?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  isSpeculative?: boolean;
  isValidated?: boolean;
  [key: string]: any;
}

export interface H2HPanelData {
  totalMeetings?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  recentMatches?: Array<{
    date: string;
    homeTeam: string;
    awayTeam: string;
    homeScore: number;
    awayScore: number;
    competition?: string;
  }>;
  summary?: string;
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

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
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
  homeCards?: number | null;
  awayCards?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  venue?: string;
  referee?: string;
  source?: string;
  updatedAt?: string;
  lastCheckedAt?: string;
  dataFreshness?: string;
  insufficientData?: boolean;
  verifiedOdds?: VerifiedMatchOdds | null;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: {
    league?: string;
    neutral?: boolean;
    sportsbookTotal?: number | null;
    needsHistory?: boolean;
    needsH1History?: boolean;
    abstentionReason?: string;
    [key: string]: any;
  };
  nbaStats?: {
    home?: NBATeamStats;
    away?: NBATeamStats;
    projectedTotal?: number;
    projectedSpread?: number;
    projectedHomeScore?: number;
    projectedAwayScore?: number;
    projectedH1Total?: number;
    [key: string]: any;
  };
  goalMinutes?: Array<{ minute: number; team: 'home' | 'away'; player?: string }>;
  goalEvents?: any[];
  payloadJson?: Record<string, any>;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category: string;
  homeValue: string | number;
  awayValue: string | number;
  description: string;
  marketWeights: Partial<Record<string, number>>;
  isMeasured: boolean;
  isMissing: boolean;
  shrinkageApplied: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription: string;
  magnitude: number;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode?: FactorCode;
  code?: FactorCode;
  factorName?: string;
  reason: string;
  impact?: string;
  uncertaintyPenalty?: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description?: string;
  hypothesis?: string;
  uncertaintyMultiplier?: number;
  severity?: 'low' | 'medium' | 'high';
  [key: string]: any;
}

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive'
  | string;

export interface GoalMarginDistribution {
  favWinsBy1Prob?: number;
  favWinsBy2Prob?: number;
  favWinsBy3PlusProb?: number;
  drawProb?: number;
  underdogWinProb?: number;
  totalGoalsDist?: {
    under15Prob?: number;
    exact2Prob?: number;
    exact3Prob?: number;
    over35Prob?: number;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeExpectedGoals?: number;
  awayExpectedGoals?: number;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  name?: string;
  title?: string;
  category?: string;
  description: string;
  sampleSize?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  hitRate?: number;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  similarMatchesCount?: number;
  similarMatches?: Array<{
    fixtureName: string;
    date: string;
    score: string;
    similarityScore: number;
  }>;
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  avgTotalGoals?: number;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  bttsRate?: number;
  over25Rate?: number;
  summary?: string;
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
  probability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  reason?: string;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths?: {
    homeAttack: number;
    homeDefense: number;
    awayAttack: number;
    awayDefense: number;
    homeXg: number;
    awayXg: number;
    expectedCornersHome?: number;
    expectedCornersAway?: number;
    expectedShotsHome?: number;
    expectedShotsAway?: number;
    expectedSotHome?: number;
    expectedSotAway?: number;
    expectedCards?: number;
    expectedCardsHome?: number;
    expectedCardsAway?: number;
    [key: string]: any;
  };
  expectedValue?: number | null;
  deviggedMarketProb?: number | null;
  sampleSizes?: {
    homeMatches: number;
    awayMatches: number;
    leagueMatches: number;
    walkForwardMatches: number;
    h2hMeetings: number;
    cornersMatches?: number;
    shotsMatches?: number;
    cardsMatches?: number;
    refereeMatches?: number;
    [key: string]: any;
  };
  referee?: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation: string;
    [key: string]: any;
  };
  h2h?: {
    meetingsCount: number;
    shrunkGoalDiff: number;
    weightApplied: number;
    summary: string;
    effectLine?: string;
    weightStrength?: string;
    resultsSummary?: string;
    sameVenueSummary?: string;
    avgTotalGoals?: number | null;
    avgTotalCorners?: number | null;
    avgTotalCards?: number | null;
    bttsRate?: number | null;
    over15Rate?: number | null;
    over25Rate?: number | null;
    over35Rate?: number | null;
    sufficientHistory?: boolean;
    activeMode?: string;
    [key: string]: any;
  };
  derby?: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied: number;
    [key: string]: any;
  };
  whyLineChosen?: string;
  walkForwardValidation?: {
    leagueGroup: string;
    market: string;
    brierSkill: number;
    ci95Lower: number;
    ci95Upper: number;
    matches: number;
    allowed: boolean;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface MultiGoalsMeta {
  minGoals: number;
  maxGoals: number | null;
  scope?: 'full_match' | 'first_half' | 'home' | 'away';
  label?: string;
  span?: number;
  band?: string;
  last10Hits?: number;
  last10Total?: number;
  expectedTotalGoals?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  calibratedProb?: number;
  windowLabel?: string;
  minMinutes?: number;
  maxMinutes?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  headline: string;
  summary: string;
  keyReasons?: string[];
  cautions?: string[];
  drivers?: ExplanationDriverTile[];
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  marketName: string;
  category?: MarketCategory;
  marketCategory?: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName: string;
  marketScope?: string;
  category?: MarketCategory;
  marketCategory?: MarketCategory;
  marketFamily?: string;
  side?: 'home' | 'away' | 'match';
  optionType: SupportedOptionType;
  period?: MarketPeriod;
  selection: string;
  line?: number;
  handicapType?: 'asian' | 'european' | string;
  handicapLine?: number;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  impliedProbability?: number;
  decimalOdds?: number;
  marketOdds?: number;
  bookmakerOdds?: number;
  bookmakerName?: string;
  oddsTimestamp?: string;
  priceSource?: string;
  edge?: number;
  expectedValue?: number | null;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  headlineSelectionReason?: string;
  confidenceScore?: number;
  modelConfidence?: ModelConfidence | string;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  rejectionReasons?: string[];
  plainEnglishReason?: string;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  dataCoverageScore?: number;
  uncertaintySpread?: number;
  ci90?: [number, number];
  fragilityScore?: number;
  fragilityFlags?: string[];
  substituteOption?: SubstituteOption | null;
  similarFixturesComparison?: SimilarFixturesComparison | null;
  liveStateStatus?: LiveStateStatus;
  whyPanel?: Record<string, any>;
  topFactorContributions?: FactorContribution[];
  engineVersion?: string;
  rankingScore?: number;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  isTopPick?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  isSpeculative?: boolean;
  passedBacktest?: boolean;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId?: string;
  fixture?: Fixture;
  competitionCode?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  homeExpectedGoals?: number;
  awayExpectedGoals?: number;
  homeXg?: number;
  awayXg?: number;
  homeAttackRating?: number;
  homeDefenseRating?: number;
  awayAttackRating?: number;
  awayDefenseRating?: number;
  expectedTotalGoals?: number;
  expectedTotalCorners?: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  expectedTotalCards?: number;
  expectedCards?: number;
  expectedHomeCards?: number;
  expectedAwayCards?: number;
  expectedTotalShots?: number;
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedTotalSot?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  dataCoverageScore: number;
  uncertaintyScore?: number;
  lineupConfirmed?: boolean;
  sampleSizeMatches?: number;
  homeSampleSize?: number;
  awaySampleSize?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
  isStale?: boolean;
  staleReason?: string;
  noRecommendationReason?: string;
  capabilities?: LeagueColumnCapabilities;
  verifiedOdds?: VerifiedMatchOdds | null;
  stateTags?: StateTag[];
  stateTagDetails?: FixtureStateTagInfo[];
  h2h?: H2HPanelData;
  refereeStats?: {
    name?: string;
    matchesSampled?: number;
    avgCardsPerGame?: number;
    avgYellowCards?: number;
    avgRedCards?: number;
    isStrict?: boolean;
    [key: string]: any;
  };
  homeTeamStats?: Record<string, any>;
  awayTeamStats?: Record<string, any>;
  weather?: {
    condition?: string;
    temperatureC?: number;
    windKmh?: number;
    rainProbability?: number;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface FixtureServerStats {
  fixtureId: string;
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  expectedTotalCorners?: number;
  expectedTotalCards?: number;
  dataCoverageScore?: number;
  sampleSizeMatches?: number;
  homeScore?: number | null;
  awayScore?: number | null;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter: boolean;
  isCaptain?: boolean;
  isKeyPlayer?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  rating?: number;
  status?: string;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation?: string;
  isConfirmed?: boolean;
  status?: string;
  source?: string;
  fetchedAt?: string;
  updatedAt?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  coach?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamSide?: 'home' | 'away';
  teamName: string;
  rotationCount: number;
  formationChanged: boolean;
  expectedFormation?: string;
  confirmedFormation?: string;
  missingKeyPlayers: LineupPlayer[] | string[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedStarters?: string[];
  impactSummary: string[];
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  impactSeverity?: 'low' | 'medium' | 'high';
  summary?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  recordedAt?: string;
  kickoffTime?: string;
  revisedAt?: string;
  reason?: string;
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  gradingStatus?: string;
  logLoss?: number;
  previousMarketCode?: string;
  newMarketCode?: string;
  previousSelection?: string;
  newSelection?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'pending' | 'confirmed' | 'unreleased_late' | 'EXPECTED_ONLY' | 'CONFIRMED' | 'NOT_RELEASED' | 'PARTIAL' | string;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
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
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  confirmedAt?: string;
  comparisons?: {
    home?: LineupComparison;
    away?: LineupComparison;
  };
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  requiresPickReview?: boolean;
  reviewReason?: string;
  revisions?: PickRevisionRecord[];
  [key: string]: any;
}

export interface PlayerContribution {
  playerId: string;
  playerName: string;
  position?: string;
  goalsShare?: number;
  assistsShare?: number;
  minutesShare?: number;
  isKeyContributor?: boolean;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  predictedAvg?: number;
  observedRate?: number;
  count?: number;
  brierScore?: number;
}

export interface UserPreferences {
  monochromeMode: boolean;
  defaultSport: SportFilter;
  favoriteCompetitions: string[];
  preferredCompetitions: string[];
  minProbabilityThreshold: number;
  compactCards: boolean;
  showDecimalOdds: boolean;
  timezone?: string;
}
