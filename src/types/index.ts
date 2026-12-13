// CALIBRALL: Core Domain & Analytics Type Definitions

export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'HALFTIME'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'ABANDONED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = ConfidenceTier | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'HALF_LOST'
  | 'LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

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
  | 'half_time'
  | 'draw_no_bet'
  | 'handicap'
  | 'goal_bounds'
  | 'combos'
  | 'multi_goals'
  | 'goal_runs'
  | string;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF';

export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED_SPECULATIVE'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'NO_RECOMMENDATION'
  | 'UNQUALIFIED_NO_ODDS'
  | 'UNQUALIFIED_BELOW_MIN_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_INSUFFICIENT_EDGE'
  | 'UNQUALIFIED_MARGINAL'
  | 'ABSTAINED'
  | 'DISABLED';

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
  | 'key-absences'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'new-manager'
  | 'weather-impact'
  | 'high-stakes'
  | 'dead-rubber'
  | 'promoted-team'
  | 'wing-heavy'
  | 'slow-starter'
  | string;

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive';

export type ModelConfidence = ConfidenceTier | 'VERY_HIGH' | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
  | 'excluded by policy'
  | string;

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
  freeFixturesProvider?: string | null;
  fixtureCount?: number;
  storedMatchCount?: number;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  providerTeamId?: string | number | null;
  competitionId?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  isPromoted?: boolean;
  recentForm?: string | string[] | null;
  conference?: 'East' | 'West';
  division?: string;
  canonicalId?: string;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  recordedAt?: string;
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
  cornersOver95?: number;
  cornersUnder95?: number;
  cardsOver45?: number;
  cardsUnder45?: number;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasShots?: boolean;
  hasFouls?: boolean;
  hasOdds?: boolean;
  hasAsianHandicapOdds?: boolean;
  hasAsianHandicapPrices?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string;
  name?: string;
  playerId?: string;
  playerName?: string;
  position?: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  goalShare?: number;
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation?: string;
  status: 'predicted' | 'confirmed' | 'expected';
  fetchedAt?: string;
  starters: LineupPlayer[];
  bench?: LineupPlayer[];
  missingKeyPlayers?: LineupPlayer[];
  captain?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamName: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged: boolean;
  rotationCount: number;
  missingKeyPlayers: LineupPlayer[];
  surpriseStarters: LineupPlayer[];
  addedPlayers: LineupPlayer[];
  missingPlayers: LineupPlayer[];
  impactSummary: string[];
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  hasConfirmedLineup?: boolean;
  homeConfirmed?: boolean;
  awayConfirmed?: boolean;
  changesCount?: number;
  keyAbsences?: string[];
  summary?: string;
  revisionRecommended?: boolean;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status?: 'pending' | 'confirmed' | 'unreleased_late';
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  homeConfirmed?: boolean;
  awayConfirmed?: boolean;
  confirmedAt?: string;
  home: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison?: LineupComparison;
  };
  away: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison?: LineupComparison;
  };
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  comparison?: LineupComparison;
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
  netMatchupTilt?: number;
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
  summary: string;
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

export interface SituationalPatternInsight {
  id?: string;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleCount?: number;
  sampleSize?: number;
  hitRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  relevantMarkets?: string[];
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleCount?: number;
  similarMatchesCount?: number;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  matches?: Array<{
    id: string;
    date: string;
    homeTeam: string;
    awayTeam: string;
    score: string;
    [key: string]: any;
  }>;
  similarMatches?: Array<{
    fixtureName: string;
    date: string;
    score: string;
    similarityScore: number;
    [key: string]: any;
  }>;
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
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
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reasonForSwap?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  resultsSummary?: string;
  sameVenueSummary?: string;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgTotalGoals?: number | null;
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
  recentMeetings?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  band: string;
  minGoals: number;
  maxGoals: number;
  span?: number;
  scope: 'home' | 'away' | 'first_half' | 'full_match';
  expectedTotalGoals?: number;
  expectedTeamGoals?: number;
  expectedHalfGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  runLength?: number;
  streakLength?: number;
  outcome?: string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  pHomeGoal?: number;
  streakProb?: number;
  calibratedProb?: number;
  probability?: number;
  assumptionNote?: string;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  optionType: SupportedOptionType;
  category: MarketCategory;
  name: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  name?: string;
  factorCode: FactorCode | string;
  factorName: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  available?: boolean;
  value?: number | string;
  normalizedSignal?: number;
  shrinkageApplied: number;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  description: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  name?: string;
  factorCode: FactorCode | string;
  factorName: string;
  weight: number;
  direction: 'positive' | 'negative' | 'neutral';
  impact?: number;
  impactDescription: string;
  magnitude: number;
  summary?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  name?: string;
  factorCode: FactorCode | string;
  factorName: string;
  reason: string;
  uncertaintyPenalty: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier: number;
  affectedMarkets: MarketCategory[];
  hypothesis: string;
  severity?: 'low' | 'medium' | 'high';
}

export interface PredictionExplanation {
  id?: string;
  predictionId?: string;
  headline: string;
  summary: string;
  supportingReasons?: string[];
  riskFactors?: string[];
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
    cardsMatches?: number;
    refereeMatches?: number;
    [key: string]: any;
  };
  referee?: {
    announced: boolean;
    name?: string;
    rawAvgCardsPerMatch?: number;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation?: string;
    [key: string]: any;
  };
  cardsEvidence?: any;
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
    activeMode?: 'baseline' | 'h2h';
    [key: string]: any;
  };
  derby?: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied?: number;
    [key: string]: any;
  };
  whyLineChosen?: string;
  walkForwardValidation?: {
    leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY' | string;
    market?: string;
    matches?: number;
    brierSkill?: number;
    ci95Lower?: number;
    ci95Upper?: number;
    allowed?: boolean;
    [key: string]: any;
  };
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
  side?: 'home' | 'away' | 'match';
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  rawModelProbability?: number;
  rawProbability?: number;
  calibratedProbability?: number;
  impliedProbability?: number;
  odds?: number;
  edge?: number;
  expectedValue?: number;
  confidenceScore?: number;
  confidenceTier?: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  uncertaintySpread?: number;
  qualificationStatus: QualificationStatus;
  settlementStatus?: SettlementStatus;
  evidenceTier?: string;
  dataQualityScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  topFactorContributions?: FactorContribution[];
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  sanityTripwire?: boolean;
  abstainReason?: string;
  rankingScore?: number;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  confidenceReason?: string;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: 'goals' | 'corners' | 'cards';
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  h2hPromotedForMarket?: boolean;
  scorecardChecksPassed?: number;
  scorecardTotalChecks?: number;
  hasFreshBookmakerOdds?: boolean;
  bookmakerName?: string;
  oddsRecordedAt?: string;
  whyPanel?: {
    headline?: string;
    factorsFor?: string[];
    factorsAgainst?: string[];
    riskFlags?: string[];
    uncertaintySummary?: string;
    dataCompletenessPct?: number;
    [key: string]: any;
  };
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  sublabel?: string;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  selection: string;
  calibratedProbability: number | null;
  probability?: number | null;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  h2hDelta?: number;
  h2hPromoted?: boolean;
  confidenceTier?: ConfidenceTier;
  line?: number;
  isValidated?: boolean;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  calibratedProbability?: number;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  checksPassed?: number;
  totalChecks?: number;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  validationPassed?: boolean;
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  activePickMarketCode?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  rawProbability?: number;
  headlineSelectionReason?: string;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt: string;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  leagueCapabilities?: LeagueColumnCapabilities;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeRawAvgCards?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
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
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  uncertaintyScore: number;
  dataCoverageScore: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  insufficientData?: boolean;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  leagueCapabilities?: LeagueColumnCapabilities;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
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
  season?: string;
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
  homeLineup?: LineupPlayer[];
  awayLineup?: LineupPlayer[];
  verifiedOdds?: VerifiedMatchOdds;
  serverStats?: FixtureServerStats;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: any;
  insufficientData?: boolean;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  [key: string]: any;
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

export interface CalibrationBucket {
  label?: string;
  binLabel?: string;
  rangeLabel?: string;
  binRange?: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  count?: number;
  sampleCount?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference: 'East' | 'West';
  division: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season: string;
  lastUpdated: string;
  source: string;
}

export interface PickRevisionRecord {
  id: string;
  pickId: string;
  fixtureId: string;
  revisionNumber: number;
  label: string;
  recordedAt: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  selection: string;
  probability: number;
  odds: number;
  lineupStatus: 'pre-lineup' | 'confirmed' | string;
  changeSummary: string;
  keyPlayerOutFlag: boolean;
  keyPlayerOutName?: string;
  recordHash: string;
  gradingStatus: 'PENDING' | 'GRADED';
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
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
}
