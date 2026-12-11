import type { FixtureStatisticalContext } from '../lib/data/fixtureStatistics';
export * from '../lib/slips/types';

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
  | 'CANCELLED'
  | 'ABANDONED'
  | 'SUSPENDED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = ConfidenceTier | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_MARGINAL'
  | 'NO_RECOMMENDATION'
  | 'ABSTAIN'
  | 'VOID';

export type SettlementStatus =
  | 'PENDING'
  | 'AWAITING_GOAL_DATA'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID';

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

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_TIME';

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number;
  description?: string;
}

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

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  value?: number | string | null;
  homeValue?: string;
  awayValue?: string;
  normalizedScore?: number;
  isMeasured: boolean;
  isMissing?: boolean;
  shrinkageApplied: number;
  description: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  confidence?: number;
  source?: string;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  contributionDelta?: number;
  magnitude?: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription: string;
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
  uncertaintyMultiplier: number;
  affectedMarkets: MarketCategory[];
  hypothesis: string;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  hasGoals?: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasHalfTimeGoals: boolean;
  hasReferee?: boolean;
  hasAsianHandicap?: boolean;
  hasAsianHandicapOdds?: boolean;
  hasAsianHandicapPrices?: boolean;
  hasOdds?: boolean;
  hasShots?: boolean;
  hasFouls?: boolean;
  isExtraLeague?: boolean;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  competitionId?: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  recentForm?: string | Array<'W' | 'D' | 'L'>;
  lastMatchDate?: string;
  daysSinceLastMatch?: number | null;
  matchesInLast120Days?: number;
  isPromoted?: boolean;
  hasRealTeamStrength?: boolean;
  storedMatchCount?: number;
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
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  observedAt?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15?: number;
  under15?: number;
  over25?: number;
  under25?: number;
  over35?: number;
  under35?: number;
  over15Goals?: number;
  under15Goals?: number;
  over25Goals?: number;
  under25Goals?: number;
  over35Goals?: number;
  under35Goals?: number;
  bttsYes?: number;
  bttsNo?: number;
  over25AndBttsYes?: number;
  under25AndBttsNo?: number;
  over95Corners?: number;
  under95Corners?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  over25Cards?: number;
  over35Cards?: number;
  over45Cards?: number;
  under45Cards?: number;
  over55Cards?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  asianHandicapLine?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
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
  homeScoringReliability: number;
  awayScoringReliability: number;
  homeXgOverperformanceShrunk: number;
  awayXgOverperformanceShrunk: number;
  netAdvantageScore?: number;
  matchupAdvantageScore?: number;
  homeDefensiveAbsences?: boolean;
  awayDefensiveAbsences?: boolean;
  summary: string;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  homeKeyAttackerStatus?: 'available' | 'absent' | 'unconfirmed';
  awayKeyAttackerStatus?: 'available' | 'absent' | 'unconfirmed';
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
}

export interface SubstituteOption {
  id: string;
  originalPredictionId: string;
  marketCode: string;
  marketName: string;
  selection: string;
  optionType: SupportedOptionType;
  modelProbability: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  varianceReductionPct: number;
  fragilityScore: number;
  reasonForSwap: string;
  isValidated: boolean;
  marginDetails?: GoalMarginDistribution;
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
  status: 'confirmed_starter' | 'bench' | 'sidelined' | 'doubtful' | 'unconfirmed';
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

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive';

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  band: string;
  minGoals: number;
  maxGoals: number;
  span: number;
  expectedTotalGoals: number;
  last10Hits?: number;
  last10Total?: number;
}

export interface GoalRunsMeta {
  streakLength: 2 | 3;
  outcome: 'Yes' | 'No' | 'YES' | 'NO' | string;
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal?: number;
  streakProb: number;
  calibratedProb?: number;
  assumptionNote?: string;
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
    expectedCards?: number;
    expectedCardsHome?: number;
    expectedCardsAway?: number;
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
}

export interface PredictionExplanation {
  id: string;
  predictionId: string;
  headline: string;
  summary: string;
  keySupportingFactors: string[];
  counterarguments: string[];
  dataLimitations: string[];
  alternativeComparisons: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }>;
  whyRankedAboveAlternatives: string;
  modelType: string;
  sampleSize: number;
  generatedAt: string;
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
  side?: 'home' | 'away' | 'match';
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  rawProbability?: number;
  calibratedProbability?: number;
  rawModelProbability?: number;
  marketOdds?: number;
  impliedProbability?: number | null;
  expectedValue?: number | null;
  edge?: number;
  edgeOverBaseline?: number;
  baselineProbability?: number;
  competitionBaseRate?: number;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: string;
  isGenericPick?: boolean;
  isSubstituteOnly?: boolean;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  confidence?: number;
  modelConfidence?: ModelConfidence;
  qualificationStatus: QualificationStatus;
  rankingScore: number;
  isTopPick: boolean;
  isFamilyWinner?: boolean;
  settlementStatus?: SettlementStatus;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  lineComparisonText?: string;
  goalBand?: string;
  stateTags?: StateTag[];
  lineupStatus?: 'confirmed' | 'pre-lineup';
  topFactorContributions?: FactorContribution[];
  correlationWarnings?: string[];
  alternativesRejected?: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }>;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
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
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  validationStatus?: 'validated' | 'unvalidated';
  brierSkillScore?: number;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  fragilityScore?: number;
  fragilityFlags?: string[];
  skillVsDeviggedMarket?: number;
  deviggedMarketProb?: number;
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
  headlineSelectionReason?: string;
  scorecardChecksPassed?: number;
  scorecardTotalChecks?: number;
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  explanation?: PredictionExplanation;
  writtenExplanation?: WrittenMatchExplanation;
  substituteOption?: SubstituteOption | null;
  similarFixturesComparison?: SimilarFixturesComparison;
  attackingDefendingMatchup?: AttackingDefendingMatchup;
  fixtureProfile?: FixtureProfile;
  liveStateStatus?: LiveStateStatus;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings: number;
  sufficientHistory: boolean;
  resultsSummary: string;
  sameVenueSummary?: string;
  avgTotalGoals: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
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

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
  | 'higher variance than top pick';

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType | MarketCategory | string;
  marketCategory: MarketCategory | string;
  selection: string;
  calibratedProbability: number | null;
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

export interface ExplanationDriverTile {
  label: string;
  value: string;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  selection?: string;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  checksPassed?: number;
  totalChecks?: number;
  label?: string;
  note?: string;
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
  recordedAt?: string;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
}

export interface LineupPlayer {
  id?: string;
  name?: string;
  playerId?: string;
  playerName?: string;
  position: 'GK' | 'DF' | 'MF' | 'FW';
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
  teamId: string;
  teamName: string;
  formation: string;
  status: 'predicted' | 'confirmed' | 'unreleased_late' | 'pending';
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt: string;
}

export interface LineupComparison {
  teamId: string;
  teamName: string;
  expectedFormation: string;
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
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'predicted' | 'confirmed' | 'unreleased_late' | 'pending';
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
  lineupStatus: 'pre-lineup' | 'confirmed';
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

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  competitionId?: string;
  competition: Competition;
  seasonYear?: string;
  sport?: Sport;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  matchday?: number;
  status: MatchStatus;
  minute?: number;
  statusDetail?: string;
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
  referee?: string;
  refereeAnnounced?: boolean;
  isDerby?: boolean;
  derbyName?: string;
  venue?: string;
  tournament?: string | null;
  isPlayoff?: boolean;
  dataFreshness?: string;
  lastCheckedAt?: string;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  homeLineup?: LineupPlayer[];
  awayLineup?: LineupPlayer[];
  goalEvents?: Array<{
    scorer: string;
    minute: number;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
    team: 'home' | 'away';
  }>;
  missingDataFlags?: {
    corners?: boolean;
    cards?: boolean;
    halves?: boolean;
  };
  serverStats?: FixtureStatisticalContext;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: {
    league?: string;
    neutral?: boolean;
    needsHistory?: boolean;
    needsH1History?: boolean;
    abstentionReason?: string | null;
    homeGamesPlayed?: number;
    awayGamesPlayed?: number;
    minGamesRequired?: number;
    homeOffEff?: number | null;
    homeDefEff?: number | null;
    homePoss?: number | null;
    awayOffEff?: number | null;
    awayDefEff?: number | null;
    awayPoss?: number | null;
    homeOff?: number | null;
    awayOff?: number | null;
    homeDef?: number | null;
    awayDef?: number | null;
    homeProjected?: number | null;
    awayProjected?: number | null;
    projectedTotal?: number | null;
    projectedMargin?: number | null;
    projectedWinner?: string | null;
    projectedTotalStd?: number | null;
    h1HomeProjected?: number | null;
    h1AwayProjected?: number | null;
    h1ProjectedTotal?: number | null;
    h1ProjectedTotalStd?: number | null;
    homeRestDays?: number | null;
    awayRestDays?: number | null;
    homeIsB2B?: boolean;
    awayIsB2B?: boolean;
    sportsbookTotal?: number;
    sportsbookTotalBookmaker?: string;
    totalLean?: 'OVER' | 'UNDER';
    pickOutcome?: SettlementStatus;
    pickOutcomeLabel?: string | null;
    noPickReason?: string | null;
    storedPickSelection?: string | null;
    storedPickProbability?: number | null;
    storedPickTier?: ConfidenceTier | string | null;
  };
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
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number | null;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number | null;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number | null;
  standingsContext?: Record<string, any>;
  rollingCardsBaseline?: {
    avgTotalCards: number;
    avgTeamCards?: number;
    o25Rate?: number;
    o35Rate?: number;
    o45Rate?: number;
    o55Rate?: number;
    homeO15Rate?: number;
    homeO25Rate?: number;
    awayO15Rate?: number;
    awayO25Rate?: number;
    [key: string]: any;
  };
  h2hModeOverride?: 'baseline' | 'h2h';
  h2hOver25Rate?: number;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: {
    active: boolean;
    promoted: boolean;
    flagged: boolean;
    excessCards: number | null;
    meetingsCount: number;
  };
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  uncertaintyScore: number;
  dataCoverageScore: number;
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
    active: boolean;
    promoted: boolean;
    shrinkageK: number;
    homeVenueMatches: number;
    awayVenueMatches: number;
    homeVenueAttackRating: number;
    homeVenueDefenseRating: number;
    awayVenueAttackRating: number;
    awayVenueDefenseRating: number;
    homeVenueCornersForRating?: number;
    homeVenueCornersAgainstRating?: number;
    awayVenueCornersForRating?: number;
    awayVenueCornersAgainstRating?: number;
    homeVenueCardsForRating?: number;
    homeVenueCardsAgainstRating?: number;
    awayVenueCardsForRating?: number;
    awayVenueCardsAgainstRating?: number;
    shadowHomeXg: number;
    shadowAwayXg: number;
    venueGoalsDiffVsAverage: number;
  };
  factors?: Partial<Record<FactorCode, ContextFactorMeasurement>>;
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

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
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

export interface ServerFootballFixtureEvaluation {
  fixtureId: string;
  topPick: MarketPrediction | null;
  predictions: MarketPrediction[];
  noRecommendationReason?: string;
  writtenExplanation?: WrittenMatchExplanation;
  focusedExplanations?: Partial<Record<'multi_goals' | 'goal_runs', WrittenMatchExplanation>>;
  isDerby?: boolean;
  derbyName?: string;
  stats?: Fixture['serverStats'] | null;
  contextEvaluation?: any;
  rankedOptions?: MarketPrediction[];
}
