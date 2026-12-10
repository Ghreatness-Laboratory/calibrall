// Core domain types for Calibrall

export * from '@/lib/slips/types';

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
  | 'ABANDONED'
  | 'AWARDED'
  | 'UPCOMING'
  | 'UNKNOWN';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';

export type RiskTier =
  | ConfidenceTier
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT';

export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_MEDIUM'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_HIGH_PROBABILITY'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_MARGINAL'
  | 'NO_RECOMMENDATION'
  | 'WITHHELD';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_GAME'
  | 'HALF_COMPARE';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'handicap'
  | 'half_time'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'draw_no_bet'
  | 'over_under_goals'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'both_teams_to_score'
  | 'corners'
  | 'corner_handicap'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
  | 'asian_handicap'
  | 'european_handicap'
  | 'first_half_goals'
  | 'second_half_result'
  | 'highest_scoring_half'
  | 'win_draw_combo'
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
  providerTeamId?: string;
  competitionId?: string;
  competitionCode?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  isPromoted?: boolean;
  recentForm?: any;
  lastMatchDate?: string;
  daysSinceLastMatch?: number;
  matchesInLast120Days?: number;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  observedAt?: string;
  snapshotType?: string;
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
  homeOrDraw?: number;
  awayOrDraw?: number;
  homeOrAway?: number;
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
  asianHandicapHome?: Record<string, number> | null;
  asianHandicapAway?: Record<string, number> | null;
  asianHandicapLine?: number;
  byMarketCode?: Record<string, { decimalOdds: number; bookmaker?: string; observedAt?: string }>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasHalves?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasReferee?: boolean;
  hasFouls?: boolean;
  hasOdds?: boolean;
  hasAsianHandicap?: boolean;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'first_half' | 'full_match' | 'home' | 'away';
  minGoals: number;
  maxGoals: number;
  band?: string;
  bandLabel?: string;
  span: number;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  recentHitCount?: number;
  recentSampleSize?: number;
  h2hHitCount?: number;
  h2hSampleSize?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  scope?: 'match' | 'home_team' | 'away_team';
  targetGoals?: number;
  runType?: string;
  experimental?: boolean;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  calibratedProb?: number;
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
  };
  referee?: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation: string;
  };
  h2h?: {
    meetingsCount: number;
    shrunkGoalDiff: number;
    weightApplied: number;
    summary: string;
    effectLine?: string;
    weightStrength?: 'none' | 'light' | 'moderate' | 'strong';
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

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings: number;
  sufficientHistory: boolean;
  resultsSummary: string;
  sameVenueSummary?: string;
  avgTotalGoals: number | null;
  avgTotalCorners: number | null;
  avgTotalCards: number | null;
  bttsRate: number | null;
  over15Rate: number | null;
  over25Rate: number | null;
  over35Rate: number | null;
  weightStrength: 'none' | 'light' | 'moderate' | 'strong';
  effectLine: string;
  conflictDetected: boolean;
  conflictRiskLine?: string;
  activeMode: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
}

export type MarketBoardReason =
  | 'recommended'
  | 'top pick'
  | 'below threshold'
  | 'not enough history'
  | 'experimental only'
  | 'disabled by policy'
  | 'missing odds'
  | 'unvalidated'
  | 'suppressed'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability?: number | null;
  rawProbability?: number | null;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  checksPassed?: number;
  totalChecks?: number;
  periodLabel?: string;
  dataSupportLabel?: string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  probability: number;
  confidenceTier?: ConfidenceTier;
  checksPassed?: number;
  totalChecks?: number;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  fixtureId?: string;
  topHeadline?: string;
  matchupSummary?: string;
  topReasons?: string[];
  drivers?: any[];
  oneLineSummary?: string;
  fullSummary?: string;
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
  modelVersion?: string;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation?: string;
  league?: string;
  season?: string;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  pace?: number;
  ppg?: number;
  oppPpg?: number;
  homePpg?: number;
  awayPpg?: number;
  fgPct?: number;
  fg3Pct?: number;
  ftPct?: number;
  rebPerGame?: number;
  astPerGame?: number;
  tovPerGame?: number;
  [key: string]: any;
}

export interface FixtureBasketballStats {
  league?: string;
  season?: string;
  homeGamesPlayed?: number;
  awayGamesPlayed?: number;
  sportsbookTotal?: number | null;
  sportsbookSpread?: number | null;
  homeRestDays?: number;
  awayRestDays?: number;
  homeIsB2B?: boolean;
  awayIsB2B?: boolean;
  qScores?: any;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  sport?: Sport;
  competitionId?: string;
  competitionCode?: string;
  competitionName?: string;
  competition?: Competition;
  season?: string;
  seasonYear?: string;
  matchday?: number;
  round?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number;
  venue?: string;
  referee?: string;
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
  dataFreshness?: string;
  lastCheckedAt?: string;
  source?: string;
  isDemo?: boolean;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: FixtureBasketballStats;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode?: FactorCode;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  code?: FactorCode;
  name?: string;
  available?: boolean;
  value?: number;
  normalizedImpact?: number;
  direction?: 'positive' | 'negative' | 'neutral';
  summary?: string;
  weight?: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode?: FactorCode | string;
  factorName?: string;
  weight?: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription?: string;
  magnitude?: number;
  code?: FactorCode;
  name?: string;
  contribution?: number;
  detail?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode?: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
  code?: FactorCode;
  impactOnUncertainty?: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  severity?: 'info' | 'warning' | 'high';
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
}

export interface FixtureContext {
  fixtureId: string;
  competitionCode: string;
  competitionName?: string;
  season?: string;
  kickoffTime?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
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
  h2hCardsAdjustedAvg?: number | null;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number | null;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number | null;
  standingsContext?: any;
  rollingCardsBaseline?: any;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: any;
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
  sampleSizeMatches?: number;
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
  h2hAvgTotalGoals?: number | null;
  h2hCardsMeetingsCount?: number;
  h2hAvgTotalCards?: number | null;
  h2hCornersMeetingsCount?: number;
  h2hAvgTotalCorners?: number | null;
  homeAvgYellowCards?: number;
  homeAvgRedCards?: number;
  homeAvgCardsFor?: number;
  homeAvgCardsAgainst?: number;
  homeCardsWindow?: number;
  awayAvgYellowCards?: number;
  awayAvgRedCards?: number;
  awayAvgCardsFor?: number;
  awayAvgCardsAgainst?: number;
  awayCardsWindow?: number;
  homeAvgCornersFor?: number;
  homeAvgCornersAgainst?: number;
  homeCornersWindow?: number;
  awayAvgCornersFor?: number;
  awayAvgCornersAgainst?: number;
  awayCornersWindow?: number;
  homeAvgFoulsCommitted?: number;
  homeAvgFoulsDrawn?: number;
  awayAvgFoulsCommitted?: number;
  awayAvgFoulsDrawn?: number;
  foulsSampleCount?: number;
  halfTimeSampleCount?: number;
  leagueAvgHomeGoals?: number;
  leagueAvgAwayGoals?: number;
  leagueAvgHomeCorners?: number;
  leagueAvgAwayCorners?: number;
  homeAdvantageGoalsDelta?: number;
  homeAdvantageCornersDelta?: number;
  shadowVenueRatings?: any;
  h2hModeOverride?: 'baseline' | 'h2h';
  [key: string]: any;
}

export interface PredictionExplanation {
  id?: string;
  predictionId?: string;
  headline: string;
  summary: string;
  keyReasons?: string[];
  keySupportingFactors?: string[];
  counterarguments?: string[];
  counterArguments?: string[];
  dataLimitations?: string[];
  alternativeComparisons?: { alternative: string; modelProbability: number; reasonRejected: string }[];
  whyRankedAboveAlternatives?: string;
  modelType?: string;
  sampleSize?: number;
  riskFactors?: string[];
  dataCitations?: string[];
  generatedAt?: string;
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

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketName: string;
  selection: string;
  line?: number;
  probability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reason?: string;
  reasonForSwap?: string;
  isValidated?: boolean;
  fragilityReduction?: number;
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

export interface PlayerContribution {
  playerId: string;
  playerName: string;
  team: string;
  position: 'GK' | 'DF' | 'MF' | 'FW';
  minutesPlayed: number;
  goals: number;
  assists: number;
  xG: number;
  goalShare: number;
  isPenaltyTaker: boolean;
  isCornerTaker: boolean;
  status: 'confirmed_starter' | 'doubtful' | 'absent' | 'bench' | string;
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
  code?: string;
  name?: string;
  title?: string;
  description: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  sampleSize?: number;
  shrunkHitRate?: number;
  leagueBaseline?: number;
  confidenceInterval95?: [number, number];
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleCount?: number;
  similarMatchesCount?: number;
  similarMatches?: { fixtureName: string; date: string; score: string; similarityScore: number }[];
  marketSampleSize?: number;
  marketHitRate?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  hitRateForPick?: number;
  summary?: string;
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  period: MarketPeriod;
  settlementRule: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketScope?: string;
  marketName: string;
  selection: string;
  line?: number;
  side?: 'home' | 'away' | 'match';
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  rawProbability?: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  marketOdds?: number;
  impliedProbability?: number;
  deviggedMarketProb?: number;
  expectedValue?: number;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  modelConfidence?: ModelConfidence;
  confidence?: ModelConfidence;
  qualificationStatus?: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isBestPick?: boolean;
  passedFinalGate?: boolean;
  uncertaintyScore?: number;
  headlineSelectionReason?: string;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  stateTags?: StateTag[];
  lineupStatus?: 'pre-lineup' | 'confirmed' | string;
  topFactorContributions?: FactorContribution[];
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  uncertaintySpread?: number;
  ci90?: [number, number];
  riskFlags?: string[];
  whyPanel?: {
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    dataCompletenessPct?: number;
    uncertaintySummary?: string;
  };
  engineVersion?: string;
  abstainReason?: string;
  baselineProbability?: number;
  competitionBaseRate?: number;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: string;
  edgeOverBaseline?: number;
  isGenericPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  validationStatus?: string;
  brierSkillScore?: number;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  fragilityScore?: number;
  fragilityFlags?: string[];
  skillVsDeviggedMarket?: number;
  equivalentCanonicalKey?: string;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  bookmakerName?: string;
  oddsTimestamp?: string;
  priceSource?: string;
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
  scorecardChecksPassed?: number;
  scorecardTotalChecks?: number;
  explanation?: PredictionExplanation;
  substituteOption?: SubstituteOption;
  similarFixturesComparison?: SimilarFixturesComparison;
  liveStateStatus?: LiveStateStatus;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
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
  status?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  goalkeeper?: string;
  source?: string;
  updatedAt?: string;
  fetchedAt?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamSide?: 'home' | 'away';
  teamName: string;
  expectedFormation: string;
  confirmedFormation?: string;
  formationChanged: boolean;
  rotationCount: number;
  missingExpectedStarters?: string[];
  newInStarters?: string[];
  missingKeyPlayers: any[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'expected_only' | 'confirmed' | 'pending' | 'unreleased_late' | 'unreleased_near_kickoff' | string;
  statusLabel?: string;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  home?: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  away?: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  homeComparison?: LineupComparison;
  awayComparison?: LineupComparison;
  confirmedAt?: string;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  pickReviewFlagged?: boolean;
  pickReviewNote?: string;
  impactSummaries?: string[];
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  revisionNumber: number;
  recordedAt: string;
  lineupStatus: 'pre-lineup' | 'confirmed';
  marketCode: string;
  selection: string;
  probability: number;
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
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
}
