// CALIBRALL: Canonical Shared Type Definitions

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
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';
export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | string;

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
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_NO_ODDS'
  | 'UNQUALIFIED_BELOW_MIN_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_INSUFFICIENT_EDGE'
  | 'UNQUALIFIED_MARGINAL'
  | 'NO_RECOMMENDATION'
  | string;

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
  | 'shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'team_shots_on_target'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'total_goals'
  | 'team_goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'btts'
  | 'half_time'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'h1_game_total'
  | 'h1_team_total'
  | string;

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_TIME';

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
  freeFixturesProvider?: string;
  emblemUrl?: string;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive: boolean;
  [key: string]: any;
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
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over25Goals?: number;
  under25Goals?: number;
  bttsYes?: number;
  bttsNo?: number;
  bookmakerName?: string;
  observedAt?: string;
  source?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasRedCards?: boolean;
  hasFouls?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasReferee?: boolean;
  hasAsianHandicapPrices?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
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
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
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
  leagueAvgHomeGoals?: number;
  leagueAvgAwayGoals?: number;
  leagueAvgHomeCorners?: number;
  leagueAvgAwayCorners?: number;
  homeAdvantageGoalsDelta?: number;
  homeAdvantageCornersDelta?: number;
  shadowVenueRatings?: FixtureContext['shadowVenueRatings'];
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number;
  standingsContext?: FixtureContext['standingsContext'];
  rollingCardsBaseline?: FixtureContext['rollingCardsBaseline'];
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: FixtureContext['shadowDataDerivedRivalry'];
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  shotsEligible?: boolean;
  homeShotsForRatio?: number;
  homeShotsAgainstRatio?: number;
  awayShotsForRatio?: number;
  awayShotsAgainstRatio?: number;
  homeSotForRatio?: number;
  homeSotAgainstRatio?: number;
  awaySotForRatio?: number;
  awaySotAgainstRatio?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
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
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  matchday?: number | null;
  status: MatchStatus;
  minute?: number | null;
  statusDetail?: string;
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
  homeShots?: number | null;
  awayShots?: number | null;
  homeSot?: number | null;
  awaySot?: number | null;
  venue?: string;
  referee?: string;
  dataFreshness?: string;
  lastCheckedAt?: string;
  verifiedOdds?: VerifiedMatchOdds;
  homeLineup?: LineupPlayer[];
  awayLineup?: LineupPlayer[];
  goalEvents?: Array<{
    scorer: string;
    minute: number;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
    team: 'home' | 'away';
  }>;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  serverStats?: FixtureServerStats;
  writtenExplanation?: WrittenMatchExplanation;
  missingDataFlags?: {
    halves?: boolean;
    corners?: boolean;
    cards?: boolean;
    shots?: boolean;
    [key: string]: boolean | undefined;
  };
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
    sportsbookTotal?: number | null;
    sportsbookSpreadHome?: number | null;
    sportsbookTotalBookmaker?: string;
    totalLean?: string;
    spreadLean?: string;
    pickOutcome?: SettlementStatus | string | null;
    pickOutcomeLabel?: string | null;
    noPickReason?: string | null;
    storedPickSelection?: string | null;
    storedPickProbability?: number | null;
    storedPickTier?: string | null;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span: number;
  band: string;
  expectedTotalGoals: number;
  last10Hits?: number;
  last10Total?: number;
}

export interface GoalRunsMeta {
  streakLength: 2 | 3;
  outcome: 'YES' | 'NO';
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal: number;
  streakProb: number;
  calibratedProb: number;
  assumptionNote: string;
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
    [key: string]: number | undefined;
  };
  referee?: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    rawAvgCardsPerMatch?: number | null;
    leagueBaseline?: number;
    explanation?: string;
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
  alternativeComparisons: Array<{
    marketName?: string;
    selection?: string;
    probability?: number;
    alternative?: string;
    modelProbability?: number;
    reasonRejected: string;
    [key: string]: any;
  }>;
  whyRankedAboveAlternatives: string;
  modelType: string;
  sampleSize: number;
  generatedAt: string;
  supportingReasons?: string[];
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription: string;
  magnitude: number;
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
  side?: 'home' | 'away' | 'match' | 'game';
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  rawModelProbability?: number;
  rawProbability?: number;
  calibratedProbability?: number;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  edge?: number | null;
  edgeOverBaseline?: number;
  baselineProbability?: number;
  competitionBaseRate?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  confidenceReasons?: string[];
  riskTier?: RiskTier;
  confidenceScore?: number;
  modelConfidence: ModelConfidence;
  qualificationStatus: QualificationStatus;
  rankingScore: number;
  isTopPick: boolean;
  settlementStatus: SettlementStatus;
  evidenceTier: string;
  dataQualityScore: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis: boolean;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  stateTags: StateTag[];
  lineupStatus: 'confirmed' | 'pre-lineup';
  topFactorContributions: FactorContribution[];
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  uncertaintySpread?: number;
  ci90?: [number, number];
  riskFlags?: string[];
  whyPanel?: {
    headline?: string;
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    uncertaintySummary?: string;
    dataCompletenessPct?: number;
  };
  engineVersion?: string;
  abstainReason?: string;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: 'goals' | 'corners' | 'cards';
  isGenericPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isShadowRecommended?: boolean;
  experimentalLabel?: string;
  validationStatus?: string;
  brierSkillScore?: number;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  fragilityScore?: number;
  fragilityFlags?: string[];
  skillVsDeviggedMarket?: number | null;
  deviggedMarketProb?: number | null;
  equivalentCanonicalKey?: string;
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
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
  weightStrength: string;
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
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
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
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  probability: number;
  confidenceTier: ConfidenceTier;
  reason?: string;
  [key: string]: any;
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
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  competitionName?: string;
  kickoffTime?: string;
  seasonYear?: string;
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
  h2hCardsAdjustedAvg?: number;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number;
  standingsContext?: {
    homePos?: number;
    awayPos?: number;
    posGap?: number;
    shadowMetrics?: {
      homePpg: number;
      awayPpg: number;
      homeLast5Ppg: number;
      awayLast5Ppg: number;
      homeOnlyPpg: number;
      awayOnlyPpg: number;
      [key: string]: any;
    };
    [key: string]: any;
  };
  rollingCardsBaseline?: {
    avgTotalCards: number;
    sampleSize?: number;
    [key: string]: any;
  };
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: {
    active: boolean;
    promoted: boolean;
    flagged: boolean;
    excessCards: number | null;
    meetingsCount: number;
  };
  shadowVenueRatings?: {
    active: boolean;
    promoted: boolean;
    promotionReason?: string;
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
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  shotsEligible?: boolean;
  homeShotsForRatio?: number;
  homeShotsAgainstRatio?: number;
  awayShotsForRatio?: number;
  awayShotsAgainstRatio?: number;
  homeSotForRatio?: number;
  homeSotAgainstRatio?: number;
  awaySotForRatio?: number;
  awaySotAgainstRatio?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
  h2hModeOverride?: 'baseline' | 'h2h';
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category: string;
  homeValue: string;
  awayValue: string;
  description: string;
  marketWeights: Partial<Record<MarketCategory, number>>;
  isMeasured: boolean;
  isMissing: boolean;
  shrinkageApplied: number;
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

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
}

export interface LineupPlayer {
  id?: string;
  name?: string;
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
  teamId: string;
  teamName: string;
  formation: string;
  status: 'predicted' | 'confirmed';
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
  lineupStatus: 'confirmed' | 'pre-lineup' | string;
  changeSummary: string;
  keyPlayerOutFlag: boolean;
  keyPlayerOutName?: string;
  recordHash: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus | string;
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

export interface MarketDefinition {
  code?: string;
  type: SupportedOptionType;
  title: string;
  category: MarketCategory;
  period: MarketPeriod;
  description: string;
  defaultSelections?: string[];
  supportedLines?: number[];
  settlementRule: string;
  isEnabled?: boolean;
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
