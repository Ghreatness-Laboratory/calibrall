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

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier =
  | ConfidenceTier
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT';

export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'PROBABILITY_ANALYSIS_ONLY'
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

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_TIME'
  | 'FULL_GAME';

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
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive';

export type MarketBoardReason =
  | 'below the confidence threshold'
  | 'not enough history'
  | 'no data for this market'
  | 'failed validation gate'
  | 'disabled by policy'
  | 'speculative only';

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  emblemUrl?: string;
  tier: number;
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
  logoSource?: string;
  competitionId?: string;
  providerTeamId?: string | number;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  isPromoted?: boolean;
  recentForm?: Array<'W' | 'D' | 'L'> | string;
  daysSinceLastMatch?: number | null;
  matchesInLast120Days?: number;
  lastMatchDate?: string | null;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  observedAt?: string;
  fetchedAt?: string;
  source?: string;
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
  cornersOver95?: number;
  cornersUnder95?: number;
  over95Corners?: number;
  under95Corners?: number;
  cardsOver45?: number;
  cardsUnder45?: number;
  over25Cards?: number;
  over35Cards?: number;
  over45Cards?: number;
  under45Cards?: number;
  over55Cards?: number;
  handicapHome?: number;
  handicapAway?: number;
  handicapLine?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  over25AndBttsYes?: number;
  under25AndBttsNo?: number;
  [key: string]: unknown;
}

export interface LeagueColumnCapabilities {
  competitionCode: string;
  leagueGroup: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals: boolean;
  hasHalfTimeGoals: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasReferee: boolean;
  hasOdds?: boolean;
  hasAsianHandicapPrices?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  hasShots?: boolean;
  hasFouls?: boolean;
  [key: string]: unknown;
}

export interface MultiGoalsMeta {
  scope?: 'full_match' | 'home' | 'away' | 'first_half';
  side?: 'home' | 'away' | 'match';
  minGoals: number;
  maxGoals: number;
  band: string;
  span?: number;
  expectedTotalGoals?: number;
  hitCount?: number;
  sampleSize?: number;
  historicalHitRate?: number;
  homeBandHitRate?: number;
  awayBandHitRate?: number;
  exactGoalProbs?: Record<number, number>;
  [key: string]: unknown;
}

export interface GoalRunsMeta {
  runLength?: 2 | 3;
  direction?: 'yes' | 'no';
  streakLength?: 2 | 3;
  outcome?: string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  yesProb?: number;
  noProb?: number;
  totalLambda?: number;
  pHomeGoal?: number;
  streakProb?: number;
  calibratedProb?: number;
  assumptionNote?: string;
  settlementSupport?: string;
  [key: string]: unknown;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection?: string;
  calibratedProbability?: number;
  rawProbability?: number;
  probability?: number;
  checksPassed?: number;
  totalChecks?: number;
  confidenceTier?: ConfidenceTier;
  tier?: ConfidenceTier;
  marketOdds?: number;
  expectedValue?: number | null;
  reason?: string;
  headlineSelectionReason?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  period?: MarketPeriod | string;
  side?: 'home' | 'away' | 'match';
  line?: number;
  label?: string;
  note?: string;
}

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
  isExperimental: boolean;
  isValidated?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  confidenceTier?: ConfidenceTier;
  marketOdds?: number;
  expectedValue?: number | null;
  line?: number;
  period?: MarketPeriod | string;
  side?: 'home' | 'away' | 'match';
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  h2hDelta?: number | null;
  h2hPromoted?: boolean;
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

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    activeMode?: 'baseline' | 'h2h';
    baselineHeadline?: string;
    h2hHeadline?: string;
    changedByH2H?: boolean;
    meetingsCount?: number;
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
  recordedAt?: string | null;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  modelVersion?: string;
}

export interface BasketballStats {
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
  pickOutcome?: string | null;
  pickOutcomeLabel?: string | null;
  noPickReason?: string | null;
  storedPickSelection?: string | null;
  storedPickProbability?: number | null;
  storedPickTier?: string | null;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  externalId?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  kickoffTime: string;
  status: MatchStatus;
  matchday?: number;
  stage?: string;
  venue?: string;
  referee?: string;
  refereeAnnounced?: boolean;
  minute?: number | null;
  homeTeam: Team;
  awayTeam: Team;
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
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  homeShots?: number | null;
  awayShots?: number | null;
  homeFouls?: number | null;
  awayFouls?: number | null;
  homeLineup?: Array<{ id?: string | number; name?: string; [key: string]: any }>;
  awayLineup?: Array<{ id?: string | number; name?: string; [key: string]: any }>;
  goalEvents?: Array<{
    scorer: string;
    minute: number;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
    team: 'home' | 'away';
  }>;
  verifiedOdds?: VerifiedMatchOdds;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: BasketballStats;
  serverStats?: any;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  hasMarketOdds?: boolean;
  missingDataFlags?: Record<string, any>;
  liveStateStatus?: LiveStateStatus;
  isDerby?: boolean;
  derbyName?: string;
  seasonYear?: string;
  statusDetail?: string;
  dataFreshness?: string;
  lastCheckedAt?: string;
  source?: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  season?: string;
  [key: string]: unknown;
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
  sampleSize: number;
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
  h2hCardsAdjustedAvg?: number | null;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number | null;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number | null;
  standingsContext?: Record<string, any>;
  rollingCardsBaseline?: RollingLeagueCardsBaselineShape | null;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?:
    | {
        active: boolean;
        promoted: boolean;
        flagged: boolean;
        excessCards: number | null;
        meetingsCount: number;
      }
    | boolean;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  uncertaintyScore?: number;
  dataCoverageScore?: number;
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
  factors?: Record<string, any>;
  [key: string]: unknown;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  value?: number | string;
  rawSignalStrength?: number;
  shrinkageApplied: number;
  shrunkImpact?: number;
  sampleSize?: number;
  isAvailable?: boolean;
  description: string;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  direction?: 'positive' | 'negative' | 'neutral';
  magnitude?: number;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  impactMagnitude?: number;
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
  homeScorerDependence: number;
  awayScorerDependence: number;
  homeKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  awayKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  homeDefensiveAbsences: boolean;
  awayDefensiveAbsences: boolean;
  matchupAdvantageScore: number;
  summary: string;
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
  edgeOverBaseline: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  varianceReductionPct: number;
  fragilityScore: number;
  reasonForSwap: string;
  isValidated: boolean;
  marginDetails?: GoalMarginDistribution;
}

export interface PickEvidence {
  fittedStrengths: {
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
  expectedValue: number | null;
  deviggedMarketProb: number | null;
  sampleSizes: {
    homeMatches: number;
    awayMatches: number;
    leagueMatches: number;
    walkForwardMatches: number;
    h2hMeetings: number;
    cornersMatches?: number;
    cardsMatches?: number;
    refereeMatches?: number;
  };
  referee: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation: string;
  };
  h2h: {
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
    sufficientHistory: boolean;
    activeMode: 'baseline' | 'h2h';
  };
  derby: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied: number;
  };
  whyLineChosen: string;
  walkForwardValidation: {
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
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  calibratedProbability?: number;
  rawModelProbability?: number;
  baselineProbability?: number;
  competitionBaseRate?: number;
  edgeOverBaseline?: number;
  isValidated?: boolean;
  validationStatus?: 'validated' | 'unvalidated';
  brierSkillScore?: number;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidence?: string;
  confidenceScore?: number;
  plainEnglishReason?: string;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  modelConfidence?: ModelConfidence;
  qualificationStatus: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isBestPick?: boolean;
  isFamilyWinner?: boolean;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string;
  lineComparisonText?: string;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  pushProbability?: number;
  stateTags?: StateTag[];
  lineupStatus?: 'confirmed' | 'pre-lineup';
  topFactorContributions?: FactorContribution[];
  correlationWarnings?: string[];
  alternativesRejected?: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }>;
  explanation?: PredictionExplanation;
  fragilityScore?: number;
  fragilityFlags?: string[];
  similarFixturesComparison?: SimilarFixturesComparison;
  attackingDefendingMatchup?: AttackingDefendingMatchup;
  fixtureProfile?: FixtureProfile;
  isGenericPick?: boolean;
  isSubstituteOnly?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  substituteOption?: SubstituteOption | null;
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
  liveStateStatus?: LiveStateStatus;
  scorecardChecksPassed?: number | null;
  scorecardTotalChecks?: number | null;
  dataPoints?: any[];
  engineVersion?: string;
  abstainReason?: string;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: string;
  skillVsDeviggedMarket?: number;
  deviggedMarketProb?: number;
  equivalentCanonicalKey?: string;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  bookmakerName?: string;
  oddsTimestamp?: string;
  priceSource?: string;
  headlineSelectionReason?: string;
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
  writtenExplanation?: WrittenMatchExplanation;
  [key: string]: unknown;
}

export interface MarketDefinition {
  code: string;
  optionType: SupportedOptionType;
  category: MarketCategory;
  period: MarketPeriod;
  name: string;
  description: string;
  settlementRule: string;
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
  status: 'confirmed_starter' | 'bench' | 'sidelined' | 'doubtful';
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW';
  jerseyNumber?: number;
  isStarter: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: 'starter' | 'bench' | 'sidelined' | 'doubtful';
}

export interface TeamLineup {
  teamId: string;
  teamName: string;
  formation: string;
  status: 'expected' | 'confirmed' | 'predicted';
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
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
  gradingStatus: string;
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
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
  binLabel?: string;
  binRange?: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  [key: string]: unknown;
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
