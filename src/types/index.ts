// CALIBRALL: Core Domain Type Definitions

export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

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
  | 'ABANDONED';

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

export type MarketCategory =
  | 'match_result'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'double_chance'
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

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'GAME_WITH_OT';

export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'MEDIUM' | 'LOW';
export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = 'SAFE' | 'MODERATE' | 'SPECULATIVE' | 'HIGH' | 'MEDIUM' | 'LOW' | 'RISKY' | 'LONGSHOT';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_LOW_EV'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_LOW_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'ABSTAINED_INSUFFICIENT_DATA'
  | 'UNQUALIFIED_EXPERIMENTAL'
  | 'NO_RECOMMENDATION'
  | 'PROBABILITY_ANALYSIS_ONLY';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type StateTag =
  | 'HIGH_TEMPO'
  | 'LOW_SCORING_RISK'
  | 'DERBY_INTENSITY'
  | 'FATIGUE_RISK'
  | 'LINEUP_UNCERTAINTY'
  | 'WEATHER_DISRUPTION'
  | 'REFEREE_STRICT'
  | 'NEW_MANAGER'
  | 'HIGH_STAKES'
  | 'DEAD_RUBBER'
  | 'CORNER_HEAVY'
  | 'DISCIPLINARY_RISK'
  | 'IN_PLAY_RED_CARD'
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

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market'
  | 'failed qualification checks'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl?: string | null;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive?: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string | null;
  [key: string]: any;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  competitionCode?: string;
  competitionId?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  isPromoted?: boolean;
  canonicalId?: string;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  bookmaker?: string;
  recordedAt?: string;
  observedAt?: string;
  snapshotType?: string;
  source?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over05?: number;
  under05?: number;
  over15?: number;
  under15?: number;
  over25?: number;
  under25?: number;
  over35?: number;
  under35?: number;
  over45?: number;
  under45?: number;
  bttsYes?: number;
  bttsNo?: number;
  cornersOver85?: number;
  cornersUnder85?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  cornersOver105?: number;
  cornersUnder105?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  cardsOver45?: number;
  cardsUnder45?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasYellowCards?: boolean;
  hasRedCards?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasFouls?: boolean;
  hasReferee?: boolean;
  hasOdds?: boolean;
  matchesCount?: number;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'accent' | 'neutral' | 'warn' | 'danger';
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  line?: number;
  probability?: number;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  priceSource?: string;
  bookmakerName?: string;
  marketScope?: string | null;
  h2hDelta?: number | null;
  h2hPromoted?: boolean;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection?: string;
  line?: number;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  marketOdds?: number;
  priceSource?: string;
  bookmakerName?: string;
  marketScope?: string;
  checksPassed?: number;
  totalChecks?: number;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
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
  tierLocked?: boolean;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  modelVersion?: string;
  recordHash?: string;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  source?: string;
  fetchTime?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  matchday?: number;
  season?: string;
  round?: string;
  stage?: string;
  kickoffTime: string;
  kickoffDate?: string;
  status: MatchStatus;
  minute?: number;
  venue?: string;
  referee?: string;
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
  homeFouls?: number | null;
  awayFouls?: number | null;
  goalEvents?: any[];
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  isDemo?: boolean;
  serverStats?: any;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: {
    league?: string;
    season?: string;
    homeGamesPlayed?: number;
    awayGamesPlayed?: number;
    sportsbookTotal?: number | null;
    sportsbookTotalBookmaker?: string | null;
    homeRank?: number;
    awayRank?: number;
    [key: string]: any;
  };
  h1HomeScore?: number | null;
  h1AwayScore?: number | null;
  otPeriods?: number;
  qScores?: any;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  competitionName?: string;
  kickoffTime?: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  home1HAttackRating?: number;
  home1HDefenseRating?: number;
  away1HAttackRating?: number;
  away1HDefenseRating?: number;
  home2HAttackRating?: number;
  home2HDefenseRating?: number;
  away2HAttackRating?: number;
  away2HDefenseRating?: number;
  homeCornerForRating?: number;
  homeCornerAgainstRating?: number;
  awayCornerForRating?: number;
  awayCornerAgainstRating?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  homeCardForRating?: number;
  homeCardAgainstRating?: number;
  awayCardForRating?: number;
  awayCardAgainstRating?: number;
  homeCardSampleCount?: number;
  awayCardSampleCount?: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  expectedCards?: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number;
  standingsContext?: Record<string, any>;
  rollingCardsBaseline?: Record<string, any>;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: Record<string, any>;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  uncertaintyScore?: number | null;
  dataCoverageScore?: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  homeRecentTotals?: number[];
  awayRecentTotals?: number[];
  homeRecentGoals?: number[];
  awayRecentGoals?: number[];
  h2hMeetingsCount?: number;
  h2hAvgTotalGoals?: number;
  h2hCardsMeetingsCount?: number;
  h2hAvgTotalCards?: number;
  h2hCornersMeetingsCount?: number;
  h2hAvgTotalCorners?: number;
  homeAvgYellowCards?: number | null;
  homeAvgRedCards?: number | null;
  homeAvgCardsFor?: number | null;
  homeAvgCardsAgainst?: number | null;
  homeCardsWindow?: number;
  awayAvgYellowCards?: number | null;
  awayAvgRedCards?: number | null;
  awayAvgCardsFor?: number | null;
  awayAvgCardsAgainst?: number | null;
  awayCardsWindow?: number;
  homeAvgCornersFor?: number | null;
  homeAvgCornersAgainst?: number | null;
  homeCornersWindow?: number;
  awayAvgCornersFor?: number | null;
  awayAvgCornersAgainst?: number | null;
  awayCornersWindow?: number;
  homeAvgFoulsCommitted?: number | null;
  homeAvgFoulsDrawn?: number | null;
  awayAvgFoulsCommitted?: number | null;
  awayAvgFoulsDrawn?: number | null;
  foulsSampleCount?: number | null;
  halfTimeSampleCount?: number;
  leagueAvgHomeGoals?: number;
  leagueAvgAwayGoals?: number;
  leagueAvgHomeCorners?: number;
  leagueAvgAwayCorners?: number;
  homeAdvantageGoalsDelta?: number;
  homeAdvantageCornersDelta?: number;
  shadowVenueRatings?: {
    active?: boolean;
    promoted?: boolean;
    shrinkageK: number;
    homeVenueMatches: number;
    awayVenueMatches: number;
    homeVenueAttackRating: number;
    homeVenueDefenseRating: number;
    awayVenueAttackRating: number;
    awayVenueDefenseRating: number;
    shadowHomeXg: number;
    shadowAwayXg: number;
    venueGoalsDiffVsAverage: number;
    [key: string]: any;
  };
  h2hModeOverride?: 'baseline' | 'h2h';
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'home' | 'away' | 'first_half' | 'full_match';
  minGoals: number;
  maxGoals: number;
  span: number;
  bandLabel?: string;
  band?: string;
  expectedTotalGoals?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  runLength?: number;
  outcome: 'yes' | 'no' | 'YES' | 'NO';
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  [key: string]: any;
}

export interface PickEvidence {
  walkForwardValidation?: {
    matches?: number;
    hitRate?: number;
    brierScore?: number;
    [key: string]: any;
  };
  sampleSize?: number;
  dataCoverage?: number;
  uncertainty?: number;
  factors?: FactorContribution[];
  [key: string]: any;
}

export interface PredictionExplanation {
  summary?: string;
  headline?: string;
  keyReasons?: string[];
  keySupportingFactors?: string[];
  counterarguments?: string[];
  alternativeComparisons?: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
    [key: string]: any;
  }>;
  sampleSize?: number;
  generatedAt?: string;
  caveats?: string[];
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  side?: 'home' | 'away' | 'match';
  marketName: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  calibratedProbability?: number;
  rawProbability?: number;
  marketOdds?: number;
  odds?: number;
  bookmakerName?: string;
  oddsRecordedAt?: string;
  priceSource?: string;
  impliedProbability?: number;
  deviggedMarketProbability?: number;
  skillVsDeviggedMarket?: number;
  expectedValue?: number;
  edgeOverBaseline?: number;
  baselineProbability?: number;
  confidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isGenericPick?: boolean;
  sanityTripwire?: boolean;
  rankingScore?: number;
  abstainReason?: string;
  experimentalLabel?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  dataPoints?: { metricName: string; value: string | number }[];
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string;
  lineComparisonText?: string;
  marketScope?: string;
  headlineSelectionReason?: string;
  rawModelProbability?: number;
  uncertaintySpread?: number;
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
}

export interface CalibrationBucket {
  binLabel?: string;
  binRange?: string;
  binCenter?: number;
  binMin?: number;
  binMax?: number;
  predictedProbMean: number;
  observedFrequency: number;
  count?: number;
  sampleCount?: number;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode: FactorCode;
  name?: string;
  factorName: string;
  category: string;
  homeValue: string | number;
  awayValue: string | number;
  description: string;
  marketWeights: Partial<Record<MarketCategory, number>>;
  isMeasured: boolean;
  isMissing: boolean;
  shrinkageApplied: number;
  score?: number;
  rawImpact?: number;
  shrunkImpact?: number;
  confidence?: number;
  dataAvailable?: boolean;
  summary?: string;
  details?: Record<string, any>;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  weight?: number;
  impact?: number;
  direction?: 'positive' | 'negative' | 'neutral';
  description?: string;
  impactDescription?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  factorName?: string;
  reason: string;
  impactOnUncertainty?: number;
  uncertaintyPenalty?: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'info' | 'warning' | 'critical';
  description?: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: string[];
  hypothesis?: string;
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
  | 'balanced_competitive'
  | string;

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
  homeKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  awayKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  homeDefensiveAbsences: boolean;
  awayDefensiveAbsences: boolean;
  matchupAdvantageScore: number;
  summary: string;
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
  effectDirection: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  similarMatchesCount: number;
  similarMatches: Array<{
    fixtureName: string;
    date: string;
    score: string;
    similarityScore: number;
  }>;
  marketHitRate: number;
  marketSampleSize: number;
  ci95: [number, number];
  divergenceFromModel: number;
  divergenceWarning: boolean;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  marketName: string;
  selection: string;
  originalMarketCode?: string;
  modelProbability: number;
  edgeOverBaseline?: number;
  odds?: number;
  reasonForSwap: string;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  resultsSummary?: string;
  sameVenueSummary?: string;
  avgTotalGoals: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  weightStrength?: string;
  effectLine?: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  activeMode?: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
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
  formation: string;
  isConfirmed?: boolean;
  status?: 'expected' | 'confirmed' | string;
  source?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamSide?: 'home' | 'away';
  teamName: string;
  expectedFormation: string;
  confirmedFormation?: string;
  formationChanged: boolean;
  rotationCount: number;
  missingKeyPlayers: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  requiresPickReview?: boolean;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'pending' | 'confirmed' | 'unreleased_late' | string;
  statusLabel?: string;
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
  confirmedAt?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  revisedAt?: string;
  reason?: string;
  previousPick?: string;
  newPick?: string;
  lineupTriggered?: boolean;
  [key: string]: any;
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

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  season: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  gamesPlayed?: number;
  avgPointsFor?: number;
  avgPointsAgainst?: number;
  [key: string]: any;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: SupportedOptionType[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
  [key: string]: any;
}
