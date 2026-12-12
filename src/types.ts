export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'ABANDONED'
  | 'CANCELLED'
  | 'CANCELED'
  | 'SUSPENDED';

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
export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'HIGH_RISK'
  | 'SPECULATIVE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW';
export type ModelConfidence =
  | 'High'
  | 'Medium'
  | 'Low'
  | 'HIGH'
  | 'MEDIUM'
  | 'MODERATE'
  | 'VERY_HIGH'
  | 'LOW';
export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIES'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'ABSTAINED'
  | 'NEEDS_HISTORY'
  | 'FILTERED'
  | 'DISQUALIFIED'
  | 'UNQUALIFIED_MARGINAL'
  | 'NO_RECOMMENDATION'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY';

export type MarketPeriod = 'REGULAR_TIME' | 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF';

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
  | 'dead-rubber'
  | 'fixture-congested'
  | 'key-absences'
  | 'new-manager'
  | 'low-sample'
  | 'lineup-unconfirmed'
  | 'wing-heavy'
  | 'slow-starter'
  | 'high-fatigue'
  | 'derby';

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below minimum probability'
  | 'experimental only'
  | 'lower ranked than top pick'
  | 'missing market data'
  | 'high variance'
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
  isActive: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string | null;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string | null;
  tla?: string | null;
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  logoUrl?: string | null;
  competitionId?: string;
  competitionCode?: string;
  providerTeamId?: string | number | null;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  daysSinceLastMatch?: number | null;
  matchesInLast120Days?: number | null;
  lastMatchDate?: string | null;
  recentForm?: any;
  isPromoted?: boolean;
  hasRealTeamStrength?: boolean;
}

export interface LeagueColumnCapabilities {
  leagueCode?: string;
  hasHalfTime?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasFouls?: boolean;
  hasReferee?: boolean;
  hasOdds?: boolean;
  halfTimeCoverage?: number;
  cornersCoverage?: number;
  cardsCoverage?: number;
  shotsCoverage?: number;
  foulsCoverage?: number;
  refereeCoverage?: number;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  bookmaker?: string;
  recordedAt?: string;
  observedAt?: string;
  homeWinOdds?: number;
  drawOdds?: number;
  awayWinOdds?: number;
  over25Odds?: number;
  under25Odds?: number;
  bttsYesOdds?: number;
  bttsNoOdds?: number;
  markets?: Record<string, { odds: number; bookmaker?: string; recordedAt?: string }>;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  minGoals: number;
  maxGoals: number;
  bandLabel?: string;
  scope?: 'home' | 'away' | 'first_half' | 'full_match';
  side?: 'home' | 'away' | 'match';
  exactProb?: number;
  span?: number;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  band?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  side?: 'home' | 'away' | 'match';
  threshold?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  calibratedProb?: number;
  pHomeGoal?: number;
  assumptionNote?: string;
  [key: string]: any;
}

export interface PickEvidence {
  marketFamily?: string;
  summaryPoints?: string[];
  supportingStats?: Record<string, any>;
  dataCoverage?: number;
  sampleSize?: number;
  fittedStrengths?: Record<string, any>;
  expectedValue?: number | null;
  deviggedMarketProb?: number | null;
  sampleSizes?: Record<string, any>;
  referee?: {
    announced: boolean;
    name?: string;
    rawAvgCardsPerMatch?: number;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation?: string;
    [key: string]: any;
  };
  cardsEvidence?: Record<string, any>;
  h2h?: Record<string, any>;
  [key: string]: any;
}

export interface PredictionExplanation {
  headline?: string;
  summary?: string;
  factorsFor?: string[];
  factorsAgainst?: string[];
  riskFlags?: string[];
  keyMetrics?: { label: string; value: string }[];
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
  marketScope?: string;
  marketName: string;
  selection: string;
  line?: number | null;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  rawProbability?: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  baselineProbability?: number;
  competitionBaseRate?: number;
  edgeOverBaseline?: number;
  impliedProbability?: number | null;
  bookmakerOdds?: number | null;
  marketOdds?: number | null;
  odds?: number | null;
  bookmakerName?: string | null;
  oddsRecordedAt?: string | null;
  oddsTimestamp?: string | null;
  priceSource?: 'bookmaker_snapshot' | 'model_fair' | 'none' | string;
  expectedValue?: number | null;
  edge?: number | null;
  confidence?: ModelConfidence;
  modelConfidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  confidenceScore?: number;
  confidenceReason?: string;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isFamilyWinner?: boolean;
  isRecommended?: boolean;
  isSubstituteOnly?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  isValidated?: boolean;
  isSpeculative?: boolean;
  validationStatus?: string;
  brierSkillScore?: number;
  settlementStatus?: SettlementStatus | string;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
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
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  abstentionReason?: string;
  abstainReason?: string;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  isGenericPick?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: 'confirmed' | 'pre-lineup' | string;
  topFactorContributions?: FactorContribution[];
  correlationWarnings?: any[];
  alternativesRejected?: any[];
  fragilityScore?: number;
  fragilityFlags?: string[];
  similarFixturesComparison?: SimilarFixturesComparison;
  attackingDefendingMatchup?: AttackingDefendingMatchup;
  fixtureProfile?: FixtureProfile;
  uncertaintySpread?: number;
  ci90?: [number, number];
  riskFlags?: string[];
  whyPanel?: {
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    dataCompletenessPct?: number;
    uncertaintySummary?: string;
    [key: string]: any;
  };
  engineVersion?: string;
  skillVsDeviggedMarket?: number | null;
  deviggedMarketProb?: number;
  equivalentCanonicalKey?: string;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: string;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hDelta?: number;
  h2hWeightApplied?: number;
  h2hSupportScore?: number;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  h2hPromotedForMarket?: boolean;
  marketChoiceScore?: number;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  dataPoints?: { metricName: string; value: string | number; context?: string }[];
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'caution';
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability?: number | null;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  bookmakerOdds?: number | null;
  priceSource?: string;
  line?: number | null;
  isValidated?: boolean;
  h2hDelta?: number | null;
  h2hPromoted?: boolean;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number | null;
  avgTotalGoals?: number | null;
  avgCorners?: number | null;
  avgTotalCorners?: number | null;
  avgCards?: number | null;
  avgTotalCards?: number | null;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  weightStrength?: string;
  activeMode?: 'baseline' | 'h2h' | string;
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: any;
  summary?: string;
  resultsSummary?: string;
  sameVenueSummary?: string;
  effectLine?: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  meetings?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  selection?: string;
  probability?: number | null;
  confidenceTier?: ConfidenceTier;
  marketFamily?: string;
  priceSource?: string;
  bookmakerOdds?: number | null;
  reason?: string;
  checksPassed?: number;
  totalChecks?: number;
  label?: string;
  note?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  fixtureId?: string;
  sport?: Sport;
  modelVersion?: string;
  activePickMarketCode?: string | null;
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: string | Record<string, any>;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  [key: string]: any;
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
  status?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  coach?: string;
  confirmed?: boolean;
  fetchedAt?: string;
}

export interface LineupComparison {
  status?: 'confirmed' | 'expected' | 'mixed' | 'unavailable';
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  homeChangesCount?: number;
  awayChangesCount?: number;
  keyAbsences?: string[];
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  status: 'confirmed' | 'expected' | 'unavailable' | 'pending' | 'unreleased_late';
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  comparison?: LineupComparison;
  confirmedAt?: string;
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

export interface RollingLeagueCardsBaselineShape {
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
  sampleSize?: number;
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
  noRecommendationReason?: string;
  home1HAttackRating?: number;
  home1HDefenseRating?: number;
  away1HAttackRating?: number;
  away1HDefenseRating?: number;
  home2HAttackRating?: number;
  home2HDefenseRating?: number;
  away2HAttackRating?: number;
  away2HDefenseRating?: number;
  halfTimeSampleCount?: number;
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
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number;
  standingsContext?: Record<string, any>;
  rollingCardsBaseline?: RollingLeagueCardsBaselineShape | null;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: {
    active: boolean;
    promoted: boolean;
    flagged: boolean;
    excessCards: number | null;
    meetingsCount: number;
  };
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
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeRawAvgCards?: number | null;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  [key: string]: any;
}

export interface FixtureContext extends FixtureServerStats {
  fixtureId: string;
  competitionCode: string;
  competitionName?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffTime?: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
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
  season?: string;
  matchday?: number | null;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  kickoffDate?: string;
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
  homeFouls?: number | null;
  awayFouls?: number | null;
  goalEvents?: Array<{
    scorer: string;
    minute: number;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
    team: 'home' | 'away';
  }>;
  venue?: string | null;
  referee?: string | null;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  serverStats?: FixtureServerStats;
  lineupState?: FixtureLineupState;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: any;
  isDemo?: boolean;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number;
  description?: string;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  score?: number;
  confidence?: number;
  shrinkageApplied?: number;
  isMeasured?: boolean;
  isMissing?: boolean;
  summary?: string;
  description?: string;
  homeValue?: any;
  awayValue?: any;
  marketWeights?: Record<string, any>;
  rawMetrics?: Record<string, any>;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight?: number;
  marketWeight?: number;
  rawImpact?: number;
  weightedImpact?: number;
  direction: 'for' | 'against' | 'neutral' | 'positive' | 'negative';
  summary?: string;
  impactDescription?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName?: string;
  reason?: string;
  uncertaintyPenalty?: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'info' | 'warning' | 'critical';
  description: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: string[];
  hypothesis?: string;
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

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeExpectedDominance?: number;
  homeScoringReliability?: number;
  awayScoringReliability?: number;
  homeXgOverperformanceShrunk?: number;
  awayXgOverperformanceShrunk?: number;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  summary?: string;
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
  code?: string;
  title?: string;
  name?: string;
  description?: string;
  sampleSize?: number;
  shrunkHitRate?: number;
  leagueBaseline?: number;
  confidenceInterval95?: [number, number];
  impactDirection?: 'positive' | 'negative' | 'neutral';
  magnitude?: number;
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
  avgGoals?: number;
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
  marketName?: string;
  optionType?: string;
  selection: string;
  probability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  marginDetails?: GoalMarginDistribution;
  reason?: string;
  varianceReductionPct?: number;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  fixtureId?: string;
  revisionNumber: number;
  recordedAt: string;
  lineupStatus: 'pre-lineup' | 'confirmed';
  marketCode: string;
  marketName?: string;
  selection: string;
  label?: string;
  probability: number;
  odds?: number | null;
  brierError?: number | null;
  settlementStatus?: SettlementStatus | string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  changeSummary?: string;
  recordHash?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  label?: string;
  rangeMin?: number;
  rangeMax?: number;
  predictedAvg?: number;
  actualWinRate?: number;
  count?: number;
  binRange?: string;
  binCenter?: number;
  predictedProbMean?: number;
  observedFrequency?: number;
  sampleCount?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  name?: string;
  teamName?: string;
  abbreviation?: string;
  conference?: 'East' | 'West' | string;
  division?: string;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  possessions?: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  pace?: number;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  ppg?: number;
  oppg?: number;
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
}
