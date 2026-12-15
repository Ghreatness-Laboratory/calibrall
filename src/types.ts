export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = 'SAFE' | 'MODERATE' | 'AGGRESSIVE' | 'RISKY' | 'LONGSHOT' | 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED_SPECULATIVE'
  | 'UNQUALIFIED_NO_ODDS'
  | 'UNQUALIFIED_BELOW_MIN_PROB'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_INSUFFICIENT_EDGE'
  | 'UNQUALIFIED_MARGINAL'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'NO_RECOMMENDATION'
  | 'ABSTAINED'
  | 'DISABLED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'LOST'
  | 'HALF_WON'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type MarketPeriod = 'REGULAR_TIME' | 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'corners'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'half_time'
  | 'handicap'
  | 'multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
  | 'other';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'corners'
  | 'corner_handicap'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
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
  | 'win_draw_combo'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_bounds'
  | 'team_goal_bounds'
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
  | 'lineup-unconfirmed'
  | 'key-absences'
  | 'dead-rubber'
  | 'high-stakes'
  | 'derby'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'low-sample'
  | 'new-manager'
  | 'wing-heavy'
  | 'slow-starter';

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
  | 'below the confidence threshold'
  | 'insufficient edge';

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl: string;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  competitionId?: string;
  name: string;
  shortName: string;
  tla: string;
  crestUrl: string;
  fallbackCrestUrl?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  recentForm?: ('W' | 'D' | 'L')[];
  storedMatchCount?: number;
  lastMatchDate?: string | null;
  daysSinceLastMatch?: number | null;
  matchesInLast120Days?: number;
  isPromoted?: boolean;
  hasRealTeamStrength?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  bookmakerName?: string;
  recordedAt?: string;
  observedAt?: string;
  source?: string;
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
  over25AndBttsYes?: number;
  under25AndBttsNo?: number;
  over95Corners?: number;
  under95Corners?: number;
  over25Cards?: number;
  over35Cards?: number;
  over45Cards?: number;
  under45Cards?: number;
  over55Cards?: number;
  asianHandicapLine?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasFouls?: boolean;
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
  leagueCapabilities?: LeagueColumnCapabilities;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  h2hMeetingsCount?: number;
  h2hAvgTotalGoals?: number;
  h2hCardsMeetingsCount?: number;
  h2hAvgTotalCards?: number;
  h2hCornersMeetingsCount?: number;
  h2hAvgTotalCorners?: number;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  sport?: Sport;
  competitionId: string;
  competition: Competition;
  seasonYear: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  matchday: number;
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
  venue?: string;
  referee?: string;
  goalEvents?: Array<{
    minute: number;
    injuryTime?: number | null;
    team: 'home' | 'away';
    type?: string;
    scorer?: string;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
  }>;
  dataFreshness?: string;
  lastCheckedAt?: string;
  verifiedOdds?: VerifiedMatchOdds;
  serverStats?: FixtureServerStats;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  isDerby?: boolean;
  derbyName?: string;
  missingDataFlags?: {
    corners?: boolean;
    cards?: boolean;
    halves?: boolean;
  };
  homeLineup?: LineupPlayer[];
  awayLineup?: LineupPlayer[];
  topPick?: MarketPrediction | null;
  predictions?: MarketPrediction[];
  writtenExplanation?: WrittenMatchExplanation;
  isShadowOnly?: boolean;
  locked?: boolean;
  basketballMeta?: Record<string, any>;
  basketballStats?: any;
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
      homePpg?: number;
      awayPpg?: number;
      homeLast5Ppg?: number;
      awayLast5Ppg?: number;
      homeOnlyPpg?: number;
      awayOnlyPpg?: number;
      [key: string]: any;
    };
    [key: string]: any;
  };
  rollingCardsBaseline?: {
    avgTotalCards?: number;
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
  shadowVenueRatings?: any;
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

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span: number;
  band?: string;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  teamName?: string;
  isRange?: boolean;
  exactLabel?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  targetRunLength?: number;
  streakLength?: 2 | 3 | number;
  outcome?: string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  pHomeGoal?: number;
  streakProb?: number;
  calibratedProb?: number;
  assumptionNote?: string;
  side?: 'any' | 'home' | 'away';
  isExperimental?: boolean;
  experimentalLabel?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  name?: string;
  factorCode?: FactorCode;
  factorName?: string;
  category?: string;
  description?: string;
  homeValue?: string | number | null;
  awayValue?: string | number | null;
  isMeasured?: boolean;
  isMissing?: boolean;
  marketWeights?: Record<string, number>;
  status?: 'measured' | 'missing' | 'estimated';
  valueSummary?: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  uncertaintyContribution?: number;
  shrinkageApplied?: number;
  rawSignal?: number;
  shrunkSignal?: number;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  name?: string;
  factorCode?: FactorCode;
  factorName?: string;
  weight: number;
  deltaProbability?: number;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative';
  explanation?: string;
  impactDescription?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  name?: string;
  factorCode?: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
  impact?: string;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  severity?: 'info' | 'warning' | 'critical';
  marketEffects?: string[];
  uncertaintyMultiplier?: number;
  affectedMarkets?: string[];
  hypothesis?: string;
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

export interface SituationalPatternInsight {
  name: string;
  category: 'style_cluster' | 'schedule' | 'team_market' | 'gameweek' | string;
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
  status: 'confirmed_starter' | 'bench' | 'sidelined' | 'unconfirmed';
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefenseRatio?: number;
  awayAttackVsHomeDefenseRatio?: number;
  homeEdgeSummary?: string;
  awayEdgeSummary?: string;
  lineupImpactSummary?: string;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  [key: string]: any;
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
  expectedValue?: number;
  varianceReductionPct: number;
  fragilityScore: number;
  reasonForSwap: string;
  isValidated: boolean;
  marginDetails?: GoalMarginDistribution;
}

export interface LiveStateStatus {
  isLive: boolean;
  isSupersededByRedCard?: boolean;
  statusText?: string;
  statusNotice?: string;
  minute?: number;
  homeScore?: number | null;
  awayScore?: number | null;
  redCardsHome?: number;
  redCardsAway?: number;
  warningMessage?: string;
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
  };
  referee?: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    rawAvgCardsPerMatch?: number | null;
    leagueBaseline?: number;
    explanation: string;
  };
  cardsEvidence?: any;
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
    activeMode?: 'baseline' | 'h2h';
  };
  derby?: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied: number;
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
  supportingReasons?: string[];
  keySupportingFactors: Array<
    | string
    | {
        metricName: string;
        value: string | number;
        impact?: string;
        description?: string;
      }
  >;
  counterarguments: string[];
  dataLimitations: string[];
  alternativeComparisons: Array<{
    marketName?: string;
    selection?: string;
    probability?: number;
    alternative?: string;
    modelProbability?: number;
    reasonRejected: string;
  }>;
  whyRankedAboveAlternatives: string;
  modelType: string;
  sampleSize: number;
  generatedAt: string;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  settlementRule: string;
  description?: string;
}

export interface MarketPrediction {
  id: string;
  fixtureId: string;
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
  baselineProbability?: number;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  h2hPromotedForMarket?: boolean;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  edgeOverBaseline?: number;
  skillVsDeviggedMarket?: number;
  marketOdds?: number;
  bookmakerOdds?: number;
  bookmakerName?: string;
  oddsSource?: string;
  priceSource?: string;
  oddsRecordedAt?: string;
  impliedProbability?: number;
  expectedValue?: number;
  confidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  isTopPick: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isShadowRecommended?: boolean;
  isGenericPick?: boolean;
  sanityTripwire?: boolean;
  rankingScore?: number;
  scorecardChecksPassed?: number;
  scorecardTotalChecks?: number;
  uncertaintySpread?: number;
  ci90?: [number, number];
  engineVersion?: string;
  headlineSelectionReason?: string;
  confidenceReason?: string;
  plainEnglishReason?: string;
  abstainReason?: string;
  experimentalLabel?: string;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  substituteOption?: SubstituteOption | null;
  fragilityScore?: number;
  fragilityFlags?: string[];
  similarFixturesComparison?: SimilarFixturesComparison;
  liveStateStatus?: LiveStateStatus;
  whyPanel?: {
    headline?: string;
    reasons?: string[];
    [key: string]: any;
  };
  dataPoints?: Array<{ metricName: string; value: string | number }>;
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
  detail?: string;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability?: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  checksPassed?: number;
  totalChecks?: number;
  line?: number;
  summary?: string;
  reason?: string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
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

export interface WrittenMatchExplanation {
  fixtureId?: string;
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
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
  reasoning: Record<string, any>;
  alternates: WrittenMatchAlternate[];
  generatedAt: string;
  recordedAt?: string;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string;
  name?: string;
  playerId?: string;
  playerName?: string;
  position?: 'GK' | 'DF' | 'MF' | 'FW';
  jerseyNumber?: number;
  isStarter: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: 'available' | 'sidelined' | 'doubtful';
  [key: string]: any;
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
  lineupStatus: string;
  changeSummary: string;
  keyPlayerOutFlag: boolean;
  keyPlayerOutName?: string;
  recordHash: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamAbbr?: string;
  abbreviation?: string;
  teamName?: string;
  conference?: string;
  division?: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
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
}
