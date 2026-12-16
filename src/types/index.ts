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

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = ConfidenceTier | 'MODERATE' | 'RISKY' | 'LONGSHOT' | 'SAFE';
export type ModelConfidence = ConfidenceTier | 'MODERATE' | 'VERY_HIGH';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'LOST'
  | 'HALF_WON'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED_SPECULATIVE'
  | 'UNQUALIFIED_NO_ODDS'
  | 'UNQUALIFIED_BELOW_MIN_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_INSUFFICIENT_EDGE'
  | 'UNQUALIFIED_THIN_HISTORY'
  | 'UNQUALIFIED_STALE_DATA'
  | 'MARGINAL'
  | string;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_TIME'
  | string;

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'handicap'
  | 'half_time'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
  | 'combos'
  | 'highest_scoring_half'
  | 'second_half_result'
  | string;

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'draw_no_bet'
  | 'win_draw_combo'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'asian_handicap'
  | 'european_handicap'
  | 'first_half_goals'
  | 'second_half_result'
  | 'highest_scoring_half'
  | 'corners'
  | 'corner_handicap'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
  | 'shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'team_shots_on_target'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | string;

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'fatigue'
  | 'tactics'
  | 'referee'
  | 'environment'
  | 'h2h'
  | 'management'
  | 'market'
  | string;

export type StateTag =
  | 'key-absences'
  | 'lineup-unconfirmed'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'derby'
  | 'high-stakes'
  | 'low-sample'
  | string;

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive';

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country?: string;
  sport?: Sport;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  [key: string]: any;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  recentForm?: ('W' | 'D' | 'L' | string)[] | string;
  hasRealTeamStrength?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  provider?: string;
  bookmaker?: string;
  capturedAt?: string;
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
  homeOrDraw?: number;
  awayOrDraw?: number;
  homeOrAway?: number;
  dnbHome?: number;
  dnbAway?: number;
  over95Corners?: number;
  under95Corners?: number;
  over35Cards?: number;
  under35Cards?: number;
  asianHandicaps?: Record<string, { home?: number; away?: number }>;
  [key: string]: any;
}

export interface NBATeamStats {
  homeTeamId?: string;
  awayTeamId?: string;
  homeAbbr?: string;
  awayAbbr?: string;
  homeProjectedPoints?: number;
  awayProjectedPoints?: number;
  projectedTotalPoints?: number;
  homeAvgPoints?: number;
  awayAvgPoints?: number;
  homeAllowedPoints?: number;
  awayAllowedPoints?: number;
  homePace?: number;
  awayPace?: number;
  homeRestDays?: number;
  awayRestDays?: number;
  homeIsBackToBack?: boolean;
  awayIsBackToBack?: boolean;
  homeGamesPlayed?: number;
  awayGamesPlayed?: number;
  homeForm?: string;
  awayForm?: string;
  sportsbookTotal?: number | null;
  sportsbookSpreadHome?: number | null;
  totalLean?: string;
  spreadLean?: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'full_match' | 'first_half' | 'home' | 'away';
  minGoals: number;
  maxGoals: number;
  band?: string;
  span?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  calibratedProb?: number;
  line?: number;
  scope?: string;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths?: {
    homeAttack?: number;
    homeDefense?: number;
    awayAttack?: number;
    awayDefense?: number;
    homeXg?: number;
    awayXg?: number;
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
    homeMatches?: number;
    awayMatches?: number;
    leagueMatches?: number;
    walkForwardMatches?: number;
    h2hMeetings?: number;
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
    rawAvgCardsPerMatch?: number;
    matchCount?: number;
    leagueBaseline?: number;
    explanation?: string;
    [key: string]: any;
  };
  h2h?: {
    meetingsCount: number;
    shrunkGoalDiff?: number;
    weightApplied?: number;
    summary?: string;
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
  };
  derby?: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied?: number;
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
  };
  [key: string]: any;
}

export interface MarketPrediction {
  id: string;
  fixtureId: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketScope?: string;
  marketName: string;
  selection: string;
  side?: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  calibratedProbability?: number;
  rawModelProbability?: number;
  rawProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  modelConfidence?: ModelConfidence;
  qualificationStatus: QualificationStatus;
  rankingScore?: number;
  isTopPick: boolean;
  isRecommended?: boolean;
  isSpeculative?: boolean;
  isValidated?: boolean;
  experimentalLabel?: string;
  uncertaintySpread?: number;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  settlementStatus: SettlementStatus;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  handicapLine?: number;
  handicapType?: 'asian' | 'european';
  priceSource?: string;
  abstainReason?: string;
  sanityTripwire?: boolean;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  h2hPromotedForMarket?: boolean;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  evidence?: PickEvidence;
  scorecardChecks?: any;
  whyPanel?: {
    headline?: string;
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    uncertaintySummary?: string;
    dataCompletenessPct?: number;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral';
  hint?: string;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  probability: number;
  confidenceTier?: ConfidenceTier;
  isValidated?: boolean;
  line?: number;
  checksPassed?: number;
  totalChecks?: number;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  selection: string;
  probability?: number;
  calibratedProbability: number | null;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason | null;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  h2hDelta?: number;
  h2hPromoted?: boolean;
  confidenceTier?: ConfidenceTier;
  line?: number;
  isValidated?: boolean;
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

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  homeSampleCount?: number;
  awaySampleCount?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  competitionId: string;
  competition: Competition;
  seasonYear?: string;
  sport?: Sport;
  matchday?: number;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number;
  statusDetail?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  venue?: string;
  referee?: string;
  lastCheckedAt?: string;
  dataFreshness?: string;
  verifiedOdds?: VerifiedMatchOdds;
  basketballStats?: NBATeamStats;
  serverStats?: FixtureServerStats;
  writtenExplanation?: WrittenMatchExplanation;
  goalEvents?: any[];
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgTotalGoals?: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
  bttsRate?: number | null;
  over25Rate?: number | null;
  summaryText?: string;
  resultsSummaryText?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasShots?: boolean;
  hasSot?: boolean;
  hasXG?: boolean;
  hasLineups?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  competitionId?: string;
  competitionCode: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffTime: string;
  venue?: string;
  referee?: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  homeFormPoints?: number;
  awayFormPoints?: number;
  homeRecentGoalsFor?: number;
  homeRecentGoalsAgainst?: number;
  awayRecentGoalsFor?: number;
  awayRecentGoalsAgainst?: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  homeCardsDrawnAvg?: number;
  awayCardsDrawnAvg?: number;
  homeRestDays?: number;
  awayRestDays?: number;
  sampleSizeMatches: number;
  homeSampleCount?: number;
  awaySampleCount?: number;
  leagueSampleCount?: number;
  dataCoverageScore?: number;
  uncertaintyScore?: number;
  lineupConfirmed?: boolean;
  stateTags?: StateTag[];
  verifiedOdds?: VerifiedMatchOdds;
  capabilities?: LeagueColumnCapabilities;
  h2hSummary?: any;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter: boolean;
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
  status: 'expected' | 'confirmed' | 'unreleased' | 'predicted';
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  updatedAt?: string;
  fetchedAt?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  confirmedAvailable?: boolean;
  rotationsCount?: number;
  rotationCount?: number;
  formationChanged: boolean;
  expectedFormation?: string;
  confirmedFormation?: string;
  missingKeyPlayers: any[];
  surpriseStarters?: any[];
  addedPlayers?: any[];
  missingPlayers?: any[];
  unexpectedInclusions?: string[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  summaryText?: string;
}

export interface FixtureLineupState {
  fixtureId: string;
  homeTeamName?: string;
  awayTeamName?: string;
  status: 'pre_lineup' | 'expected_only' | 'confirmed' | 'unreleased' | 'pending' | 'unreleased_late';
  pollingActive?: boolean;
  minutesToKickoff?: number;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  home?: {
    expected?: TeamLineup;
    confirmed?: TeamLineup;
    comparison?: LineupComparison;
  };
  away?: {
    expected?: TeamLineup;
    confirmed?: TeamLineup;
    comparison?: LineupComparison;
  };
  comparison?: {
    home?: LineupComparison;
    away?: LineupComparison;
  };
  impactWarning?: string | null;
  lastCheckedAt?: string;
}

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber: number;
  label?: string;
  recordedAt?: string;
  kickoffTime?: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  probability?: number;
  odds?: number;
  previousProbability?: number;
  newProbability?: number;
  reason?: string;
  lineupStatus: 'pre-lineup' | 'confirmed';
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  settlementStatus?: string;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
  createdAt?: string;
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

export interface GoalMarginDistribution {
  favoriteSide?: 'home' | 'away';
  favWinsBy1?: number;
  favWinsBy2?: number;
  favWinsBy3Plus?: number;
  favWinsBy1Prob?: number;
  favWinsBy2Prob?: number;
  favWinsBy3PlusProb?: number;
  drawProb: number;
  underdogWinProb: number;
  under15Prob?: number;
  exact2Prob?: number;
  exact3Prob?: number;
  over35Prob?: number;
  totalGoalsDist?: any;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  name: string;
  category: string;
  description: string;
  sampleSize: number;
  observedHitRate: number;
  leagueBaseline: number;
  shrunkHitRate: number;
  confidenceInterval95: [number, number];
  isAblationValidated: boolean;
  ablationGainBrier: number;
  effectDirection: 'positive' | 'negative' | 'neutral';
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  avgTotalGoals?: number;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  over25Rate?: number;
  bttsRate?: number;
  avgCorners?: number;
  avgCards?: number;
  summaryText?: string;
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  marketName: string;
  selection: string;
  probability?: number;
  varianceReduction?: number;
  reason?: string;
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
  description?: string;
  marketWeights?: any;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  rawValue?: number;
  normalizedScore?: number;
  sampleSize?: number;
  isAvailable?: boolean;
  summary?: string;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  magnitude?: number;
  rawImpact?: number;
  shrunkImpact?: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName: string;
  reason: string;
  uncertaintyPenalty: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  severity?: 'info' | 'warning' | 'critical';
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
  [key: string]: any;
}

export interface MarketDefinition {
  type: SupportedOptionType;
  category: MarketCategory;
  name: string;
  description?: string;
  [key: string]: any;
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
